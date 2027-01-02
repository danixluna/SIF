-- 0014 · Movimientos confirmados y cuentas por cobrar (Sprint 2, EP-10 HU-01, 05, 07, 08, 09 y 11; EP-12 HU-03 a 06)
-- Fuente: SIF_Historias_Usuario_MVP_v0.11.md, Domain_v0.22.md (Transacciones, Cuenta por Cobrar) y
-- ModeloRelacional_v0.14.md (vw_TransaccionParteMiembro, CuentaPorCobrar).
-- No agrega tablas ni columnas, y no modifica datos existentes.
--
-- SQLSTATE nuevos (DETAIL entre paréntesis):
--   SIFT8  la tarjeta no carga al producto del movimiento (tarjeta)
--   SIFX4  un cobro no es mayor que lo que falta cobrar (saldo)
--   SIFX5  solo se cobra o se condona lo que sigue pendiente de un gasto Confirmado (cuenta_por_cobrar)
--   SIFX6  un cobro va en la moneda del gasto de origen (moneda)
--   SIFX7  una cuenta por cobrar condonada no cambia de estado (cuenta_por_cobrar)
--   SIFX8  las cuentas por cobrar nacen de un Gasto y no suman más que su monto (transaccion)

-- ---------------------------------------------------------------------------
-- Tipo de cambio de una transferencia entre monedas (EP-10 HU-07, P-01, P1-02)
-- ---------------------------------------------------------------------------
-- La persona captura lo que salió y lo que llegó, y el tipo de cambio sale de ahí: MXN por 1 USD, a 6 decimales.
-- En montos grandes ese redondeo mueve el resultado más de 0.0001 (333.33 USD → 6,166.61 MXN), así que
-- trg_transaccion_validar acepta también el tipo de cambio que resulta de los dos montos.
CREATE FUNCTION sif.tipo_cambio_resultante(p_moneda_origen moneda, p_sale numeric, p_llega numeric) RETURNS numeric
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT round(CASE p_moneda_origen WHEN 'USD' THEN p_llega / p_sale ELSE p_sale / p_llega END, 6)
$$;

-- Igual que en 0011, más el tipo de cambio resultante y la tarjeta.
CREATE OR REPLACE FUNCTION sif.trg_transaccion_validar() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  origen   producto%ROWTYPE;
  destino  producto%ROWTYPE;
  cat      categoria%ROWTYPE;
  cat_clave text;
  padre_clave text;
  esperado numeric;
