-- 0013 · Reglas de contrapartes, cuentas, apartados y tarjetas (Sprint 1, EP-2 y EP-3)
-- Fuente: SIF_Historias_Usuario_MVP_v0.11.md (EP-2; EP-3 HU-01 a 07 y 10 a 15; RT-02, RT-03 y RT-06),
-- Domain_v0.22.md (Producto › Ciclo de vida) y ModeloRelacional_v0.14.md (vw_SaldoPorCobrar).
-- No agrega tablas ni columnas, y no modifica datos existentes.
--
-- SQLSTATE nuevos (DETAIL entre paréntesis):
--   SIFP7  ya hay un producto activo del mismo tipo con ese nombre (producto)
--   SIFP8  no se desactiva un producto con saldo distinto de 0 (saldo)
--   SIFP9  no se desactiva una cuenta con apartados activos (sus nombres)
--   SIFPA  un apartado activo necesita su cuenta activa (cuenta_padre)
--   SIFT6  una transacción nueva no usa un producto inactivo (producto)
--   SIFT7  una transacción nueva no usa una tarjeta inactiva (tarjeta)
--   SIFN1  el alta de una institución necesita sesión y un nombre de 1 a 100 caracteres

-- ---------------------------------------------------------------------------
-- Nombres sin repetir entre los activos (RT-06)
-- ---------------------------------------------------------------------------
CREATE UNIQUE INDEX ux_contraparte_nombre ON contraparte (perfil_id, sif.normalizar_nombre(nombre)) WHERE estado = 'Activo';
CREATE UNIQUE INDEX ux_institucion_nombre ON institucion_financiera (sif.normalizar_nombre(nombre));
-- La misma tarjeta no se registra dos veces.
CREATE UNIQUE INDEX ux_tarjeta_terminacion ON tarjeta (perfil_id, producto_id, modalidad, terminacion) WHERE estado = 'Activo';

-- El nombre vive en el subtipo y el estado en producto, así que no alcanza un índice único. El candado
-- hace que dos altas al mismo tiempo se revisen una después de la otra.
CREATE FUNCTION sif.validar_nombre_producto(p_perfil_id uuid, p_id uuid, p_tipo tipo_producto, p_nombre text) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  otro uuid;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('producto_nombre:' || p_perfil_id || ':' || p_tipo, 0));
  SELECT p.id INTO otro
    FROM producto p
    LEFT JOIN cuenta c   ON c.perfil_id = p.perfil_id AND c.id = p.id
    LEFT JOIN apartado a ON a.perfil_id = p.perfil_id AND a.id = p.id
   WHERE p.perfil_id = p_perfil_id AND p.tipo_producto = p_tipo AND p.estado = 'Activo' AND p.id <> p_id
     AND sif.normalizar_nombre(COALESCE(c.nombre, a.nombre)) = sif.normalizar_nombre(p_nombre)
   LIMIT 1;
  IF otro IS NOT NULL THEN
    RAISE EXCEPTION 'Ya hay un producto activo de tipo % con el nombre "%"', p_tipo, p_nombre
      USING ERRCODE = 'SIFP7', DETAIL = format('producto=%s', otro);
  END IF;
END
$$;

CREATE FUNCTION sif.trg_producto_nombre() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF (SELECT estado FROM producto WHERE perfil_id = NEW.perfil_id AND id = NEW.id) = 'Activo' THEN
    PERFORM sif.validar_nombre_producto(NEW.perfil_id, NEW.id, NEW.tipo_producto, NEW.nombre);
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER trg_producto_nombre BEFORE INSERT OR UPDATE OF nombre ON cuenta
  FOR EACH ROW EXECUTE FUNCTION sif.trg_producto_nombre();
CREATE TRIGGER trg_producto_nombre BEFORE INSERT OR UPDATE OF nombre ON apartado
  FOR EACH ROW EXECUTE FUNCTION sif.trg_producto_nombre();

