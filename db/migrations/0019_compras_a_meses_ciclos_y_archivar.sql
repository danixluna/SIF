-- 0019 · Compras a meses, ciclos de tarjeta por días, archivar deudas y correcciones en el estado de cuenta
-- Pedido por Luna el 1-ene-2027 (EP-4; decisiones T-1 a T-5 de Domain_v0.24 y ModeloRelacional_v0.16).
--   T-1  Compra a meses dentro de una tarjeta: un solo Gasto por el total y sus mensualidades por corte.
--   T-2  Ciclo de tarjeta cada N días, con N días para pagar, además del día fijo del mes.
--   T-3  Una deuda en ceros se puede archivar (producto.estado = Inactivo) y recuperar. Cambia P-09.
--   T-4  Lo pagado antes de registrar la deuda en SIF entra en su costo. Cambia P1-07.
--   T-5  Un error corregido no cuenta en los cortes que ya pasaron, aunque la reversión lleve la fecha en que se corrigió.
-- No cambia ningún movimiento ni saldo. Al final recalcula los estados de cuenta que siguen Estimados (T-5).
--
-- SQLSTATE nuevo (DETAIL entre paréntesis):
--   SIFQ1  los datos de una compra a meses no corresponden con su tarjeta o su movimiento (motivo)
-- SIFP8 (saldo distinto de 0) también vale para archivar una deuda.

-- ---------------------------------------------------------------------------
-- Deuda: ciclo por días y lo pagado antes de SIF
-- ---------------------------------------------------------------------------
ALTER TABLE deuda
  ADD COLUMN ciclo_dias       smallint CHECK (ciclo_dias BETWEEN 7 AND 60),
  ADD COLUMN corte_referencia date,       -- un corte que se conoce; los demás caen cada ciclo_dias antes y después
  ADD COLUMN dias_para_pagar  smallint CHECK (dias_para_pagar BETWEEN 1 AND 60),
  ADD COLUMN pagado_antes     numeric(19,4) NOT NULL DEFAULT 0 CHECK (pagado_antes >= 0),
  ADD CONSTRAINT deuda_ciclo_ck CHECK (
    (ciclo_dias IS NULL) = (corte_referencia IS NULL) AND (ciclo_dias IS NULL) = (dias_para_pagar IS NULL)
    AND (ciclo_dias IS NULL OR (tipo = 'TarjetaCredito' AND dia_corte IS NULL AND dia_limite_pago IS NULL))),
  ADD CONSTRAINT deuda_pagado_antes_ck CHECK (tipo <> 'TarjetaCredito' OR pagado_antes = 0);

-- El primer corte después de una fecha, el último hasta ella (incluida) y la fecha límite de un corte. NULL sin condiciones.
CREATE FUNCTION sif.corte_siguiente(d deuda, p_fecha date) RETURNS date
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN d.ciclo_dias IS NULL THEN sif.dia_siguiente(p_fecha, d.dia_corte)
              ELSE d.corte_referencia + d.ciclo_dias * (floor((p_fecha - d.corte_referencia)::numeric / d.ciclo_dias)::integer + 1) END
$$;
CREATE FUNCTION sif.corte_anterior(d deuda, p_fecha date) RETURNS date
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN d.ciclo_dias IS NULL THEN sif.dia_anterior(p_fecha, d.dia_corte)
              ELSE d.corte_referencia + d.ciclo_dias * floor((p_fecha - d.corte_referencia)::numeric / d.ciclo_dias)::integer END
$$;
CREATE FUNCTION sif.limite_de_corte(d deuda, p_corte date) RETURNS date
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN d.ciclo_dias IS NULL THEN sif.dia_siguiente(p_corte, d.dia_limite_pago) ELSE p_corte + d.dias_para_pagar END
$$;
-- Igual que la de 0017 (que se queda para la versión anterior de la app), con cualquiera de los dos ciclos.
CREATE FUNCTION sif.proxima_fecha_pago(d deuda, p_hoy date) RETURNS date
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN x.limite >= p_hoy THEN x.limite ELSE sif.limite_de_corte(d, sif.corte_siguiente(d, p_hoy)) END
    FROM (SELECT sif.limite_de_corte(d, sif.corte_anterior(d, p_hoy)) AS limite) x