BEGIN
  IF NEW.producto_origen_id IS NOT NULL THEN
    SELECT * INTO origen FROM producto WHERE perfil_id = NEW.perfil_id AND id = NEW.producto_origen_id;
  END IF;
  IF NEW.producto_destino_id IS NOT NULL THEN
    SELECT * INTO destino FROM producto WHERE perfil_id = NEW.perfil_id AND id = NEW.producto_destino_id;
  END IF;

  -- P1-15: moneda del producto origen, o del destino si no hay origen.
  -- Si el producto no es del perfil, no se encuentra: la FK compuesta lo rechaza después.
  NEW.moneda := COALESCE(origen.moneda, destino.moneda, NEW.moneda);

  -- P1-02: transferencia entre monedas.
  IF NEW.tipo = 'Transferencia' AND NEW.estado_transaccion = 'Confirmada' THEN
    IF origen.moneda <> destino.moneda THEN
      IF NEW.monto_destino IS NULL THEN
        RAISE EXCEPTION 'Una transferencia entre monedas distintas lleva monto destino y tipo de cambio'
          USING ERRCODE = 'SIFT1';
      END IF;
      esperado := CASE WHEN origen.moneda = 'USD' THEN NEW.monto_real * NEW.tipo_cambio_aplicado
                       ELSE NEW.monto_real / NEW.tipo_cambio_aplicado END;
      IF abs(NEW.monto_destino - esperado) > 0.0001
         AND NEW.tipo_cambio_aplicado IS DISTINCT FROM sif.tipo_cambio_resultante(origen.moneda, NEW.monto_real, NEW.monto_destino) THEN
        RAISE EXCEPTION 'El monto destino (%) no corresponde al monto y tipo de cambio (esperado %)',
          NEW.monto_destino, round(esperado, 4) USING ERRCODE = 'SIFT2';
      END IF;
    ELSIF NEW.monto_destino IS NOT NULL THEN
      RAISE EXCEPTION 'Una transferencia entre productos de la misma moneda no lleva monto destino ni tipo de cambio'
        USING ERRCODE = 'SIFT1';
    END IF;
  END IF;

  -- P0-01: la categoría aplica al tipo de la transacción.
  IF NEW.categoria_id IS NOT NULL THEN
    SELECT * INTO cat FROM categoria WHERE perfil_id = NEW.perfil_id AND id = NEW.categoria_id;
    IF (NEW.tipo = 'Ingreso' AND NOT cat.aplica_ingreso)
       OR (NEW.tipo = 'Gasto' AND NOT cat.aplica_gasto)
       OR (NEW.tipo = 'Transferencia' AND NOT cat.aplica_transferencia) THEN
      RAISE EXCEPTION 'La categoría "%" no aplica a %', cat.nombre, NEW.tipo USING ERRCODE = 'SIFT3';
    END IF;
    cat_clave := cat.clave_base;
    SELECT clave_base INTO padre_clave FROM categoria WHERE perfil_id = NEW.perfil_id AND id = cat.categoria_padre_id;
  END IF;

  -- P0-04: Inversión como origen de un Gasto solo con categoría Comisiones (o subcategoría);
  -- Deuda como destino de un Ingreso solo con Reembolsos o Contracargos.
  -- Se identifica la categoría base por su clave, que no cambia al renombrarla (0011).
  IF NEW.tipo = 'Gasto' AND origen.tipo_producto = 'Inversion'
     AND 'comisiones' NOT IN (COALESCE(cat_clave, ''), COALESCE(padre_clave, '')) THEN
    RAISE EXCEPTION 'Un gasto desde una inversión solo puede ser de la categoría Comisiones' USING ERRCODE = 'SIFT4';
  END IF;
  IF NEW.tipo = 'Ingreso' AND destino.tipo_producto = 'Deuda'
     AND NOT (COALESCE(cat_clave, '') IN ('reembolsos', 'contracargos') OR COALESCE(padre_clave, '') IN ('reembolsos', 'contracargos')) THEN
    RAISE EXCEPTION 'Un ingreso hacia una deuda solo puede ser de la categoría Reembolsos o Contracargos' USING ERRCODE = 'SIFT4';
  END IF;

  -- X-01: el recibo es de la misma nómina.
  IF NEW.recibo_nomina_id IS NOT NULL
     AND (SELECT nomina_id FROM recibo_nomina WHERE perfil_id = NEW.perfil_id AND id = NEW.recibo_nomina_id)
         IS DISTINCT FROM NEW.nomina_id THEN
    RAISE EXCEPTION 'El recibo no es de la nómina de la transacción' USING ERRCODE = 'SIFT5';
  END IF;

  -- EP-10 HU-01: la tarjeta carga al producto del movimiento. Si no es del perfil, la rechaza la FK compuesta.
  IF NEW.tarjeta_id IS NOT NULL
     AND (SELECT producto_id FROM tarjeta WHERE perfil_id = NEW.perfil_id AND id = NEW.tarjeta_id)
         NOT IN (COALESCE(NEW.producto_origen_id, NEW.producto_destino_id), COALESCE(NEW.producto_destino_id, NEW.producto_origen_id)) THEN
    RAISE EXCEPTION 'La tarjeta no carga a ese producto' USING ERRCODE = 'SIFT8', DETAIL = format('tarjeta=%s', NEW.tarjeta_id);
  END IF;

  RETURN NEW;
END
$$;

-- ---------------------------------------------------------------------------
-- Cuentas por cobrar (EP-12 HU-03, HU-04 y HU-06)
-- ---------------------------------------------------------------------------
-- HU-03, CP-16: nacen de un Gasto, y juntas no superan su monto.
CREATE FUNCTION sif.trg_cxc_tope() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  g transaccion%ROWTYPE;
BEGIN
  SELECT * INTO g FROM transaccion WHERE perfil_id = NEW.perfil_id AND id = NEW.transaccion_id FOR UPDATE;
  IF g.tipo <> 'Gasto' OR g.transaccion_revertida_id IS NOT NULL
     OR (SELECT sum(monto) FROM cuenta_por_cobrar WHERE perfil_id = NEW.perfil_id AND transaccion_id = NEW.transaccion_id)
        > COALESCE(g.monto_real, g.monto_esperado) THEN
    RAISE EXCEPTION 'Las cuentas por cobrar no pueden sumar más que el gasto' USING ERRCODE = 'SIFX8', DETAIL = format('transaccion=%s', g.id);
  END IF;
  RETURN NULL;