-- ---------------------------------------------------------------------------
-- Ciclo de vida de cuentas, apartados e inversiones (EP-3 HU-03, P-09)
-- ---------------------------------------------------------------------------
-- El padre se lee con FOR SHARE: espera a que termine una desactivación en curso y ve su resultado.
CREATE FUNCTION sif.exigir_cuenta_activa(p_perfil_id uuid, p_cuenta_id uuid) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  e estado_producto;
BEGIN
  SELECT estado INTO e FROM producto WHERE perfil_id = p_perfil_id AND id = p_cuenta_id FOR SHARE;
  IF e = 'Inactivo' THEN
    RAISE EXCEPTION 'La cuenta del apartado está inactiva' USING ERRCODE = 'SIFPA', DETAIL = format('cuenta_padre=%s', p_cuenta_id);
  END IF;
END
$$;

CREATE FUNCTION sif.trg_producto_ciclo() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  saldo numeric;
  lista text;
  nombre_propio text;
  padre uuid;
BEGIN
  SELECT COALESCE(c.saldo_actual, a.saldo_actual, i.valor_actual), COALESCE(c.nombre, a.nombre), a.cuenta_padre_id
    INTO saldo, nombre_propio, padre
    FROM (SELECT NEW.perfil_id AS perfil_id, NEW.id AS id) p
    LEFT JOIN cuenta c    ON c.perfil_id = p.perfil_id AND c.id = p.id
    LEFT JOIN apartado a  ON a.perfil_id = p.perfil_id AND a.id = p.id
    LEFT JOIN inversion i ON i.perfil_id = p.perfil_id AND i.id = p.id;

  IF NEW.estado = 'Inactivo' THEN
    SELECT string_agg(a.nombre, ', ' ORDER BY a.nombre) INTO lista
      FROM apartado a JOIN producto p ON p.perfil_id = a.perfil_id AND p.id = a.id AND p.estado = 'Activo'
     WHERE a.perfil_id = NEW.perfil_id AND a.cuenta_padre_id = NEW.id;
    IF lista IS NOT NULL THEN
      RAISE EXCEPTION 'La cuenta tiene apartados activos' USING ERRCODE = 'SIFP9', DETAIL = lista;
    END IF;
    IF saldo <> 0 THEN
      RAISE EXCEPTION 'El producto tiene saldo (%) y debe quedar en 0 antes de desactivarse (P-09)', saldo
        USING ERRCODE = 'SIFP8', DETAIL = saldo::text;
    END IF;
  ELSE
    IF padre IS NOT NULL THEN
      PERFORM sif.exigir_cuenta_activa(NEW.perfil_id, padre);
    END IF;
    IF nombre_propio IS NOT NULL THEN
      PERFORM sif.validar_nombre_producto(NEW.perfil_id, NEW.id, NEW.tipo_producto, nombre_propio);
    END IF;
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER trg_producto_ciclo
  BEFORE UPDATE OF estado ON producto
  FOR EACH ROW WHEN (NEW.tipo_producto <> 'Deuda' AND OLD.estado IS DISTINCT FROM NEW.estado)
  EXECUTE FUNCTION sif.trg_producto_ciclo();

CREATE FUNCTION sif.trg_apartado_cuenta_activa() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM sif.exigir_cuenta_activa(NEW.perfil_id, NEW.cuenta_padre_id);
  RETURN NEW;
END
$$;

CREATE TRIGGER trg_apartado_cuenta_activa
  BEFORE INSERT OR UPDATE OF cuenta_padre_id ON apartado
  FOR EACH ROW EXECUTE FUNCTION sif.trg_apartado_cuenta_activa();