$$;

-- P1-07 con T-4: lo que se pagó antes de registrarla en SIF también es pago.
CREATE OR REPLACE VIEW vw_deuda_costo WITH (security_invoker = true) AS
SELECT d.perfil_id,
       d.id AS deuda_id,
       x.pagos::numeric(19,4) AS pagos_netos,
       (x.pagos + d.pagado_antes + d.saldo_pendiente - d.monto_original)::numeric(19,4) AS costo
  FROM deuda d
 CROSS JOIN LATERAL (
       SELECT COALESCE(sum(CASE WHEN t.producto_destino_id = d.id THEN COALESCE(t.monto_destino, t.monto_real) ELSE -t.monto_real END), 0) AS pagos
         FROM transaccion t
        WHERE t.perfil_id = d.perfil_id AND d.id IN (t.producto_origen_id, t.producto_destino_id)
          AND t.tipo = 'Transferencia' AND t.estado_transaccion = 'Confirmada' AND NOT t.solo_referencia) x;

-- ---------------------------------------------------------------------------
-- Archivar una deuda en ceros (T-3)
-- ---------------------------------------------------------------------------
ALTER TABLE producto DROP CONSTRAINT producto_estado_deuda_ck;
-- Solo una deuda se liquida (P-04). Cualquier producto en ceros se puede desactivar; en una deuda eso es archivarla.
ALTER TABLE producto ADD CONSTRAINT producto_estado_deuda_ck CHECK (tipo_producto = 'Deuda' OR estado <> 'Liquidada');

-- Activa o Liquidada lo sigue poniendo confirmarTransaccion. La persona solo archiva una en ceros, y al recuperarla queda Liquidada.
CREATE OR REPLACE FUNCTION sif.trg_estado_deuda_protegido() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  saldo numeric;
  nombre_propio text;
BEGIN
  IF NEW.tipo_producto <> 'Deuda' OR sif.aplicando_saldos() OR NEW.estado IS NOT DISTINCT FROM OLD.estado THEN
    RETURN NEW;
  END IF;
  SELECT saldo_pendiente, nombre INTO saldo, nombre_propio FROM deuda WHERE perfil_id = NEW.perfil_id AND id = NEW.id;
  IF NEW.estado = 'Inactivo' THEN
    IF saldo <> 0 THEN
      RAISE EXCEPTION 'La deuda tiene saldo (%) y debe quedar en 0 antes de archivarse (T-3)', saldo
        USING ERRCODE = 'SIFP8', DETAIL = saldo::text;
    END IF;
  ELSIF OLD.estado = 'Inactivo' AND NEW.estado = 'Liquidada' THEN
    PERFORM sif.validar_nombre_producto(NEW.perfil_id, NEW.id, NEW.tipo_producto, nombre_propio);
  ELSE
    RAISE EXCEPTION 'El estado de una deuda (Activa o Liquidada) lo pone confirmarTransaccion (P-04)' USING ERRCODE = 'SIFA0';
  END IF;
  RETURN NEW;
END
$$;

-- Igual que en 0017, pero el nombre de una tarjeta archivada queda libre.
CREATE OR REPLACE FUNCTION sif.validar_nombre_producto(p_perfil_id uuid, p_id uuid, p_tipo tipo_producto, p_nombre text) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  otro uuid;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('producto_nombre:' || p_perfil_id || ':' || p_tipo, 0));
  SELECT p.id INTO otro
    FROM producto p
    LEFT JOIN cuenta c   ON c.perfil_id = p.perfil_id AND c.id = p.id
    LEFT JOIN apartado a ON a.perfil_id = p.perfil_id AND a.id = p.id
    LEFT JOIN inversion i ON i.perfil_id = p.perfil_id AND i.id = p.id
    LEFT JOIN deuda d    ON d.perfil_id = p.perfil_id AND d.id = p.id
   WHERE p.perfil_id = p_perfil_id AND p.tipo_producto = p_tipo AND p.id <> p_id
     AND (p.estado = 'Activo' OR (d.tipo = 'TarjetaCredito' AND p.estado <> 'Inactivo'))
     AND sif.normalizar_nombre(COALESCE(c.nombre, a.nombre, i.nombre, d.nombre)) = sif.normalizar_nombre(p_nombre)
   LIMIT 1;
  IF otro IS NOT NULL THEN
    RAISE EXCEPTION 'Ya hay un producto activo de tipo % con el nombre "%"', p_tipo, p_nombre
      USING ERRCODE = 'SIFP7', DETAIL = format('producto=%s', otro);
  END IF;