END
$$;

CREATE TRIGGER trg_cxc_tope
  AFTER INSERT OR UPDATE OF monto, transaccion_id ON cuenta_por_cobrar
  FOR EACH ROW EXECUTE FUNCTION sif.trg_cxc_tope();

-- HU-04, CP-14: un cobro no supera lo que falta cobrar. El bloqueo pone en fila dos cobros simultáneos.
-- Las reversiones de un cobro no pasan por aquí: devuelven dinero en lugar de cobrarlo.
CREATE FUNCTION sif.trg_transaccion_cobro() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  c cuenta_por_cobrar%ROWTYPE;
  s vw_saldo_por_cobrar%ROWTYPE;
BEGIN
  SELECT * INTO c FROM cuenta_por_cobrar WHERE perfil_id = NEW.perfil_id AND id = NEW.cuenta_por_cobrar_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN NEW;  -- la rechaza la FK compuesta
  END IF;
  SELECT * INTO s FROM vw_saldo_por_cobrar WHERE perfil_id = c.perfil_id AND cuenta_por_cobrar_id = c.id;
  IF NOT FOUND OR c.estado = 'Condonada' OR s.saldo_por_cobrar = 0 THEN
    RAISE EXCEPTION 'No hay nada pendiente de cobro' USING ERRCODE = 'SIFX5', DETAIL = format('cuenta_por_cobrar=%s', c.id);
  END IF;
  IF NEW.moneda <> s.moneda THEN
    RAISE EXCEPTION 'El cobro va en la moneda del gasto' USING ERRCODE = 'SIFX6', DETAIL = s.moneda::text;
  END IF;
  IF NEW.monto_real > s.saldo_por_cobrar THEN
    RAISE EXCEPTION 'El cobro (%) es mayor que lo pendiente (%)', NEW.monto_real, s.saldo_por_cobrar
      USING ERRCODE = 'SIFX4', DETAIL = s.saldo_por_cobrar::text;
  END IF;
  RETURN NEW;
END
$$;

-- El nombre lo deja después de trg_transaccion_validar, que pone la moneda.
CREATE TRIGGER trg_transaccion_x_cobro_alta
  BEFORE INSERT ON transaccion
  FOR EACH ROW WHEN (NEW.cuenta_por_cobrar_id IS NOT NULL AND NEW.transaccion_revertida_id IS NULL AND NEW.estado_transaccion = 'Confirmada')
  EXECUTE FUNCTION sif.trg_transaccion_cobro();
CREATE TRIGGER trg_transaccion_x_cobro_confirmar
  BEFORE UPDATE OF estado_transaccion ON transaccion
  FOR EACH ROW WHEN (NEW.cuenta_por_cobrar_id IS NOT NULL AND NEW.transaccion_revertida_id IS NULL
                     AND NEW.estado_transaccion = 'Confirmada' AND OLD.estado_transaccion <> 'Confirmada')
  EXECUTE FUNCTION sif.trg_transaccion_cobro();

-- El vínculo con lo que se cobra mueve su saldo: en una Confirmada ya no cambia (P-02).
CREATE FUNCTION sif.trg_transaccion_cobro_fijo() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Los datos de una transacción Confirmada no cambian: se revierte y se corrige'
    USING ERRCODE = 'SIFI3', DETAIL = format('transaccion=%s', OLD.id);
END
$$;

CREATE TRIGGER trg_transaccion_x_cobro_fijo
  BEFORE UPDATE OF cuenta_por_cobrar_id ON transaccion
  FOR EACH ROW WHEN (OLD.estado_transaccion = 'Confirmada' AND OLD.cuenta_por_cobrar_id IS DISTINCT FROM NEW.cuenta_por_cobrar_id)
  EXECUTE FUNCTION sif.trg_transaccion_cobro_fijo();

