-- 0020 · Estados de cuenta que se recalculan, y servicios con pagos a futuro (Sprint 4: EP-5 y EP-10)
-- Pedido por Luna el 2-ene-2027. Decisiones U-1 a U-7 de Domain_v0.25 y ModeloRelacional_v0.17.
--   U-2  Un ajuste, una corrección o un movimiento tardío recalcula también un estado de cuenta Confirmado, sin tocar lo que se copió
--        del banco. Cambia PM-08.
--   U-3  Si las fechas de corte estaban mal, los estados de cuenta se rehacen con las nuevas.
--   U-5  Un servicio dice con qué se paga y su categoría, y su nombre no se repite entre los activos.
--   U-6  El próximo pago de un servicio sigue al último que se anotó.
-- No cambia ningún movimiento ni saldo. Al final recalcula los estados de cuenta que ya existen.
--
-- SQLSTATE nuevo (DETAIL entre paréntesis):
--   SIFI6  solo una Planeada se borra (transaccion)

-- ---------------------------------------------------------------------------
-- Estado de cuenta: qué movimientos cuentan
-- ---------------------------------------------------------------------------
-- Un movimiento que fue todo un error ya corregido (T-5), o lo que lo deshace: en el banco nunca pasó.
CREATE FUNCTION sif.es_error_corregido(t transaccion) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT sif.deshace_error(t)
         OR COALESCE((SELECT sum(sif.importe_revertido(r.moneda, r.monto_real, r.monto_destino, t.moneda, 'real')) FROM transaccion r
                       WHERE r.perfil_id = t.perfil_id AND r.transaccion_revertida_id = t.id AND r.estado_transaccion = 'Confirmada'
                         AND sif.deshace_error(r)), 0) >= t.monto_real
$$;

-- Igual que en 0019, pero un error corregido no cuenta como movimiento del periodo.
CREATE OR REPLACE FUNCTION sif.calcular_estado_cuenta(p_perfil_id uuid, p_deuda_id uuid, p_inicio date, p_corte date)
RETURNS TABLE (saldo numeric, intereses numeric, mensualidades numeric, por_vencer numeric, movimientos boolean)
LANGUAGE sql STABLE AS $$
  SELECT sif.saldo_corregido_al(p_perfil_id, p_deuda_id, p_corte), m.intereses, c.mensualidades, c.por_vencer, m.movimientos
    FROM (SELECT greatest(COALESCE(sum(CASE WHEN c.clave_base = 'intereses' AND t.tipo = 'Gasto' THEN t.monto_real
                                            WHEN co.clave_base = 'intereses' AND o.tipo = 'Gasto' THEN -t.monto_real END), 0), 0) AS intereses,
                 COALESCE(bool_or(NOT sif.es_error_corregido(t)), false) AS movimientos
            FROM transaccion t
            LEFT JOIN categoria c   ON c.perfil_id = t.perfil_id AND c.id = t.categoria_id AND t.transaccion_revertida_id IS NULL
            LEFT JOIN transaccion o ON o.perfil_id = t.perfil_id AND o.id = t.transaccion_revertida_id
            LEFT JOIN categoria co  ON co.perfil_id = o.perfil_id AND co.id = o.categoria_id
           WHERE t.perfil_id = p_perfil_id AND p_deuda_id IN (t.producto_origen_id, t.producto_destino_id)
             AND t.estado_transaccion = 'Confirmada' AND NOT t.solo_referencia
             AND CASE WHEN sif.deshace_error(t) THEN o.fecha_real ELSE t.fecha_real END BETWEEN p_inicio AND p_corte) m,
         (SELECT COALESCE(sum(q.monto) FILTER (WHERE q.fecha_corte BETWEEN p_inicio AND p_corte), 0) AS mensualidades,
                 COALESCE(sum(q.monto) FILTER (WHERE q.fecha_corte > p_corte), 0) AS por_vencer
            FROM compra_meses x
            JOIN compra_meses_mensualidad q ON q.perfil_id = x.perfil_id AND q.compra_meses_id = x.id
           WHERE x.perfil_id = p_perfil_id AND x.deuda_id = p_deuda_id AND x.fecha <= p_corte
             AND (x.fecha_cancelacion IS NULL OR x.fecha_cancelacion > p_corte)) c