END
$$;

-- ---------------------------------------------------------------------------
-- Errores corregidos (T-5)
-- ---------------------------------------------------------------------------
-- Una reversión que deshace un error de captura, no dinero que de verdad regresó: un Ajuste, o la de un movimiento que ya tiene
-- otro en su lugar. Lleva la fecha en que se corrigió (Domain, Reversión), pero el error nunca pasó en el banco.
CREATE FUNCTION sif.deshace_error(r transaccion) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT r.transaccion_revertida_id IS NOT NULL
         AND (r.tipo = 'Ajuste' OR EXISTS (
               SELECT 1 FROM transaccion n
                WHERE n.perfil_id = r.perfil_id AND n.transaccion_corregida_id = r.transaccion_revertida_id AND n.estado_transaccion <> 'Anulada'))
$$;

-- sif.saldo_producto_al sin los errores que se corrigieron después de p_fecha: lo que de verdad había ese día.
CREATE FUNCTION sif.saldo_corregido_al(p_perfil_id uuid, p_producto_id uuid, p_fecha date) RETURNS numeric
LANGUAGE sql STABLE AS $$
  SELECT sif.saldo_producto_al(p_perfil_id, p_producto_id, p_fecha) + COALESCE((
           SELECT sum(d.delta)
             FROM transaccion r
             JOIN transaccion o ON o.perfil_id = r.perfil_id AND o.id = r.transaccion_revertida_id
            CROSS JOIN LATERAL sif.deltas_transaccion(r) d
            WHERE r.perfil_id = p_perfil_id AND r.estado_transaccion = 'Confirmada' AND r.fecha_real > p_fecha AND o.fecha_real <= p_fecha
              AND sif.deshace_error(r) AND d.registro_id = p_producto_id AND d.tabla <> 'meta_financiera'), 0)
$$;

-- ---------------------------------------------------------------------------
-- Compras a meses sin intereses (T-1)
-- ---------------------------------------------------------------------------
-- El Gasto por el total ya subió lo que se debe y bajó el crédito disponible. Esto solo dice cuánto de ese saldo toca en cada corte.
-- transaccion_id: el Gasto de la compra; en una ya empezada, el Ajuste que agregó lo que faltaba, o NULL si ya estaba en el saldo.
CREATE TABLE compra_meses (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  perfil_id             uuid NOT NULL REFERENCES perfil_financiero (id),
  deuda_id              uuid NOT NULL,
  transaccion_id        uuid,
  descripcion           text CHECK (char_length(btrim(descripcion)) BETWEEN 1 AND 100),
  monto_total           numeric(19,4) NOT NULL CHECK (monto_total > 0),
  meses                 smallint NOT NULL CHECK (meses BETWEEN 2 AND 60),
  mensualidades_previas smallint NOT NULL DEFAULT 0 CHECK (mensualidades_previas >= 0),   -- las que ya pasaron antes de SIF
  fecha                 date NOT NULL,            -- la de la compra o, ya empezada, desde cuándo cuentan los cortes
  fecha_cancelacion     date,                     -- desde ese día ya no hay mensualidades; si es `fecha`, fue un error
  fecha_registro        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (perfil_id, id),
  UNIQUE (transaccion_id),
  FOREIGN KEY (perfil_id, deuda_id)       REFERENCES deuda (perfil_id, id),
  FOREIGN KEY (perfil_id, transaccion_id) REFERENCES transaccion (perfil_id, id),
  CONSTRAINT compra_meses_previas_ck     CHECK (mensualidades_previas < meses),
  CONSTRAINT compra_meses_descripcion_ck CHECK (transaccion_id IS NOT NULL OR descripcion IS NOT NULL),
  CONSTRAINT compra_meses_cancelacion_ck CHECK (fecha_cancelacion >= fecha)
);
CREATE INDEX ix_compra_meses_deuda ON compra_meses (perfil_id, deuda_id);