-- HU-06, CP-15: el monto condonado es lo que falta cobrar en ese momento, y lo pone la base.
CREATE FUNCTION sif.trg_cxc_condonar() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  pendiente numeric;
BEGIN
  IF OLD.estado = 'Condonada' THEN
    RAISE EXCEPTION 'Una cuenta por cobrar condonada ya no cambia' USING ERRCODE = 'SIFX7', DETAIL = format('cuenta_por_cobrar=%s', OLD.id);
  END IF;
  SELECT saldo_por_cobrar INTO pendiente FROM vw_saldo_por_cobrar WHERE perfil_id = OLD.perfil_id AND cuenta_por_cobrar_id = OLD.id;
  IF COALESCE(pendiente, 0) = 0 THEN
    RAISE EXCEPTION 'No hay nada pendiente que condonar' USING ERRCODE = 'SIFX5', DETAIL = format('cuenta_por_cobrar=%s', OLD.id);
  END IF;
  NEW.monto_condonado := pendiente;
  RETURN NEW;
END
$$;

CREATE TRIGGER trg_cxc_condonar
  BEFORE UPDATE OF estado ON cuenta_por_cobrar
  FOR EACH ROW WHEN (OLD.estado IS DISTINCT FROM NEW.estado AND 'Condonada' IN (OLD.estado, NEW.estado))
  EXECUTE FUNCTION sif.trg_cxc_condonar();

-- ---------------------------------------------------------------------------
-- De quién es cada movimiento
-- ---------------------------------------------------------------------------
-- Un monto repartido entre los titulares de un producto, con la misma regla que vw_producto_parte:
-- un apartado usa los de su cuenta y el sobrante del redondeo va al Principal (o al primer titular).
CREATE FUNCTION sif.parte_titulares(p_perfil_id uuid, p_producto_id uuid, p_monto numeric)
RETURNS TABLE (miembro_id uuid, parte numeric)
LANGUAGE sql STABLE AS $$
  SELECT x.miembro_id,
         CASE WHEN x.orden = 1 THEN p_monto - (sum(x.parte) OVER () - x.parte) ELSE x.parte END
    FROM (SELECT pt.miembro_id, round(p_monto * pt.porcentaje / 100, 4) AS parte,
                 row_number() OVER (ORDER BY m.rol <> 'Principal', m.id) AS orden
            FROM producto_titular pt
            JOIN miembro m ON m.perfil_id = pt.perfil_id AND m.id = pt.miembro_id
           WHERE pt.perfil_id = p_perfil_id
             AND pt.producto_id = COALESCE((SELECT a.cuenta_padre_id FROM apartado a
                                             WHERE a.perfil_id = p_perfil_id AND a.id = p_producto_id), p_producto_id)) x
$$;

