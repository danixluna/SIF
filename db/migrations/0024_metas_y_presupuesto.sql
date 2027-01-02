-- 0024 · Metas y presupuesto (EP-8 y EP-9; W-1 a W-9)
-- Las tablas existen desde 0004. Aquí, lo que faltaba para usarlas: la moneda de una meta y de dónde sale su aportación, las fechas y las
-- cuentas de un concepto, lo esperado y lo real de cada mes, y las reglas de cerrar y reabrir. No cambia ningún movimiento ni saldo.
--
-- Rechazos nuevos:
--   SIFM3  la moneda de una meta con movimientos no cambia
--   SIFM4  el movimiento no entra ni sale del destino de la meta, o va en el otro sentido
--   SIFM5  el movimiento no está en la moneda de la meta
--   SIFM6  la meta de un movimiento corregido o deshecho no cambia
--   SIFV1  el presupuesto está cerrado
--   SIFV2  quedan planeadas pendientes al cerrar (EP-9 HU-07)
--   SIFV3  solo se reabre el cerrado más reciente (EP-9 HU-08)
--   SIFV4  el concepto no corresponde al tipo de movimiento

-- ---------------------------------------------------------------------------
-- Metas
-- ---------------------------------------------------------------------------
ALTER TABLE meta_financiera
  ADD COLUMN moneda moneda NOT NULL DEFAULT 'MXN',
  ADD COLUMN origen_producto_id uuid,
  ADD CONSTRAINT meta_financiera_origen_fk FOREIGN KEY (perfil_id, origen_producto_id) REFERENCES producto (perfil_id, id);
COMMENT ON COLUMN meta_financiera.moneda IS 'La de su destino; sin destino, MXN (W-1)';
COMMENT ON COLUMN meta_financiera.origen_producto_id IS 'De dónde sale su aportación programada (W-2)';
UPDATE meta_financiera m SET moneda = p.moneda FROM producto p WHERE p.perfil_id = m.perfil_id AND p.id = m.destino_producto_id AND p.moneda <> m.moneda;

CREATE FUNCTION sif.trg_meta_moneda() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.destino_producto_id IS NOT NULL THEN
    NEW.moneda := COALESCE((SELECT moneda FROM producto WHERE perfil_id = NEW.perfil_id AND id = NEW.destino_producto_id), NEW.moneda);
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.moneda <> OLD.moneda
     AND EXISTS (SELECT 1 FROM transaccion WHERE perfil_id = NEW.perfil_id AND meta_financiera_id = NEW.id AND estado_transaccion <> 'Anulada') THEN
    RAISE EXCEPTION 'La meta ya tiene movimientos en %: su moneda no cambia', OLD.moneda USING ERRCODE = 'SIFM3';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER trg_meta_moneda BEFORE INSERT OR UPDATE ON meta_financiera
  FOR EACH ROW EXECUTE FUNCTION sif.trg_meta_moneda();

-- Lo que un movimiento aporta o retira, en la moneda de la meta: entre monedas, el lado que está en ella. NULL si ninguno lo está.
CREATE FUNCTION sif.monto_meta(p_moneda_meta moneda, p_moneda moneda, p_real numeric, p_destino numeric) RETURNS numeric
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN p_destino IS NULL THEN CASE WHEN p_moneda = p_moneda_meta THEN p_real END
              WHEN p_moneda = p_moneda_meta THEN p_real
              ELSE p_destino END
$$;

-- A-4: con destino, el sentido se deduce. Una reversión lo toma de su original.
CREATE FUNCTION sif.trg_transaccion_meta() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  m meta_financiera%ROWTYPE;
BEGIN
  IF NEW.meta_financiera_id IS NULL OR NEW.transaccion_revertida_id IS NOT NULL OR NEW.estado_transaccion = 'Anulada' THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW.meta_financiera_id, NEW.sentido_meta, NEW.producto_origen_id, NEW.producto_destino_id, NEW.estado_transaccion)
       IS NOT DISTINCT FROM (OLD.meta_financiera_id, OLD.sentido_meta, OLD.producto_origen_id, OLD.producto_destino_id, OLD.estado_transaccion) THEN
    RETURN NEW;
  END IF;
  SELECT * INTO m FROM meta_financiera WHERE perfil_id = NEW.perfil_id AND id = NEW.meta_financiera_id;
  IF NOT FOUND THEN
    RETURN NEW; -- la rechaza la FK
  END IF;
  IF m.destino_producto_id IS NOT NULL
     AND NEW.sentido_meta IS DISTINCT FROM (CASE m.destino_producto_id WHEN NEW.producto_destino_id THEN 'Aportacion' WHEN NEW.producto_origen_id THEN 'Retiro' END)::sentido_meta THEN
    RAISE EXCEPTION 'Una aportación entra al destino de la meta y un retiro sale de él' USING ERRCODE = 'SIFM4';
  END IF;
  IF NEW.estado_transaccion = 'Confirmada' AND sif.monto_meta(m.moneda, NEW.moneda, NEW.monto_real, NEW.monto_destino) IS NULL THEN
    RAISE EXCEPTION 'La meta se lleva en %', m.moneda USING ERRCODE = 'SIFM5';
  END IF;
  RETURN NEW;