CREATE TABLE compra_meses_mensualidad (
  compra_meses_id uuid NOT NULL,
  numero          smallint NOT NULL CHECK (numero > 0),
  perfil_id       uuid NOT NULL REFERENCES perfil_financiero (id),
  fecha_corte     date NOT NULL,       -- el corte en que se cobra
  monto           numeric(19,4) NOT NULL CHECK (monto > 0),
  PRIMARY KEY (compra_meses_id, numero),
  FOREIGN KEY (perfil_id, compra_meses_id) REFERENCES compra_meses (perfil_id, id) ON DELETE CASCADE
);

CREATE FUNCTION sif.trg_compra_meses_validar() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  t transaccion%ROWTYPE;
  motivo text;
BEGIN
  IF (SELECT tipo FROM deuda WHERE perfil_id = NEW.perfil_id AND id = NEW.deuda_id) IS DISTINCT FROM 'TarjetaCredito' THEN
    motivo := 'deuda';
  ELSIF NEW.transaccion_id IS NOT NULL THEN
    SELECT * INTO t FROM transaccion WHERE perfil_id = NEW.perfil_id AND id = NEW.transaccion_id;
    IF t.id IS NULL OR t.estado_transaccion <> 'Confirmada' OR t.transaccion_revertida_id IS NOT NULL OR t.solo_referencia OR t.fecha_real <> NEW.fecha THEN
      motivo := 'transaccion';
    ELSIF t.tipo = 'Gasto' THEN
      IF t.producto_origen_id <> NEW.deuda_id OR t.monto_real <> NEW.monto_total OR NEW.mensualidades_previas <> 0 THEN motivo := 'gasto'; END IF;
    ELSIF t.tipo <> 'Ajuste' OR t.producto_destino_id IS DISTINCT FROM NEW.deuda_id THEN
      motivo := 'ajuste';
    END IF;
  END IF;
  IF motivo IS NOT NULL THEN
    RAISE EXCEPTION 'La compra a meses no corresponde con su tarjeta o su movimiento (T-1)' USING ERRCODE = 'SIFQ1', DETAIL = motivo;
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER trg_compra_meses_validar
  BEFORE INSERT OR UPDATE OF deuda_id, transaccion_id, monto_total, mensualidades_previas, fecha ON compra_meses
  FOR EACH ROW EXECUTE FUNCTION sif.trg_compra_meses_validar();

ALTER TABLE compra_meses ENABLE ROW LEVEL SECURITY;
ALTER TABLE compra_meses_mensualidad ENABLE ROW LEVEL SECURITY;
CREATE POLICY perfil_propio ON compra_meses FOR ALL TO authenticated
  USING (sif.es_mi_perfil(perfil_id)) WITH CHECK (sif.es_mi_perfil(perfil_id));
CREATE POLICY perfil_propio ON compra_meses_mensualidad FOR ALL TO authenticated
  USING (sif.es_mi_perfil(perfil_id)) WITH CHECK (sif.es_mi_perfil(perfil_id));
GRANT SELECT, INSERT, UPDATE, DELETE ON compra_meses, compra_meses_mensualidad TO authenticated, service_role;
CREATE TRIGGER trg_bitacora AFTER INSERT OR UPDATE OR DELETE ON compra_meses
  FOR EACH ROW EXECUTE FUNCTION sif.trg_bitacora('id');
CREATE TRIGGER trg_bitacora AFTER INSERT OR UPDATE OR DELETE ON compra_meses_mensualidad
  FOR EACH ROW EXECUTE FUNCTION sif.trg_bitacora('compra_meses_id', 'numero');

-- La mensualidad n: partes iguales redondeadas a centavos (RT-04); la última lleva la diferencia. 2,000 a 3: 666.67, 666.67 y 666.66.
CREATE FUNCTION sif.monto_mensualidad(p_total numeric, p_meses integer, p_numero integer) RETURNS numeric
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN p_numero = p_meses THEN p_total - round(p_total / p_meses, 2) * (p_meses - 1) ELSE round(p_total / p_meses, 2) END
$$;
-- Lo que falta de una compra ya empezada.
CREATE FUNCTION sif.resto_a_meses(p_total numeric, p_meses integer, p_previas integer) RETURNS numeric
LANGUAGE sql IMMUTABLE AS $$
  SELECT p_total - round(p_total / p_meses, 2) * p_previas