$$;

-- El corte que sigue a otro. Si el banco cambió el ciclo, los primeros días sueltos se van con el corte siguiente: del 10 al 12 no hay un
-- estado de cuenta de dos días. Con el mismo ciclo siempre hay 7 días o más.
CREATE FUNCTION sif.corte_despues_de(d deuda, p_corte date) RETURNS date
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN x.corte - p_corte < 7 THEN sif.corte_siguiente(d, x.corte) ELSE x.corte END
    FROM (SELECT sif.corte_siguiente(d, p_corte) AS corte) x
$$;

-- Los estados de cuenta que faltan hasta p_hoy, desde el primer movimiento. Cambia de 0019: también llena los que faltan antes o en medio
-- de los que ya hay (un movimiento tardío o corregido). Entre dos que ya existen, el que falta termina donde empieza el siguiente.
CREATE OR REPLACE FUNCTION sif.generar_estados_cuenta(p_perfil_id uuid, p_hoy date) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  d deuda%ROWTYPE;
  primera date;
  v_inicio date;
  v_corte date;
  sig_inicio date;
  sig_corte date;
  e record;
BEGIN
  FOR d IN SELECT * FROM deuda WHERE perfil_id = p_perfil_id AND tipo = 'TarjetaCredito'
                                 AND (ciclo_dias IS NOT NULL OR (dia_corte IS NOT NULL AND dia_limite_pago IS NOT NULL)) ORDER BY id LOOP
    PERFORM pg_advisory_xact_lock(hashtextextended('estado_cuenta:' || d.id, 0));
    -- D8, CP-68: el primero es el del corte que sigue al primer movimiento, y empieza después del corte anterior.
    SELECT min(t.fecha_real) INTO primera FROM transaccion t
     WHERE t.perfil_id = p_perfil_id AND d.id IN (t.producto_origen_id, t.producto_destino_id)
       AND t.estado_transaccion = 'Confirmada' AND NOT t.solo_referencia AND NOT sif.es_error_corregido(t);
    CONTINUE WHEN primera IS NULL;
    v_corte := sif.corte_siguiente(d, primera - 1);
    v_inicio := sif.corte_anterior(d, v_corte - 1) + 1;
    LOOP
      SELECT fecha_inicio_periodo, fecha_corte INTO sig_inicio, sig_corte FROM estado_cuenta_tarjeta
       WHERE perfil_id = p_perfil_id AND deuda_id = d.id AND fecha_corte >= v_inicio ORDER BY fecha_corte LIMIT 1;
      IF sig_inicio <= v_corte THEN
        IF sig_inicio <= v_inicio THEN
          v_inicio := sig_corte + 1;
          v_corte := sif.corte_despues_de(d, sig_corte);
          CONTINUE;
        END IF;
        v_corte := sig_inicio - 1;
      END IF;
      EXIT WHEN v_corte > p_hoy;
      SELECT * INTO e FROM sif.calcular_estado_cuenta(p_perfil_id, d.id, v_inicio, v_corte);
      -- Sin movimientos ni saldo por pagar no hay estado de cuenta.
      IF e.movimientos OR e.saldo > 0 THEN
        INSERT INTO estado_cuenta_tarjeta (perfil_id, deuda_id, fecha_inicio_periodo, fecha_corte, fecha_limite_pago, saldo_al_corte,
                                           intereses_periodo, mensualidades_periodo, meses_por_vencer, limite_credito_al_corte, pago_minimo_sugerido, pago_minimo)
        SELECT p_perfil_id, d.id, v_inicio, v_corte, sif.limite_de_corte(d, v_corte), e.saldo, e.intereses, e.mensualidades, e.por_vencer, d.limite_credito, m, m
          FROM sif.pago_minimo_con_meses(e.saldo, e.intereses, d.limite_credito, e.mensualidades, e.por_vencer) m
        ON CONFLICT DO NOTHING;
      END IF;
      v_inicio := v_corte + 1;
      v_corte := sif.corte_despues_de(d, v_corte);
    END LOOP;
  END LOOP;