-- vw_TransaccionParteMiembro (C2, C3): cuánto le toca a cada miembro de un Ingreso o Gasto.
--   1. Parte del hogar = monto − cuentas por cobrar.
--   2. Individual: toda al responsable. Compartido: por su reparto propio o por la regla vigente en su fecha.
--   3. S-2: se redondea la parte de quien no pagó y quien pagó recibe el resto (si pagaron varios, el Principal).
--   4. P-13d: lo condonado se suma a quien pagó.
--   5. P-02: una reversión resta. Con reparto propio (A-2, Sprint 4), a cada quien lo suyo; sin él, en proporción.
-- No lleva renglón por reversión: su efecto está en la original. Sin regla vigente, un Compartido no tiene partes.
-- es_cobro_terceros (P-13g): recupera dinero ya gastado; no cuenta como ingreso propio.
CREATE VIEW vw_transaccion_parte_miembro WITH (security_invoker = true) AS
WITH movimiento AS (
  SELECT t.perfil_id, t.id, t.ambito, t.responsable_miembro_id, t.cuenta_por_cobrar_id,
         COALESCE(t.fecha_real, t.fecha_esperada) AS fecha,
         COALESCE(t.producto_origen_id, t.producto_destino_id) AS producto_id,
         COALESCE(t.monto_real, t.monto_esperado)
         - COALESCE((SELECT sum(c.monto) FROM cuenta_por_cobrar c WHERE c.perfil_id = t.perfil_id AND c.transaccion_id = t.id), 0)
         - COALESCE((SELECT sum(r.monto_real - COALESCE((SELECT sum(j.monto) FROM cuenta_por_cobrar_ajuste j
                                                          WHERE j.perfil_id = r.perfil_id AND j.transaccion_reversion_id = r.id), 0))
                       FROM transaccion r
                      WHERE r.perfil_id = t.perfil_id AND r.transaccion_revertida_id = t.id
                        AND NOT EXISTS (SELECT 1 FROM transaccion_reparto x WHERE x.perfil_id = r.perfil_id AND x.transaccion_id = r.id)), 0) AS hogar
    FROM transaccion t
   WHERE t.tipo IN ('Ingreso', 'Gasto') AND t.transaccion_revertida_id IS NULL
),
peso AS (
  SELECT m.*, p.miembro_id, p.peso
    FROM movimiento m
   CROSS JOIN LATERAL (
         SELECT m.responsable_miembro_id AS miembro_id, 1::numeric AS peso WHERE m.ambito = 'Individual'
         UNION ALL
         SELECT x.miembro_id, COALESCE(x.porcentaje, x.monto) FROM transaccion_reparto x
          WHERE m.ambito = 'Compartido' AND x.perfil_id = m.perfil_id AND x.transaccion_id = m.id
         UNION ALL
         SELECT rm.miembro_id, rm.porcentaje FROM regla_reparto_miembro rm
          WHERE m.ambito = 'Compartido' AND rm.perfil_id = m.perfil_id
            AND rm.regla_reparto_id = (SELECT g.id FROM regla_reparto g
                                        WHERE g.perfil_id = m.perfil_id AND g.vigente_desde <= m.fecha
                                        ORDER BY g.vigente_desde DESC LIMIT 1)
            AND NOT EXISTS (SELECT 1 FROM transaccion_reparto x WHERE x.perfil_id = m.perfil_id AND x.transaccion_id = m.id)) p
   WHERE p.peso > 0
),
redondeo AS (
  SELECT p.perfil_id, p.id, p.miembro_id, p.hogar,
         round(p.hogar * p.peso / sum(p.peso) OVER (PARTITION BY p.perfil_id, p.id), 4) AS parte,
         row_number() OVER (PARTITION BY p.perfil_id, p.id
                            ORDER BY EXISTS (SELECT 1 FROM sif.parte_titulares(p.perfil_id, p.producto_id, 0) q WHERE q.miembro_id = p.miembro_id) DESC,
                                     mi.rol <> 'Principal', p.miembro_id) AS orden
    FROM peso p
    JOIN miembro mi ON mi.perfil_id = p.perfil_id AND mi.id = p.miembro_id
),
sumando AS (
  SELECT r.perfil_id, r.id, r.miembro_id,
         CASE WHEN r.orden = 1 THEN r.hogar - (sum(r.parte) OVER (PARTITION BY r.perfil_id, r.id) - r.parte) ELSE r.parte END AS parte
    FROM redondeo r
  UNION ALL
  SELECT r.perfil_id, r.transaccion_revertida_id, x.miembro_id, -COALESCE(x.monto, round(r.monto_real * x.porcentaje / 100, 4))
    FROM transaccion r
    JOIN transaccion_reparto x ON x.perfil_id = r.perfil_id AND x.transaccion_id = r.id
   WHERE r.transaccion_revertida_id IS NOT NULL
  UNION ALL
  SELECT c.perfil_id, c.transaccion_id, q.miembro_id, q.parte
    FROM cuenta_por_cobrar c
    JOIN transaccion g ON g.perfil_id = c.perfil_id AND g.id = c.transaccion_id
   CROSS JOIN LATERAL sif.parte_titulares(c.perfil_id, g.producto_origen_id, c.monto_condonado) q
   WHERE c.estado = 'Condonada'
)
SELECT s.perfil_id,
       s.id AS transaccion_id,
       s.miembro_id,
       sum(s.parte)::numeric(19,4) AS parte,
       t.cuenta_por_cobrar_id IS NOT NULL AS es_cobro_terceros
  FROM sumando s
  JOIN transaccion t ON t.perfil_id = s.perfil_id AND t.id = s.id
 GROUP BY s.perfil_id, s.id, s.miembro_id, t.cuenta_por_cobrar_id;

-- Para el listado (HU-08) y los saldos por cobrar (EP-12 HU-05).
CREATE INDEX ix_transaccion_tarjeta ON transaccion (perfil_id, tarjeta_id) WHERE tarjeta_id IS NOT NULL;
CREATE INDEX ix_transaccion_cuenta_por_cobrar ON transaccion (perfil_id, cuenta_por_cobrar_id) WHERE cuenta_por_cobrar_id IS NOT NULL;
CREATE INDEX ix_cuenta_por_cobrar_transaccion ON cuenta_por_cobrar (perfil_id, transaccion_id);

GRANT SELECT ON vw_transaccion_parte_miembro TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION sif.tipo_cambio_resultante(moneda, numeric, numeric) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION sif.parte_titulares(uuid, uuid, numeric) TO authenticated, service_role;