END
$$;
-- Por su nombre corre después de trg_transaccion_validar, que pone la moneda del movimiento.
CREATE TRIGGER trg_transaccion_vinculo_meta BEFORE INSERT OR UPDATE ON transaccion
  FOR EACH ROW EXECUTE FUNCTION sif.trg_transaccion_meta();

-- Igual que en 0017, pero la meta suma en su moneda.
CREATE OR REPLACE FUNCTION sif.deltas_transaccion(t transaccion)
RETURNS TABLE (tabla text, registro_id uuid, delta numeric)
LANGUAGE plpgsql STABLE AS $$
DECLARE
  sale numeric := t.monto_real;
  entra numeric := COALESCE(t.monto_destino, t.monto_real);
  lado record;
  pt tipo_producto;
  padre uuid;
  meta uuid := t.meta_financiera_id;
  sentido sentido_meta := t.sentido_meta;
BEGIN
  IF t.estado_transaccion <> 'Confirmada' OR t.solo_referencia THEN
    RETURN;
  END IF;

  FOR lado IN SELECT * FROM (VALUES (t.producto_origen_id, -1::numeric, sale),
                                    (t.producto_destino_id, 1::numeric, entra)) v(producto, signo, monto)
              WHERE v.producto IS NOT NULL LOOP
    SELECT p.tipo_producto INTO pt FROM producto p WHERE p.perfil_id = t.perfil_id AND p.id = lado.producto;
    IF pt = 'Cuenta' THEN
      tabla := 'cuenta'; registro_id := lado.producto; delta := lado.signo * lado.monto; RETURN NEXT;
    ELSIF pt = 'Apartado' THEN
      SELECT a.cuenta_padre_id INTO padre FROM apartado a WHERE a.perfil_id = t.perfil_id AND a.id = lado.producto;
      tabla := 'apartado'; registro_id := lado.producto; delta := lado.signo * lado.monto; RETURN NEXT;
      tabla := 'cuenta'; registro_id := padre; delta := lado.signo * lado.monto; RETURN NEXT;
    ELSIF pt = 'Inversion' THEN
      tabla := 'inversion'; registro_id := lado.producto; delta := lado.signo * lado.monto; RETURN NEXT;
    ELSIF pt = 'Deuda' THEN
      tabla := 'deuda'; registro_id := lado.producto;
      -- El Ajuste se lee sobre lo que se debe (RT-02): en destino lo sube. En lo demás entra o sale dinero.
      delta := CASE WHEN t.tipo = 'Ajuste' THEN lado.signo ELSE -lado.signo END * lado.monto; RETURN NEXT;
    END IF;
  END LOOP;

  IF t.transaccion_revertida_id IS NOT NULL THEN
    SELECT o.meta_financiera_id,
           CASE o.sentido_meta WHEN 'Aportacion' THEN 'Retiro'::sentido_meta
                               WHEN 'Retiro' THEN 'Aportacion'::sentido_meta END
      INTO meta, sentido
      FROM transaccion o WHERE o.perfil_id = t.perfil_id AND o.id = t.transaccion_revertida_id;
  END IF;
  IF meta IS NOT NULL THEN
    tabla := 'meta_financiera'; registro_id := meta;
    delta := CASE sentido WHEN 'Aportacion' THEN 1 ELSE -1 END
             * COALESCE((SELECT sif.monto_meta(m.moneda, t.moneda, t.monto_real, t.monto_destino) FROM meta_financiera m
                          WHERE m.perfil_id = t.perfil_id AND m.id = meta), t.monto_real);
    RETURN NEXT;
  END IF;
END
$$;

-- EP-8 HU-09: ligar, cambiar o quitar la meta de un movimiento ya confirmado mueve los acumulados, y nada más.
CREATE FUNCTION sif.trg_transaccion_cambia_meta() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  d record;
  previo text := COALESCE(current_setting('sif.aplicando_saldos', true), '');