END
$$;

-- U-2 (cambia PM-08): lo que calcula SIF se recalcula desde p_desde en todos. En uno Confirmado se queda lo que se copió del banco
-- (pago mínimo, pago para no generar intereses y saldo), y sigue Confirmado. Un Estimado que se quedó sin movimientos ni saldo se quita.
CREATE OR REPLACE FUNCTION sif.recalcular_estados_cuenta(p_perfil_id uuid, p_deuda_id uuid, p_desde date) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  e record;
  c record;
  v_minimo numeric;
BEGIN
  FOR e IN SELECT * FROM estado_cuenta_tarjeta
            WHERE perfil_id = p_perfil_id AND deuda_id = p_deuda_id AND fecha_corte >= p_desde ORDER BY fecha_corte LOOP
    SELECT * INTO c FROM sif.calcular_estado_cuenta(p_perfil_id, p_deuda_id, e.fecha_inicio_periodo, e.fecha_corte);
    IF e.estado = 'Estimado' AND NOT c.movimientos AND c.saldo <= 0 THEN
      DELETE FROM aviso_estado_cuenta WHERE perfil_id = p_perfil_id AND estado_cuenta_tarjeta_id = e.id;
      DELETE FROM estado_cuenta_tarjeta WHERE perfil_id = p_perfil_id AND id = e.id;
      CONTINUE;
    END IF;
    v_minimo := sif.pago_minimo_con_meses(c.saldo, c.intereses, e.limite_credito_al_corte, c.mensualidades, c.por_vencer);
    UPDATE estado_cuenta_tarjeta
       SET saldo_al_corte = c.saldo, intereses_periodo = c.intereses, mensualidades_periodo = c.mensualidades, meses_por_vencer = c.por_vencer,
           pago_minimo_sugerido = v_minimo, pago_minimo = CASE WHEN e.estado = 'Estimado' THEN v_minimo ELSE pago_minimo END
     WHERE perfil_id = p_perfil_id AND id = e.id
       AND (saldo_al_corte, intereses_periodo, mensualidades_periodo, meses_por_vencer, pago_minimo_sugerido)
           IS DISTINCT FROM (c.saldo, c.intereses, c.mensualidades, c.por_vencer, v_minimo);
  END LOOP;
END
$$;

-- ---------------------------------------------------------------------------
-- Cambio de las fechas de corte (U-3)
-- ---------------------------------------------------------------------------
-- El banco cambió el ciclo: igual que en 0019 (las mensualidades que faltan pasan a los cortes nuevos después del último estado de cuenta),
-- salvo que las fechas estuvieran mal; entonces sif.rehacer_estados_cuenta las acomoda desde la compra.
CREATE OR REPLACE FUNCTION sif.trg_deuda_ciclo_mensualidades() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  ultimo date;
  c record;
  f record;
  v_corte date;