$$;

-- ---------------------------------------------------------------------------
-- Estado de cuenta con mensualidades
-- ---------------------------------------------------------------------------
ALTER TABLE estado_cuenta_tarjeta
  ADD COLUMN mensualidades_periodo numeric(19,4) NOT NULL DEFAULT 0 CHECK (mensualidades_periodo >= 0),   -- las que tocan en este corte
  ADD COLUMN meses_por_vencer      numeric(19,4) NOT NULL DEFAULT 0 CHECK (meses_por_vencer >= 0);       -- las de cortes siguientes

-- PM-01 con T-1: la regla de Banco de México se aplica al saldo que no está a meses, y el banco le suma las mensualidades del corte.
-- Lo exigible (saldo menos lo que aún no vence) es el tope, y también el pago para no generar intereses.
CREATE FUNCTION sif.pago_minimo_con_meses(p_saldo numeric, p_intereses numeric, p_limite numeric, p_mensualidades numeric, p_por_vencer numeric)
RETURNS numeric
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN p_saldo - p_por_vencer <= 0 THEN 0
              ELSE round(least(p_saldo - p_por_vencer,
                               sif.pago_minimo_sugerido(p_saldo - p_por_vencer - p_mensualidades, p_intereses, p_limite) + p_mensualidades), 2) END
$$;