BEGIN
  IF NEW.transaccion_revertida_id IS NOT NULL
     OR EXISTS (SELECT 1 FROM transaccion r WHERE r.perfil_id = NEW.perfil_id AND NEW.id IN (r.transaccion_revertida_id, r.transaccion_corregida_id)) THEN
    RAISE EXCEPTION 'El movimiento ya se corrigió o se deshizo: su meta no cambia' USING ERRCODE = 'SIFM6';
  END IF;
  PERFORM set_config('sif.aplicando_saldos', 'si', true);
  FOR d IN SELECT x.registro_id, sum(x.delta) AS delta
             FROM (SELECT registro_id, -delta AS delta FROM sif.deltas_transaccion(OLD) WHERE tabla = 'meta_financiera'
                   UNION ALL
                   SELECT registro_id, delta FROM sif.deltas_transaccion(NEW) WHERE tabla = 'meta_financiera') x
            GROUP BY x.registro_id ORDER BY x.registro_id LOOP
    PERFORM 1 FROM meta_financiera WHERE perfil_id = NEW.perfil_id AND id = d.registro_id FOR UPDATE;
    IF (SELECT monto_acumulado + d.delta FROM meta_financiera WHERE perfil_id = NEW.perfil_id AND id = d.registro_id) < 0 THEN
      RAISE EXCEPTION 'El cambio deja la meta con acumulado negativo' USING ERRCODE = 'SIFA2', DETAIL = format('meta_financiera=%s', d.registro_id);
    END IF;
    UPDATE meta_financiera SET monto_acumulado = monto_acumulado + d.delta WHERE perfil_id = NEW.perfil_id AND id = d.registro_id;
  END LOOP;
  PERFORM set_config('sif.aplicando_saldos', previo, true);
  RETURN NULL;
END
$$;
CREATE TRIGGER trg_transaccion_cambia_meta AFTER UPDATE OF meta_financiera_id, sentido_meta ON transaccion
  FOR EACH ROW WHEN (OLD.estado_transaccion = 'Confirmada' AND (OLD.meta_financiera_id, OLD.sentido_meta) IS DISTINCT FROM (NEW.meta_financiera_id, NEW.sentido_meta))
  EXECUTE FUNCTION sif.trg_transaccion_cambia_meta();

-- ---------------------------------------------------------------------------
-- Conceptos
-- ---------------------------------------------------------------------------
ALTER TABLE concepto_presupuestal
  ADD COLUMN fecha_inicio date,
  ADD COLUMN fecha_fin date,
  ADD COLUMN producto_id uuid,
  ADD COLUMN destino_producto_id uuid,
  ADD CONSTRAINT concepto_producto_fk FOREIGN KEY (perfil_id, producto_id) REFERENCES producto (perfil_id, id),
  ADD CONSTRAINT concepto_destino_fk FOREIGN KEY (perfil_id, destino_producto_id) REFERENCES producto (perfil_id, id),
  ADD CONSTRAINT concepto_fechas_ck CHECK (fecha_fin >= fecha_inicio),
  ADD CONSTRAINT concepto_destino_ck CHECK (destino_producto_id IS NULL OR tipo = 'AhorroProgramado');
COMMENT ON COLUMN concepto_presupuestal.fecha_inicio IS 'Su primera fecha; las demás se cuentan desde ahí (S-3). Vacía: el día 1 del mes';
COMMENT ON COLUMN concepto_presupuestal.producto_id IS 'De dónde sale el dinero; en un ingreso, a dónde llega (W-2)';
COMMENT ON COLUMN concepto_presupuestal.monto_esperado IS 'El de cada fecha, en pesos (W-3); lo del mes es sif.esperado_concepto';

CREATE INDEX ix_transaccion_concepto ON transaccion (perfil_id, concepto_presupuestal_id) WHERE concepto_presupuestal_id IS NOT NULL;
CREATE INDEX ix_transaccion_meta ON transaccion (perfil_id, meta_financiera_id) WHERE meta_financiera_id IS NOT NULL;

CREATE FUNCTION sif.inicio_mes(p_periodo text) RETURNS date
LANGUAGE sql IMMUTABLE STRICT AS $$ SELECT make_date(left(p_periodo, 4)::integer, right(p_periodo, 2)::integer, 1) $$;
CREATE FUNCTION sif.fin_mes(p_periodo text) RETURNS date
LANGUAGE sql IMMUTABLE STRICT AS $$ SELECT (sif.inicio_mes(p_periodo) + interval '1 month - 1 day')::date $$;

-- CP-51 y CP-84: las fechas de algo periódico dentro de un mes, siempre contadas desde la primera.
CREATE FUNCTION sif.ocurrencias_mes(p_inicio date, p_fin date, p_periodicidad periodicidad, p_periodo text) RETURNS TABLE (fecha date)
LANGUAGE sql STABLE AS $$
  SELECT o.fecha
    FROM (SELECT sif.inicio_mes(p_periodo) AS desde, sif.fin_mes(p_periodo) AS hasta, 365 / sif.periodos_por_anio(p_periodicidad) AS dias) x
   CROSS JOIN LATERAL (SELECT COALESCE(p_inicio, x.desde) AS inicio) i
   CROSS JOIN LATERAL (SELECT sif.ocurrencia(i.inicio, p_periodicidad, n) AS fecha
                         FROM generate_series(greatest(0, (x.desde - i.inicio) / (x.dias + 1) - 1), greatest(0, (x.hasta - i.inicio) / x.dias + 2)) n) o
   WHERE o.fecha BETWEEN x.desde AND x.hasta AND (p_fin IS NULL OR o.fecha <= p_fin)
   ORDER BY o.fecha