BEGIN
  IF current_setting('sif.rehacer_cortes', true) = NEW.id::text THEN
    RETURN NULL;
  END IF;
  SELECT COALESCE(max(fecha_corte), '-infinity') INTO ultimo FROM estado_cuenta_tarjeta WHERE perfil_id = NEW.perfil_id AND deuda_id = NEW.id;
  FOR c IN SELECT id, greatest(ultimo, fecha - 1) AS desde FROM compra_meses WHERE perfil_id = NEW.perfil_id AND deuda_id = NEW.id AND fecha_cancelacion IS NULL LOOP
    v_corte := c.desde;
    -- Las que se adelantaron juntas siguen juntas.
    FOR f IN SELECT array_agg(q.numero) AS numeros FROM compra_meses_mensualidad q
              WHERE q.perfil_id = NEW.perfil_id AND q.compra_meses_id = c.id AND q.fecha_corte > ultimo GROUP BY q.fecha_corte ORDER BY q.fecha_corte LOOP
      v_corte := CASE WHEN v_corte = ultimo THEN sif.corte_despues_de(NEW, v_corte) ELSE sif.corte_siguiente(NEW, v_corte) END;
      EXIT WHEN v_corte IS NULL;
      UPDATE compra_meses_mensualidad SET fecha_corte = v_corte WHERE perfil_id = NEW.perfil_id AND compra_meses_id = c.id AND numero = ANY (f.numeros);
    END LOOP;
  END LOOP;
  RETURN NULL;
END
$$;

-- Las fechas estaban mal desde el principio: las mensualidades y los estados de cuenta se rehacen con las que ya tiene la tarjeta.
-- Los Estimados se vuelven a crear. Un Confirmado pasa al corte nuevo más cercano, con lo que se copió del banco. Cada estado de cuenta
-- conserva el límite de crédito que había (el del anterior más cercano).
CREATE FUNCTION sif.rehacer_estados_cuenta(p_perfil_id uuid, p_deuda_id uuid, p_hoy date) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  d deuda%ROWTYPE;
  limites jsonb;
  c record;
  v_corte date;
  tope date := p_hoy + 1;