DROP FUNCTION sif.calcular_estado_cuenta(uuid, uuid, date, date);
-- El saldo al corte, los intereses del periodo (menos los que se deshicieron), las mensualidades y si hubo movimientos.
-- Lo que deshace un error cuenta en la fecha del error (T-5).
CREATE FUNCTION sif.calcular_estado_cuenta(p_perfil_id uuid, p_deuda_id uuid, p_inicio date, p_corte date)
RETURNS TABLE (saldo numeric, intereses numeric, mensualidades numeric, por_vencer numeric, movimientos boolean)
LANGUAGE sql STABLE AS $$
  SELECT sif.saldo_corregido_al(p_perfil_id, p_deuda_id, p_corte), m.intereses, c.mensualidades, c.por_vencer, m.movimientos
    FROM (SELECT greatest(COALESCE(sum(CASE WHEN c.clave_base = 'intereses' AND t.tipo = 'Gasto' THEN t.monto_real
                                            WHEN co.clave_base = 'intereses' AND o.tipo = 'Gasto' THEN -t.monto_real END), 0), 0) AS intereses,
                 count(*) > 0 AS movimientos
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

-- Igual que en 0017, con los dos ciclos y las mensualidades.
CREATE OR REPLACE FUNCTION sif.generar_estados_cuenta(p_perfil_id uuid, p_hoy date) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  d deuda%ROWTYPE;
  primera date;
  v_inicio date;
  v_corte date;
  e record;
BEGIN
  FOR d IN SELECT * FROM deuda WHERE perfil_id = p_perfil_id AND tipo = 'TarjetaCredito'
                                 AND (ciclo_dias IS NOT NULL OR (dia_corte IS NOT NULL AND dia_limite_pago IS NOT NULL)) ORDER BY id LOOP
    PERFORM pg_advisory_xact_lock(hashtextextended('estado_cuenta:' || d.id, 0));
    SELECT max(fecha_corte) INTO v_corte FROM estado_cuenta_tarjeta WHERE perfil_id = p_perfil_id AND deuda_id = d.id;
    IF v_corte IS NOT NULL THEN
      v_inicio := v_corte + 1;
      v_corte := sif.corte_siguiente(d, v_corte);
    ELSE
      -- D8, CP-68: el primero es el del corte que sigue al primer movimiento, y empieza después del corte anterior.
      SELECT min(t.fecha_real) INTO primera FROM transaccion t
       WHERE t.perfil_id = p_perfil_id AND d.id IN (t.producto_origen_id, t.producto_destino_id)
         AND t.estado_transaccion = 'Confirmada' AND NOT t.solo_referencia;
      CONTINUE WHEN primera IS NULL;
      v_corte := sif.corte_siguiente(d, primera - 1);
      v_inicio := sif.corte_anterior(d, v_corte - 1) + 1;
    END IF;
    WHILE v_corte <= p_hoy LOOP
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
      v_corte := sif.corte_siguiente(d, v_corte);
    END LOOP;
  END LOOP;
END
$$;

CREATE OR REPLACE FUNCTION sif.recalcular_estados_cuenta(p_perfil_id uuid, p_deuda_id uuid, p_desde date) RETURNS void
LANGUAGE sql AS $$
  UPDATE estado_cuenta_tarjeta x
     SET saldo_al_corte = n.saldo, intereses_periodo = n.intereses, mensualidades_periodo = n.mensualidades, meses_por_vencer = n.por_vencer,
         pago_minimo_sugerido = n.minimo, pago_minimo = n.minimo
    FROM (SELECT e.id, c.saldo, c.intereses, c.mensualidades, c.por_vencer,
                 sif.pago_minimo_con_meses(c.saldo, c.intereses, e.limite_credito_al_corte, c.mensualidades, c.por_vencer) AS minimo
            FROM estado_cuenta_tarjeta e
           CROSS JOIN LATERAL sif.calcular_estado_cuenta(e.perfil_id, e.deuda_id, e.fecha_inicio_periodo, e.fecha_corte) c
           WHERE e.perfil_id = p_perfil_id AND e.deuda_id = p_deuda_id AND e.estado = 'Estimado' AND e.fecha_corte >= p_desde) n
   WHERE x.perfil_id = p_perfil_id AND x.id = n.id
     AND (x.saldo_al_corte, x.intereses_periodo, x.mensualidades_periodo, x.meses_por_vencer, x.pago_minimo_sugerido)
         IS DISTINCT FROM (n.saldo, n.intereses, n.mensualidades, n.por_vencer, n.minimo)
$$;

-- Igual que en 0017, sin avisos de una tarjeta archivada.
CREATE OR REPLACE FUNCTION sif.generar_avisos_estado_cuenta(p_perfil_id uuid, p_hoy date) RETURNS void
LANGUAGE sql AS $$
  INSERT INTO aviso_estado_cuenta (perfil_id, estado_cuenta_tarjeta_id, tipo_aviso, falta_minimo)
  SELECT e.perfil_id, e.id,
         (CASE WHEN p_hoy > e.fecha_limite_pago THEN 'Vencido' WHEN p_hoy = e.fecha_limite_pago THEN 'PreventivoDiaLimite'
               ELSE 'PreventivoDiaMenos3' END)::tipo_aviso,
         v.falta_minimo
    FROM estado_cuenta_tarjeta e
    JOIN vw_estado_cuenta_tarjeta_pago v ON v.perfil_id = e.perfil_id AND v.estado_cuenta_tarjeta_id = e.id
    JOIN producto p ON p.perfil_id = e.perfil_id AND p.id = e.deuda_id AND p.estado <> 'Inactivo'
   WHERE e.perfil_id = p_perfil_id AND p_hoy >= e.fecha_limite_pago - 3 AND v.falta_minimo > 0
     AND NOT EXISTS (SELECT 1 FROM estado_cuenta_tarjeta z WHERE z.perfil_id = e.perfil_id AND z.deuda_id = e.deuda_id AND z.fecha_corte > e.fecha_corte)
  ON CONFLICT (estado_cuenta_tarjeta_id, tipo_aviso) DO NOTHING
$$;

-- ---------------------------------------------------------------------------
-- Alta y cambios de una compra a meses
-- ---------------------------------------------------------------------------
-- La primera mensualidad que falta toca en el primer corte desde p_fecha (incluido), y las demás, una en cada corte siguiente.
CREATE FUNCTION sif.registrar_compra_meses(p_perfil_id uuid, p_deuda_id uuid, p_transaccion_id uuid, p_descripcion text,
                                           p_total numeric, p_meses integer, p_previas integer, p_fecha date) RETURNS uuid
LANGUAGE plpgsql AS $$
DECLARE
  d deuda%ROWTYPE;
  v_id uuid;
  v_corte date := p_fecha - 1;
BEGIN
  SELECT * INTO d FROM deuda WHERE perfil_id = p_perfil_id AND id = p_deuda_id;
  IF sif.corte_siguiente(d, v_corte) IS NULL THEN
    RAISE EXCEPTION 'La tarjeta no tiene fecha de corte (T-1)' USING ERRCODE = 'SIFQ1', DETAIL = 'corte';
  END IF;
  INSERT INTO compra_meses (perfil_id, deuda_id, transaccion_id, descripcion, monto_total, meses, mensualidades_previas, fecha)
  VALUES (p_perfil_id, p_deuda_id, p_transaccion_id, p_descripcion, p_total, p_meses, p_previas, p_fecha)
  RETURNING id INTO v_id;
  FOR n IN p_previas + 1 .. p_meses LOOP
    v_corte := sif.corte_siguiente(d, v_corte);
    INSERT INTO compra_meses_mensualidad (compra_meses_id, numero, perfil_id, fecha_corte, monto)
    VALUES (v_id, n, p_perfil_id, v_corte, sif.monto_mensualidad(p_total, p_meses, n));
  END LOOP;
  PERFORM sif.recalcular_estados_cuenta(p_perfil_id, p_deuda_id, p_fecha);
  RETURN v_id;
END
$$;

-- El banco cobra de una vez lo que falta: todo toca en el próximo corte. Los cortes que ya pasaron no cambian.
CREATE FUNCTION sif.adelantar_compra_meses(p_perfil_id uuid, p_id uuid, p_hoy date) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  d deuda%ROWTYPE;
  v_corte date;
BEGIN
  SELECT x.* INTO d FROM deuda x JOIN compra_meses c ON c.perfil_id = x.perfil_id AND c.deuda_id = x.id WHERE c.perfil_id = p_perfil_id AND c.id = p_id;
  v_corte := sif.corte_siguiente(d, p_hoy - 1);
  UPDATE compra_meses_mensualidad SET fecha_corte = v_corte WHERE perfil_id = p_perfil_id AND compra_meses_id = p_id AND fecha_corte > v_corte;
  PERFORM sif.recalcular_estados_cuenta(p_perfil_id, d.id, p_hoy);
END
$$;

-- Se registró por error y su saldo no cambia (ya estaba en el de la tarjeta). Con movimiento, se cancela al deshacerlo.
CREATE FUNCTION sif.quitar_compra_meses(p_perfil_id uuid, p_id uuid) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  c compra_meses%ROWTYPE;
BEGIN
  UPDATE compra_meses SET fecha_cancelacion = fecha WHERE perfil_id = p_perfil_id AND id = p_id AND transaccion_id IS NULL RETURNING * INTO c;
  PERFORM sif.recalcular_estados_cuenta(p_perfil_id, c.deuda_id, c.fecha);
END
$$;

-- Si cambia el ciclo de la tarjeta, las mensualidades que faltan pasan a los cortes nuevos, después del último estado de cuenta.
CREATE FUNCTION sif.trg_deuda_ciclo_mensualidades() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  ultimo date;
  c record;
  f record;
  v_corte date;
BEGIN
  SELECT COALESCE(max(fecha_corte), '-infinity') INTO ultimo FROM estado_cuenta_tarjeta WHERE perfil_id = NEW.perfil_id AND deuda_id = NEW.id;
  FOR c IN SELECT id, greatest(ultimo, fecha - 1) AS desde FROM compra_meses WHERE perfil_id = NEW.perfil_id AND deuda_id = NEW.id AND fecha_cancelacion IS NULL LOOP
    v_corte := c.desde;
    -- Las que se adelantaron juntas siguen juntas.
    FOR f IN SELECT array_agg(q.numero) AS numeros FROM compra_meses_mensualidad q
              WHERE q.perfil_id = NEW.perfil_id AND q.compra_meses_id = c.id AND q.fecha_corte > ultimo GROUP BY q.fecha_corte ORDER BY q.fecha_corte LOOP
      v_corte := sif.corte_siguiente(NEW, v_corte);
      EXIT WHEN v_corte IS NULL;
      UPDATE compra_meses_mensualidad SET fecha_corte = v_corte WHERE perfil_id = NEW.perfil_id AND compra_meses_id = c.id AND numero = ANY (f.numeros);
    END LOOP;
  END LOOP;
  RETURN NULL;
END
$$;
CREATE TRIGGER trg_deuda_ciclo_mensualidades
  AFTER UPDATE OF dia_corte, ciclo_dias, corte_referencia ON deuda
  FOR EACH ROW WHEN ((OLD.dia_corte, OLD.ciclo_dias, OLD.corte_referencia) IS DISTINCT FROM (NEW.dia_corte, NEW.ciclo_dias, NEW.corte_referencia))
  EXECUTE FUNCTION sif.trg_deuda_ciclo_mensualidades();

-- ---------------------------------------------------------------------------
-- Después de confirmar: cancela la compra a meses que se deshizo y recalcula los estados de cuenta
-- ---------------------------------------------------------------------------
-- Va después de trg_transaccion_aplicar, que mueve los saldos y recalcula desde la fecha del movimiento (0017).
CREATE FUNCTION sif.trg_transaccion_cortes() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  o transaccion%ROWTYPE;
  revertido numeric;
BEGIN
  SELECT * INTO o FROM transaccion WHERE perfil_id = NEW.perfil_id AND id = COALESCE(NEW.transaccion_revertida_id, NEW.transaccion_corregida_id);
  IF NEW.transaccion_revertida_id IS NOT NULL THEN
    SELECT COALESCE(sum(r.monto_real), 0) INTO revertido FROM transaccion r
     WHERE r.perfil_id = o.perfil_id AND r.transaccion_revertida_id = o.id AND r.estado_transaccion = 'Confirmada';
    -- Una devolución parcial abona a la tarjeta y las mensualidades siguen igual.
    UPDATE compra_meses SET fecha_cancelacion = CASE WHEN sif.deshace_error(NEW) THEN fecha ELSE NEW.fecha_real END
     WHERE perfil_id = o.perfil_id AND transaccion_id = o.id AND fecha_cancelacion IS NULL AND revertido >= o.monto_real;
  END IF;
  PERFORM sif.recalcular_estados_cuenta(d.perfil_id, d.id, o.fecha_real)
     FROM deuda d WHERE d.perfil_id = o.perfil_id AND d.id IN (o.producto_origen_id, o.producto_destino_id) AND d.tipo = 'TarjetaCredito';
  RETURN NULL;
END
$$;
CREATE TRIGGER trg_transaccion_cortes
  AFTER INSERT OR UPDATE OF estado_transaccion ON transaccion
  FOR EACH ROW WHEN (NEW.estado_transaccion = 'Confirmada' AND NOT NEW.solo_referencia
                     AND (NEW.transaccion_revertida_id IS NOT NULL OR NEW.transaccion_corregida_id IS NOT NULL))
  EXECUTE FUNCTION sif.trg_transaccion_cortes();

GRANT EXECUTE ON FUNCTION
  sif.corte_siguiente(deuda, date), sif.corte_anterior(deuda, date), sif.limite_de_corte(deuda, date), sif.proxima_fecha_pago(deuda, date),
  sif.deshace_error(transaccion), sif.saldo_corregido_al(uuid, uuid, date),
  sif.monto_mensualidad(numeric, integer, integer), sif.resto_a_meses(numeric, integer, integer),
  sif.pago_minimo_con_meses(numeric, numeric, numeric, numeric, numeric),
  sif.calcular_estado_cuenta(uuid, uuid, date, date),
  sif.registrar_compra_meses(uuid, uuid, uuid, text, numeric, integer, integer, date),
  sif.adelantar_compra_meses(uuid, uuid, date), sif.quitar_compra_meses(uuid, uuid)
  TO authenticated, service_role;

-- T-5: los Estimados que una corrección dejó con el saldo viejo y el nuevo sumados. Uno Confirmado no cambia.
DO $$
BEGIN
  PERFORM sif.recalcular_estados_cuenta(d.perfil_id, d.id, '-infinity') FROM deuda d WHERE d.tipo = 'TarjetaCredito';
END
$$;