$$;

-- Un monto en pesos, con el tipo de cambio de ese día o el más cercano (antes que después). NULL si no hay ninguno.
CREATE FUNCTION sif.en_pesos(p_perfil_id uuid, p_monto numeric, p_moneda moneda, p_fecha date) RETURNS numeric
LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN p_moneda = 'MXN' THEN p_monto
              ELSE round(p_monto * (SELECT c.mxn_por_usd FROM tipo_cambio c WHERE c.perfil_id = p_perfil_id
                                     ORDER BY c.fecha <= p_fecha DESC, abs(c.fecha - p_fecha) LIMIT 1), 4) END
$$;

-- Lo que queda de un movimiento después de sus reversiones: lo que salió o, del lado destino, lo que llegó.
CREATE FUNCTION sif.neto_transaccion(t transaccion, p_lado text) RETURNS numeric
LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN p_lado = 'destino' AND t.monto_destino IS NOT NULL THEN t.monto_destino ELSE t.monto_real END
         - COALESCE((SELECT sum(sif.importe_revertido(r.moneda, r.monto_real, r.monto_destino, t.moneda,
                                                      CASE WHEN p_lado = 'destino' AND t.monto_destino IS NOT NULL THEN 'destino' ELSE 'real' END))
                       FROM transaccion r
                      WHERE r.perfil_id = t.perfil_id AND r.transaccion_revertida_id = t.id AND r.estado_transaccion = 'Confirmada'), 0)
$$;

-- Lo pagado a una deuda en un mes, neto de reversiones y en su moneda (PM-3).
CREATE FUNCTION sif.pagado_en_mes(p_perfil_id uuid, p_deuda_id uuid, p_periodo text) RETURNS numeric
LANGUAGE sql STABLE AS $$
  SELECT COALESCE(sum(sif.neto_transaccion(t, 'destino')), 0) FROM transaccion t
   WHERE t.perfil_id = p_perfil_id AND t.producto_destino_id = p_deuda_id AND t.tipo = 'Transferencia' AND t.estado_transaccion = 'Confirmada'
     AND t.transaccion_revertida_id IS NULL AND NOT t.solo_referencia AND t.fecha_real BETWEEN sif.inicio_mes(p_periodo) AND sif.fin_mes(p_periodo)
$$;

-- D5 y PM-3: cuánto toca hoy de una deuda según la modalidad, en pesos. Liquidación: lo que se debe más lo ya pagado en el mes, para que
-- pagar no cambie el plan (W-5). NULL en Pago Objetivo, y si aún no hay estado de cuenta con fecha límite en el mes.
CREATE FUNCTION sif.monto_deuda(p_perfil_id uuid, p_deuda_id uuid, p_modalidad modalidad_deuda, p_periodo text) RETURNS numeric
LANGUAGE sql STABLE AS $$
  SELECT sif.en_pesos(p_perfil_id,
           CASE p_modalidad
             WHEN 'PagoMinimo' THEN (SELECT e.pago_minimo FROM estado_cuenta_tarjeta e
                                      WHERE e.perfil_id = p_perfil_id AND e.deuda_id = p_deuda_id
                                        AND e.fecha_limite_pago BETWEEN sif.inicio_mes(p_periodo) AND sif.fin_mes(p_periodo)
                                      ORDER BY e.fecha_corte DESC LIMIT 1)
             WHEN 'Liquidacion' THEN greatest(d.saldo_pendiente + sif.pagado_en_mes(p_perfil_id, p_deuda_id, p_periodo), 0) END,
           p.moneda, (now() AT TIME ZONE 'America/Mexico_City')::date)
    FROM deuda d JOIN producto p ON p.perfil_id = d.perfil_id AND p.id = d.id
   WHERE d.perfil_id = p_perfil_id AND d.id = p_deuda_id
$$;