BEGIN
  SELECT * INTO d FROM deuda WHERE perfil_id = p_perfil_id AND id = p_deuda_id;
  PERFORM pg_advisory_xact_lock(hashtextextended('estado_cuenta:' || p_deuda_id, 0));
  SELECT jsonb_agg(jsonb_build_object('corte', fecha_corte, 'limite', limite_credito_al_corte)) INTO limites
    FROM estado_cuenta_tarjeta WHERE perfil_id = p_perfil_id AND deuda_id = p_deuda_id;
  DELETE FROM aviso_estado_cuenta a USING estado_cuenta_tarjeta e
   WHERE a.perfil_id = p_perfil_id AND e.perfil_id = a.perfil_id AND e.id = a.estado_cuenta_tarjeta_id AND e.deuda_id = p_deuda_id;
  DELETE FROM estado_cuenta_tarjeta WHERE perfil_id = p_perfil_id AND deuda_id = p_deuda_id AND estado = 'Estimado';
  IF sif.limite_de_corte(d, sif.corte_siguiente(d, p_hoy)) IS NULL THEN
    RETURN;  -- Ya no tiene fechas de corte.
  END IF;

  -- Las mensualidades, como si la compra se hubiera registrado con estas fechas. Las que se adelantaron juntas siguen juntas.
  FOR c IN SELECT q.compra_meses_id AS id, array_agg(q.numero) AS numeros, x.fecha,
                  row_number() OVER (PARTITION BY q.compra_meses_id ORDER BY q.fecha_corte) AS n
             FROM compra_meses x JOIN compra_meses_mensualidad q ON q.perfil_id = x.perfil_id AND q.compra_meses_id = x.id
            WHERE x.perfil_id = p_perfil_id AND x.deuda_id = p_deuda_id GROUP BY q.compra_meses_id, q.fecha_corte, x.fecha ORDER BY 1, 4 LOOP
    v_corte := sif.corte_siguiente(d, CASE WHEN c.n = 1 THEN c.fecha - 1 ELSE v_corte END);
    UPDATE compra_meses_mensualidad SET fecha_corte = v_corte
     WHERE perfil_id = p_perfil_id AND compra_meses_id = c.id AND numero = ANY (c.numeros) AND fecha_corte <> v_corte;
  END LOOP;

  -- Dos periodos no se pueden encimar ni un momento, así que primero se apartan todos hacia adelante.
  IF (SELECT count(*) FROM estado_cuenta_tarjeta WHERE perfil_id = p_perfil_id AND deuda_id = p_deuda_id) > 1 THEN
    UPDATE estado_cuenta_tarjeta
       SET fecha_inicio_periodo = fecha_inicio_periodo + 100000, fecha_corte = fecha_corte + 100000, fecha_limite_pago = fecha_limite_pago + 100000
     WHERE perfil_id = p_perfil_id AND deuda_id = p_deuda_id;
  END IF;
  FOR c IN SELECT id, CASE WHEN fecha_corte > p_hoy + 50000 THEN fecha_corte - 100000 ELSE fecha_corte END AS corte
             FROM estado_cuenta_tarjeta WHERE perfil_id = p_perfil_id AND deuda_id = p_deuda_id ORDER BY fecha_corte DESC LOOP
    v_corte := sif.corte_siguiente(d, c.corte - 1);
    IF v_corte - c.corte > c.corte - sif.corte_anterior(d, c.corte) THEN
      v_corte := sif.corte_anterior(d, c.corte);
    END IF;
    IF v_corte >= tope THEN
      v_corte := sif.corte_anterior(d, tope - 1);
    END IF;
    tope := v_corte;
    UPDATE estado_cuenta_tarjeta
       SET fecha_inicio_periodo = sif.corte_anterior(d, v_corte - 1) + 1, fecha_corte = v_corte, fecha_limite_pago = sif.limite_de_corte(d, v_corte)
     WHERE perfil_id = p_perfil_id AND id = c.id;
  END LOOP;

  PERFORM sif.generar_estados_cuenta(p_perfil_id, p_hoy);
  UPDATE estado_cuenta_tarjeta e SET limite_credito_al_corte = l.limite
    FROM (SELECT x.id, (SELECT (v ->> 'limite')::numeric FROM jsonb_array_elements(limites) v
                         ORDER BY abs((v ->> 'corte')::date - x.fecha_corte), v ->> 'corte' DESC LIMIT 1) AS limite
            FROM estado_cuenta_tarjeta x WHERE x.perfil_id = p_perfil_id AND x.deuda_id = p_deuda_id) l
   WHERE limites IS NOT NULL AND e.perfil_id = p_perfil_id AND e.id = l.id AND e.limite_credito_al_corte IS DISTINCT FROM l.limite;
  PERFORM sif.recalcular_estados_cuenta(p_perfil_id, p_deuda_id, '-infinity');
END
$$;

-- ---------------------------------------------------------------------------
-- Movimientos planeados (EP-10 HU-02 a HU-04 y HU-10)
-- ---------------------------------------------------------------------------
-- HU-10: borrar de verdad, solo una Planeada. Una Confirmada se revierte (P-02) y una Anulada se queda como registro.
CREATE FUNCTION sif.trg_transaccion_borrar() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.estado_transaccion <> 'Planeada' THEN
    RAISE EXCEPTION 'Solo se borra una transacción Planeada; una Confirmada se revierte' USING ERRCODE = 'SIFI6', DETAIL = format('transaccion=%s', OLD.id);
  END IF;
  RETURN OLD;
END
$$;
CREATE TRIGGER trg_transaccion_borrar BEFORE DELETE ON transaccion
  FOR EACH ROW EXECUTE FUNCTION sif.trg_transaccion_borrar();

-- ---------------------------------------------------------------------------
-- Servicios (EP-5)
-- ---------------------------------------------------------------------------
-- U-5: con qué se paga (su moneda es la del importe; sin producto, MXN) y en qué categoría va. Se pueden cambiar en cada pago.
ALTER TABLE servicio
  ADD COLUMN producto_id  uuid,
  ADD COLUMN categoria_id uuid,
  ADD FOREIGN KEY (perfil_id, producto_id)  REFERENCES producto (perfil_id, id),
  ADD FOREIGN KEY (perfil_id, categoria_id) REFERENCES categoria (perfil_id, id);