-- RT-02, regla 4: una transacción nueva no usa productos ni tarjetas inactivos. Tampoco se confirma una Planeada
-- sobre un producto que se desactivó después; anularla sí se puede. Una deuda nunca está Inactiva (P-09), y no se
-- bloquea aquí para no cruzarse con el cambio de estado que hace sif.aplicar_transaccion (P-04).
-- El nombre lo deja después de los demás triggers BEFORE (van en orden alfabético).
CREATE FUNCTION sif.trg_transaccion_vigentes() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  inactivo uuid;
BEGIN
  IF NEW.estado_transaccion = 'Anulada' THEN
    RETURN NEW;
  END IF;
  PERFORM 1 FROM producto
    WHERE perfil_id = NEW.perfil_id AND id IN (NEW.producto_origen_id, NEW.producto_destino_id) AND tipo_producto <> 'Deuda'
    ORDER BY id FOR SHARE;
  SELECT id INTO inactivo FROM producto
    WHERE perfil_id = NEW.perfil_id AND id IN (NEW.producto_origen_id, NEW.producto_destino_id) AND estado = 'Inactivo' LIMIT 1;
  IF inactivo IS NOT NULL THEN
    RAISE EXCEPTION 'El producto está inactivo' USING ERRCODE = 'SIFT6', DETAIL = format('producto=%s', inactivo);
  END IF;
  IF NEW.tarjeta_id IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.tarjeta_id IS DISTINCT FROM OLD.tarjeta_id)
     AND EXISTS (SELECT 1 FROM tarjeta WHERE perfil_id = NEW.perfil_id AND id = NEW.tarjeta_id AND estado = 'Inactivo') THEN
    RAISE EXCEPTION 'La tarjeta está inactiva' USING ERRCODE = 'SIFT7', DETAIL = format('tarjeta=%s', NEW.tarjeta_id);
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER trg_transaccion_vigentes
  BEFORE INSERT OR UPDATE OF estado_transaccion, producto_origen_id, producto_destino_id, tarjeta_id ON transaccion
  FOR EACH ROW EXECUTE FUNCTION sif.trg_transaccion_vigentes();

-- ---------------------------------------------------------------------------
-- Saldos
-- ---------------------------------------------------------------------------
-- Todos los productos con su nombre y saldo (EP-3 HU-11). En una deuda, el saldo es lo que se debe, en positivo.
-- El saldo de una cuenta ya incluye a sus apartados (D3).
CREATE VIEW vw_producto_saldo WITH (security_invoker = true) AS
SELECT p.perfil_id,
       p.id AS producto_id,
       p.tipo_producto,
       COALESCE(c.nombre, a.nombre, i.nombre, d.nombre)                                   AS nombre,
       p.moneda,
       p.titularidad,
       p.estado,
       COALESCE(c.saldo_actual, a.saldo_actual, i.valor_actual, d.saldo_pendiente)::numeric(19,4) AS saldo,
       a.cuenta_padre_id
  FROM producto p
  LEFT JOIN cuenta c    ON c.perfil_id = p.perfil_id AND c.id = p.id
  LEFT JOIN apartado a  ON a.perfil_id = p.perfil_id AND a.id = p.id
  LEFT JOIN inversion i ON i.perfil_id = p.perfil_id AND i.id = p.id
  LEFT JOIN deuda d     ON d.perfil_id = p.perfil_id AND d.id = p.id;

-- Parte de cada titular en el saldo de cada producto (CP-06). Un apartado usa los titulares de su cuenta.
-- Cada parte se redondea a 4 decimales y el sobrante va al Principal (o al primer titular, si no lo es):
-- la suma de las partes siempre es el saldo.
CREATE VIEW vw_producto_parte WITH (security_invoker = true) AS
SELECT x.perfil_id,
       x.producto_id,
       x.miembro_id,
       x.porcentaje,
       (CASE WHEN x.orden = 1
             THEN x.saldo - (sum(x.parte) OVER (PARTITION BY x.producto_id) - x.parte)
             ELSE x.parte END)::numeric(19,4) AS parte
  FROM (SELECT s.perfil_id, s.producto_id, pt.miembro_id, pt.porcentaje, s.saldo,
               round(s.saldo * pt.porcentaje / 100, 4) AS parte,
               row_number() OVER (PARTITION BY s.producto_id ORDER BY m.rol <> 'Principal', m.id) AS orden
          FROM vw_producto_saldo s
          JOIN producto_titular pt ON pt.perfil_id = s.perfil_id AND pt.producto_id = COALESCE(s.cuenta_padre_id, s.producto_id)
          JOIN miembro m           ON m.perfil_id = pt.perfil_id AND m.id = pt.miembro_id) x;