-- Lo que se espera de un concepto en su mes: su monto por cada fecha, más lo que se pasó aquí desde otro mes (W-4).
CREATE FUNCTION sif.esperado_concepto(c concepto_presupuestal) RETURNS numeric
LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN c.estado <> 'Activo' THEN 0
              ELSE c.monto_esperado * (SELECT count(*) FROM sif.ocurrencias_mes(c.fecha_inicio, c.fecha_fin, c.periodicidad, p.periodo))
                   + COALESCE((SELECT sum(sif.en_pesos(t.perfil_id, COALESCE(t.monto_esperado, t.monto_real), t.moneda, t.fecha_esperada)) FROM transaccion t
                                WHERE t.perfil_id = c.perfil_id AND t.concepto_presupuestal_id = c.id AND t.estado_transaccion <> 'Anulada'
                                  AND t.origen_ocurrencia = 'ConceptoPresupuestal' AND t.transaccion_corregida_id IS NULL
                                  AND t.fecha_ocurrencia NOT BETWEEN sif.inicio_mes(p.periodo) AND sif.fin_mes(p.periodo)), 0) END
    FROM presupuesto p WHERE p.perfil_id = c.perfil_id AND p.id = c.presupuesto_id
$$;

-- El porcentaje de lo del hogar que le toca a un miembro: el reparto predeterminado o, si no hay, todo a quien esté solo.
CREATE FUNCTION sif.porcentaje_hogar(p_perfil_id uuid, p_miembro_id uuid) RETURNS numeric
LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN p_miembro_id IS NULL THEN 100
              WHEN g.id IS NULL THEN CASE WHEN (SELECT count(*) FROM miembro m WHERE m.perfil_id = p_perfil_id AND m.estado = 'Activo') < 2 THEN 100 ELSE 0 END
              ELSE COALESCE((SELECT x.porcentaje FROM regla_reparto_miembro x WHERE x.perfil_id = p_perfil_id AND x.regla_reparto_id = g.id AND x.miembro_id = p_miembro_id), 0) END
    FROM (SELECT 1) uno LEFT JOIN regla_reparto g ON g.perfil_id = p_perfil_id AND g.predeterminada
$$;