-- RT-06.
CREATE UNIQUE INDEX ux_servicio_nombre_activo ON servicio (perfil_id, sif.normalizar_nombre(nombre)) WHERE estado = 'Activo';
CREATE INDEX ix_transaccion_servicio ON transaccion (perfil_id, servicio_id) WHERE servicio_id IS NOT NULL;

-- RT-05, S-3: la ocurrencia n (desde 0), siempre desde la fecha original. Quincenal es el 15 y el último día del mes (CP-84).
CREATE FUNCTION sif.ocurrencia(p_primera date, p_periodicidad periodicidad, p_n integer) RETURNS date
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE p_periodicidad
           WHEN 'Semanal'    THEN p_primera + 7 * p_n
           WHEN 'Catorcenal' THEN p_primera + 14 * p_n
           WHEN 'Quincenal'  THEN CASE WHEN q.k % 2 = 0 THEN sif.dia_en_mes(q.mes, 15) ELSE sif.dia_en_mes(q.mes, 31) END
           ELSE (p_primera + make_interval(months => 12 / sif.periodos_por_anio(p_periodicidad) * p_n))::date END
    FROM (SELECT x.k, (date_trunc('month', p_primera::timestamp) + make_interval(months => x.k / 2))::date AS mes
            FROM (SELECT p_n + CASE WHEN extract(day FROM p_primera) > 15 THEN 1 ELSE 0 END AS k) x) q
$$;

-- Los próximos pagos de un servicio que no están anotados, el primero es el que sigue (U-6). Van después del último anotado (sin contar los
-- anulados), con medio periodo de margen por si cambió de fecha. Si no hay ninguno, desde su primera fecha; pero si ya pasó más de
-- una, desde hoy: lo anterior es de antes de SIF.
CREATE FUNCTION sif.proximos_pagos(s servicio, p_hoy date, p_cuantos integer) RETURNS TABLE (fecha date)
LANGUAGE sql STABLE AS $$
  SELECT o.fecha
    FROM (SELECT 365 / sif.periodos_por_anio(s.periodicidad) AS dias) per
   CROSS JOIN LATERAL (SELECT max(t.fecha_ocurrencia) AS ultima FROM transaccion t
                        WHERE t.perfil_id = s.perfil_id AND t.servicio_id = s.id AND t.origen_ocurrencia = 'Servicio' AND t.estado_transaccion <> 'Anulada') u
   CROSS JOIN LATERAL (SELECT CASE WHEN u.ultima IS NOT NULL THEN u.ultima + per.dias / 2
                                   WHEN sif.ocurrencia(s.fecha_pago, s.periodicidad, 1) <= p_hoy THEN p_hoy
                                   ELSE s.fecha_pago END AS desde) x
   CROSS JOIN LATERAL (SELECT sif.ocurrencia(s.fecha_pago, s.periodicidad, n) AS fecha
                         FROM generate_series(greatest(0, (x.desde - s.fecha_pago) / (per.dias + 1) - 1), greatest(0, (x.desde - s.fecha_pago) / per.dias + 2) + p_cuantos) n) o
   WHERE o.fecha >= x.desde
   ORDER BY o.fecha LIMIT p_cuantos
$$;

GRANT EXECUTE ON FUNCTION
  sif.es_error_corregido(transaccion), sif.corte_despues_de(deuda, date), sif.rehacer_estados_cuenta(uuid, uuid, date),
  sif.ocurrencia(date, periodicidad, integer), sif.proximos_pagos(servicio, date, integer)
  TO authenticated, service_role;

-- U-2 en lo que ya existe.
DO $$
BEGIN
  PERFORM sif.recalcular_estados_cuenta(d.perfil_id, d.id, '-infinity') FROM deuda d WHERE d.tipo = 'TarjetaCredito';
END
$$;