-- vw_SaldoPorCobrar (C5, D6): lo que falta cobrar de cada cuenta por cobrar de un gasto Confirmado.
-- Mismo cálculo que sif.recalcular_estado_cuenta_por_cobrar: monto − ajustes − cobros netos.
CREATE VIEW vw_saldo_por_cobrar WITH (security_invoker = true) AS
SELECT x.perfil_id,
       x.cuenta_por_cobrar_id,
       x.contraparte_id,
       x.moneda,
       GREATEST(x.saldo, 0)::numeric(19,4)  AS saldo_por_cobrar,
       GREATEST(-x.saldo, 0)::numeric(19,4) AS a_devolver
  FROM (SELECT c.perfil_id, c.id AS cuenta_por_cobrar_id, c.contraparte_id, g.moneda,
               CASE WHEN c.estado = 'Condonada' THEN 0 ELSE
                 c.monto
                 - COALESCE((SELECT sum(j.monto) FROM cuenta_por_cobrar_ajuste j
                              WHERE j.perfil_id = c.perfil_id AND j.cuenta_por_cobrar_id = c.id), 0)
                 - COALESCE((SELECT sum(CASE WHEN t.transaccion_revertida_id IS NULL THEN t.monto_real ELSE -t.monto_real END)
                               FROM transaccion t
                              WHERE t.perfil_id = c.perfil_id AND t.estado_transaccion = 'Confirmada'
                                AND (t.cuenta_por_cobrar_id = c.id
                                     OR t.transaccion_revertida_id IN (SELECT o.id FROM transaccion o
                                                                        WHERE o.perfil_id = c.perfil_id AND o.cuenta_por_cobrar_id = c.id
                                                                          AND o.transaccion_revertida_id IS NULL))), 0)
               END AS saldo
          FROM cuenta_por_cobrar c
          JOIN transaccion g ON g.perfil_id = c.perfil_id AND g.id = c.transaccion_id AND g.estado_transaccion = 'Confirmada') x;

-- Saldo de un producto al final de un día: el de hoy menos lo que se movió después (EP-3 HU-15).
CREATE FUNCTION sif.saldo_producto_al(p_perfil_id uuid, p_producto_id uuid, p_fecha date) RETURNS numeric
LANGUAGE sql STABLE AS $$
  SELECT s.saldo - COALESCE((
           SELECT sum(d.delta)
             FROM transaccion t
             CROSS JOIN LATERAL sif.deltas_transaccion(t) d
            WHERE t.perfil_id = p_perfil_id AND t.estado_transaccion = 'Confirmada' AND t.fecha_real > p_fecha
              AND d.registro_id = p_producto_id AND d.tabla <> 'meta_financiera'), 0)
    FROM vw_producto_saldo s
   WHERE s.perfil_id = p_perfil_id AND s.producto_id = p_producto_id
$$;

GRANT SELECT ON vw_producto_saldo, vw_producto_parte, vw_saldo_por_cobrar TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION sif.saldo_producto_al(uuid, uuid, date) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION sif.validar_nombre_producto(uuid, uuid, tipo_producto, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION sif.exigir_cuenta_activa(uuid, uuid) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Instituciones financieras (EP-3 HU-10)
-- ---------------------------------------------------------------------------
-- El catálogo es común a todos los perfiles y una sesión solo lo lee. Esta es la única forma de ampliarlo:
-- agrega un nombre que falte, o devuelve la institución que ya lo tenía. No cambia ni borra nada.
CREATE FUNCTION sif.agregar_institucion(p_nombre text, p_tipo tipo_institucion) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_id uuid;
BEGIN
  IF auth.uid() IS NULL OR p_tipo IS NULL OR COALESCE(char_length(btrim(p_nombre)), 0) NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'Falta la sesión, el tipo o un nombre válido de la institución' USING ERRCODE = 'SIFN1';
  END IF;
  INSERT INTO institucion_financiera (nombre, tipo) VALUES (btrim(p_nombre), p_tipo)
  ON CONFLICT DO NOTHING RETURNING id INTO v_id;
  IF v_id IS NULL THEN
    SELECT id INTO v_id FROM institucion_financiera WHERE sif.normalizar_nombre(nombre) = sif.normalizar_nombre(p_nombre);
  END IF;
  RETURN v_id;
END
$$;
REVOKE EXECUTE ON FUNCTION sif.agregar_institucion(text, tipo_institucion) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION sif.agregar_institucion(text, tipo_institucion) TO authenticated;