-- EP-9 HU-06: cada movimiento confirmado que cuenta en un presupuesto y en cuál concepto (NULL: fuera del plan). Con un miembro, su parte.
--   1. Ligado a un concepto: cuenta ahí, sin importar su fecha; no cuenta en otro mes.
--   2. Un gasto de un servicio, un pago a una deuda y lo de una meta: en su concepto, por su fecha (A-3, PM-3, D2).
--   3. Otro gasto o ingreso: en el concepto de su categoría (antes la propia que la de arriba, y antes el de su miembro que el del hogar).
--      Si dos quedan iguales, en ninguno: lo elige la persona (W-6).
-- Van netos de reversiones y sin lo que deben terceros. Un cobro, un Ajuste y un traspaso entre cuentas no cuentan (CP-14, CP-54).
CREATE FUNCTION sif.movimientos_presupuesto(p_perfil_id uuid, p_presupuesto_id uuid, p_miembro_id uuid DEFAULT NULL)
RETURNS TABLE (concepto_id uuid, transaccion_id uuid, grupo text, fecha date, monto numeric, en_pesos numeric, moneda moneda)
LANGUAGE sql STABLE AS $$
  WITH c AS MATERIALIZED (
    SELECT x.* FROM concepto_presupuestal x WHERE x.perfil_id = p_perfil_id AND x.presupuesto_id = p_presupuesto_id
  ),
  mov AS MATERIALIZED (
    SELECT t AS fila, t.id, t.tipo, t.fecha_real, t.moneda, t.categoria_id, t.servicio_id, t.ambito, t.responsable_miembro_id, t.producto_destino_id,
           t.meta_financiera_id, t.sentido_meta, t.concepto_presupuestal_id AS ligado, k.categoria_padre_id, d.moneda AS moneda_destino, d.tipo_producto AS llega_a
      FROM transaccion t
      JOIN presupuesto p ON p.perfil_id = t.perfil_id AND p.id = p_presupuesto_id
      LEFT JOIN categoria k ON k.perfil_id = t.perfil_id AND k.id = t.categoria_id
      LEFT JOIN producto d ON d.perfil_id = t.perfil_id AND d.id = t.producto_destino_id
     WHERE t.perfil_id = p_perfil_id AND t.estado_transaccion = 'Confirmada' AND t.transaccion_revertida_id IS NULL AND NOT t.solo_referencia
       AND t.tipo <> 'Ajuste' AND t.cuenta_por_cobrar_id IS NULL
       AND (t.concepto_presupuestal_id IN (SELECT c.id FROM c)
            OR (t.concepto_presupuestal_id IS NULL AND t.fecha_real BETWEEN sif.inicio_mes(p.periodo) AND sif.fin_mes(p.periodo)))
  ),
  partes AS (
    -- Ingresos y gastos: la parte del hogar o la de un miembro.
    SELECT COALESCE(m.ligado, s.id, (SELECT q.id FROM (
              SELECT c.id, rank() OVER (ORDER BY r.valor DESC) AS lugar, count(*) OVER (PARTITION BY r.valor) AS iguales
                FROM c CROSS JOIN LATERAL (SELECT (c.categoria_id = m.categoria_id)::integer * 2 + (c.miembro_id IS NOT NULL)::integer AS valor) r
               WHERE c.estado = 'Activo' AND c.tipo = CASE m.tipo WHEN 'Gasto' THEN 'GastoOperativo' ELSE 'IngresoEsperado' END::tipo_concepto_presupuestal
                 AND c.categoria_id IN (m.categoria_id, m.categoria_padre_id)
                 AND (c.miembro_id IS NULL OR (m.ambito = 'Individual' AND c.miembro_id = m.responsable_miembro_id))) q
             WHERE q.lugar = 1 AND q.iguales = 1)) AS concepto_id,
           m.id, m.tipo::text AS grupo, m.fecha_real, m.moneda,
           (SELECT sum(v.parte) FROM vw_transaccion_parte_miembro v
             WHERE v.perfil_id = p_perfil_id AND v.transaccion_id = m.id AND (p_miembro_id IS NULL OR v.miembro_id = p_miembro_id)) AS monto
      FROM mov m
      LEFT JOIN LATERAL (SELECT c.id FROM c WHERE c.servicio_id = m.servicio_id AND c.estado = 'Activo' ORDER BY c.id LIMIT 1) s ON m.tipo = 'Gasto'
     WHERE m.tipo IN ('Ingreso', 'Gasto')
    UNION ALL
    -- Pagos a una deuda.
    SELECT k.id, m.id, 'Deuda', m.fecha_real, m.moneda_destino, round(sif.neto_transaccion(m.fila, 'destino') * w.porcentaje / 100, 4)
      FROM mov m
      LEFT JOIN LATERAL (SELECT c.id, c.miembro_id FROM c WHERE c.tipo = 'Deuda' AND c.deuda_id = m.producto_destino_id AND (c.id = m.ligado OR c.estado = 'Activo')
                          ORDER BY c.id IS NOT DISTINCT FROM m.ligado DESC, c.id LIMIT 1) k ON true
     CROSS JOIN LATERAL (SELECT CASE WHEN p_miembro_id IS NULL OR k.miembro_id = p_miembro_id THEN 100 WHEN k.miembro_id IS NOT NULL THEN 0
                                     ELSE sif.porcentaje_hogar(p_perfil_id, p_miembro_id) END AS porcentaje) w
     WHERE m.tipo = 'Transferencia' AND m.llega_a = 'Deuda'
    UNION ALL
    -- Ahorro: lo ligado a una meta (un retiro resta) o a un concepto de ahorro sin meta.
    SELECT k.id, m.id, 'Ahorro', m.fecha_real, CASE WHEN m.sentido_meta = 'Retiro' THEN m.moneda ELSE COALESCE(m.moneda_destino, m.moneda) END,
           CASE WHEN m.sentido_meta = 'Retiro' THEN -1 ELSE 1 END
           * round(sif.neto_transaccion(m.fila, CASE WHEN m.sentido_meta = 'Retiro' THEN 'real' ELSE 'destino' END) * w.porcentaje / 100, 4)
      FROM mov m
      LEFT JOIN meta_financiera g ON g.perfil_id = p_perfil_id AND g.id = m.meta_financiera_id
      LEFT JOIN LATERAL (SELECT c.id, c.miembro_id FROM c WHERE c.tipo = 'AhorroProgramado' AND (c.id = m.ligado OR (c.meta_financiera_id = m.meta_financiera_id AND c.estado = 'Activo'))
                          ORDER BY c.id IS NOT DISTINCT FROM m.ligado DESC LIMIT 1) k ON true
     CROSS JOIN LATERAL (SELECT COALESCE(k.miembro_id, g.miembro_id) AS miembro_id) e
     CROSS JOIN LATERAL (SELECT CASE WHEN p_miembro_id IS NULL OR e.miembro_id = p_miembro_id THEN 100 WHEN e.miembro_id IS NOT NULL THEN 0
                                     ELSE sif.porcentaje_hogar(p_perfil_id, p_miembro_id) END AS porcentaje) w
     WHERE m.meta_financiera_id IS NOT NULL OR (m.tipo = 'Transferencia' AND k.id IS NOT NULL)
  )
  SELECT x.concepto_id, x.id, x.grupo, x.fecha_real, x.monto, sif.en_pesos(p_perfil_id, x.monto, x.moneda, x.fecha_real), x.moneda
    FROM partes x WHERE x.monto <> 0
$$;

-- D2: pone en un presupuesto abierto los conceptos de las metas activas con aportación programada que toca ese mes, uno por meta, y saca
-- (Inactivo) los de las que ya no. Con p_meta_id, solo el de esa.
CREATE FUNCTION sif.sincronizar_metas(p_perfil_id uuid, p_presupuesto_id uuid, p_meta_id uuid DEFAULT NULL) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  v_periodo text;
BEGIN
  SELECT periodo INTO v_periodo FROM presupuesto WHERE perfil_id = p_perfil_id AND id = p_presupuesto_id AND estado = 'Abierto' FOR UPDATE;
  IF v_periodo IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO concepto_presupuestal AS c (perfil_id, presupuesto_id, nombre, tipo, categoria_id, miembro_id, monto_esperado, periodicidad, prioridad,
                                          meta_financiera_id, fecha_inicio, fecha_fin, producto_id, destino_producto_id)
  SELECT m.perfil_id, p_presupuesto_id, m.nombre, 'AhorroProgramado', k.id, m.miembro_id,
         COALESCE(sif.en_pesos(m.perfil_id, m.monto_por_aportacion, m.moneda, (now() AT TIME ZONE 'America/Mexico_City')::date), 0), m.periodicidad_aportacion, m.prioridad::text,
         m.id, m.fecha_inicio_aportacion, m.fecha_fin_aportacion, m.origen_producto_id, m.destino_producto_id
    FROM meta_financiera m
    LEFT JOIN producto d ON d.perfil_id = m.perfil_id AND d.id = m.destino_producto_id
    JOIN categoria k ON k.perfil_id = m.perfil_id AND k.clave_base = CASE WHEN d.tipo_producto = 'Inversion' THEN 'inversion' ELSE 'ahorro' END
   WHERE m.perfil_id = p_perfil_id AND (p_meta_id IS NULL OR m.id = p_meta_id) AND m.estado = 'Activa' AND m.estrategia_aportacion = 'Programada'
     AND EXISTS (SELECT 1 FROM sif.ocurrencias_mes(m.fecha_inicio_aportacion, m.fecha_fin_aportacion, m.periodicidad_aportacion, v_periodo))
  ON CONFLICT (presupuesto_id, meta_financiera_id) WHERE meta_financiera_id IS NOT NULL
  DO UPDATE SET nombre = EXCLUDED.nombre, categoria_id = EXCLUDED.categoria_id, miembro_id = EXCLUDED.miembro_id, monto_esperado = EXCLUDED.monto_esperado,
                periodicidad = EXCLUDED.periodicidad, prioridad = EXCLUDED.prioridad, fecha_inicio = EXCLUDED.fecha_inicio, fecha_fin = EXCLUDED.fecha_fin,
                producto_id = EXCLUDED.producto_id, destino_producto_id = EXCLUDED.destino_producto_id, estado = 'Activo';
  UPDATE concepto_presupuestal c SET estado = 'Inactivo'
    FROM meta_financiera m
   WHERE c.perfil_id = p_perfil_id AND c.presupuesto_id = p_presupuesto_id AND c.estado = 'Activo' AND m.perfil_id = c.perfil_id AND m.id = c.meta_financiera_id
     AND (p_meta_id IS NULL OR m.id = p_meta_id)
     AND NOT (m.estado = 'Activa' AND m.estrategia_aportacion = 'Programada'
              AND EXISTS (SELECT 1 FROM sif.ocurrencias_mes(m.fecha_inicio_aportacion, m.fecha_fin_aportacion, m.periodicidad_aportacion, v_periodo)));
END
$$;

-- ---------------------------------------------------------------------------
-- Cerrar, reabrir y solo lectura (P-06)
-- ---------------------------------------------------------------------------
CREATE FUNCTION sif.trg_concepto_abierto() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM presupuesto p WHERE p.estado = 'Cerrado'
              AND ((TG_OP <> 'DELETE' AND p.perfil_id = NEW.perfil_id AND p.id = NEW.presupuesto_id)
                   OR (TG_OP <> 'INSERT' AND p.perfil_id = OLD.perfil_id AND p.id = OLD.presupuesto_id))) THEN
    RAISE EXCEPTION 'Un presupuesto cerrado no cambia' USING ERRCODE = 'SIFV1';
  END IF;
  RETURN COALESCE(NEW, OLD);
END
$$;
CREATE TRIGGER trg_concepto_abierto BEFORE INSERT OR UPDATE OR DELETE ON concepto_presupuestal
  FOR EACH ROW EXECUTE FUNCTION sif.trg_concepto_abierto();

CREATE FUNCTION sif.trg_presupuesto_estado() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.periodo <> OLD.periodo THEN
    RAISE EXCEPTION 'El mes de un presupuesto no cambia' USING ERRCODE = 'SIFV1';
  END IF;
  IF OLD.estado = 'Abierto' AND NEW.estado = 'Cerrado'
     AND EXISTS (SELECT 1 FROM transaccion t WHERE t.perfil_id = NEW.perfil_id AND t.estado_transaccion = 'Planeada'
                  AND (t.fecha_esperada BETWEEN sif.inicio_mes(NEW.periodo) AND sif.fin_mes(NEW.periodo)
                       OR t.concepto_presupuestal_id IN (SELECT c.id FROM concepto_presupuestal c WHERE c.perfil_id = NEW.perfil_id AND c.presupuesto_id = NEW.id))) THEN
    RAISE EXCEPTION 'Quedan movimientos planeados en el mes' USING ERRCODE = 'SIFV2';
  END IF;
  IF OLD.estado = 'Cerrado' AND NEW.estado = 'Abierto'
     AND EXISTS (SELECT 1 FROM presupuesto p WHERE p.perfil_id = NEW.perfil_id AND p.estado = 'Cerrado' AND p.periodo > NEW.periodo) THEN
    RAISE EXCEPTION 'Solo se reabre el presupuesto cerrado más reciente' USING ERRCODE = 'SIFV3';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER trg_presupuesto_estado BEFORE UPDATE ON presupuesto
  FOR EACH ROW EXECUTE FUNCTION sif.trg_presupuesto_estado();

-- Ligar un movimiento a un concepto: del tipo que corresponde y de un mes abierto. Una reversión y una corrección heredan el de su original.
CREATE FUNCTION sif.trg_transaccion_concepto() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  c record;
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.concepto_presupuestal_id IS DISTINCT FROM NEW.concepto_presupuestal_id
     AND EXISTS (SELECT 1 FROM concepto_presupuestal k JOIN presupuesto p ON p.perfil_id = k.perfil_id AND p.id = k.presupuesto_id
                  WHERE k.perfil_id = OLD.perfil_id AND k.id = OLD.concepto_presupuestal_id AND p.estado = 'Cerrado') THEN
    RAISE EXCEPTION 'El presupuesto de ese concepto está cerrado' USING ERRCODE = 'SIFV1';
  END IF;
  IF NEW.concepto_presupuestal_id IS NULL OR NEW.transaccion_revertida_id IS NOT NULL OR NEW.transaccion_corregida_id IS NOT NULL
     OR NEW.estado_transaccion = 'Anulada' THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW.concepto_presupuestal_id, NEW.tipo) IS NOT DISTINCT FROM (OLD.concepto_presupuestal_id, OLD.tipo) THEN
    RETURN NEW;
  END IF;
  SELECT k.tipo, k.deuda_id, p.estado INTO c
    FROM concepto_presupuestal k JOIN presupuesto p ON p.perfil_id = k.perfil_id AND p.id = k.presupuesto_id
   WHERE k.perfil_id = NEW.perfil_id AND k.id = NEW.concepto_presupuestal_id;
  IF NOT FOUND THEN
    RETURN NEW; -- la rechaza la FK
  END IF;
  IF c.estado = 'Cerrado' THEN
    RAISE EXCEPTION 'El presupuesto de ese concepto está cerrado' USING ERRCODE = 'SIFV1';
  END IF;
  IF NOT (CASE c.tipo WHEN 'GastoOperativo' THEN NEW.tipo = 'Gasto'
                     WHEN 'IngresoEsperado' THEN NEW.tipo = 'Ingreso'
                     WHEN 'AhorroProgramado' THEN NEW.tipo = 'Transferencia'
                     WHEN 'Deuda' THEN NEW.tipo = 'Transferencia' AND NEW.producto_destino_id = c.deuda_id
                     ELSE false END) THEN
    RAISE EXCEPTION 'Un concepto de tipo % no corresponde a ese movimiento', c.tipo USING ERRCODE = 'SIFV4';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER trg_transaccion_vinculo_concepto BEFORE INSERT OR UPDATE ON transaccion
  FOR EACH ROW EXECUTE FUNCTION sif.trg_transaccion_concepto();

GRANT EXECUTE ON FUNCTION
  sif.monto_meta(moneda, moneda, numeric, numeric),
  sif.inicio_mes(text),
  sif.fin_mes(text),
  sif.ocurrencias_mes(date, date, periodicidad, text),
  sif.en_pesos(uuid, numeric, moneda, date),
  sif.neto_transaccion(transaccion, text),
  sif.pagado_en_mes(uuid, uuid, text),
  sif.monto_deuda(uuid, uuid, modalidad_deuda, text),
  sif.esperado_concepto(concepto_presupuestal),
  sif.porcentaje_hogar(uuid, uuid),
  sif.movimientos_presupuesto(uuid, uuid, uuid),
  sif.sincronizar_metas(uuid, uuid, uuid)
  TO authenticated, service_role;
