-- 0015 · Revertir y corregir un movimiento confirmado (EP-10 HU-10 y HU-12)
-- Fuente: Domain_v0.22.md (Reversión, Reparto de la devolución, Corrección), ModeloRelacional_v0.14.md (Reglas de reversión)
-- y la auditoría de cierre de H-01 y H-02. El tope, la reversión total y el vínculo "corrige a" ya estaban en 0006.
-- No agrega tablas ni columnas, y no modifica datos existentes.
--
-- SQLSTATE nuevos (DETAIL: transaccion_original):
--   SIFR4  una reversión mueve los mismos productos que la original, en sentido contrario
--   SIFR5  lo que baja cada parte suma lo revertido, y ninguna parte queda negativa

-- ---------------------------------------------------------------------------
-- Una reversión hereda la categoría de la original
-- ---------------------------------------------------------------------------
-- Igual que en 0014, más esa excepción.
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
    IF ((NEW.tipo = 'Ingreso' AND NOT cat.aplica_ingreso)
        OR (NEW.tipo = 'Gasto' AND NOT cat.aplica_gasto)
        OR (NEW.tipo = 'Transferencia' AND NOT cat.aplica_transferencia))
       -- Una reversión puede llevar la categoría de la original: un sueldo cancelado es un Gasto de Nómina.
       AND NOT EXISTS (SELECT 1 FROM transaccion o WHERE o.perfil_id = NEW.perfil_id AND o.id = NEW.transaccion_revertida_id
                                                     AND o.categoria_id = NEW.categoria_id) THEN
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
-- Sentido de una reversión
-- ---------------------------------------------------------------------------
-- Igual que en 0006, más SIFR4.
CREATE OR REPLACE FUNCTION sif.trg_transaccion_reversion() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  o transaccion%ROWTYPE;
  revertido_real numeric(19,4);
  revertido_destino numeric(19,4);
  nueva_moneda moneda;
BEGIN
  IF NEW.transaccion_revertida_id IS NULL THEN
    RETURN NEW;
  END IF;
  -- trg_transaccion_validar (que corre después) fija la moneda; aquí se lee del producto.
  SELECT COALESCE(
           (SELECT moneda FROM producto WHERE perfil_id = NEW.perfil_id AND id = NEW.producto_origen_id),
           (SELECT moneda FROM producto WHERE perfil_id = NEW.perfil_id AND id = NEW.producto_destino_id),
           NEW.moneda)
    INTO nueva_moneda;

  SELECT * INTO o FROM transaccion
   WHERE perfil_id = NEW.perfil_id AND id = NEW.transaccion_revertida_id
   FOR UPDATE;

  IF o.estado_transaccion <> 'Confirmada' THEN
    RAISE EXCEPTION 'Solo se revierte una transacción Confirmada'
      USING ERRCODE = 'SIFR1', DETAIL = format('transaccion_original=%s', o.id);
  END IF;
  IF o.transaccion_revertida_id IS NOT NULL THEN
    RAISE EXCEPTION 'Una reversión no se revierte'
      USING ERRCODE = 'SIFR2', DETAIL = format('transaccion_original=%s', o.id);
  END IF;

  -- Devuelve lo mismo por el camino contrario: los productos de la original, invertidos. Así una transferencia solo se
  -- revierte con otra transferencia (un Ajuste dejaría un lado sin devolver y la daría por revertida).
  -- Si la original no es del perfil, la rechaza la FK compuesta.
  IF o.id IS NOT NULL
     AND ((NEW.producto_origen_id, NEW.producto_destino_id) IS DISTINCT FROM (o.producto_destino_id, o.producto_origen_id)
          OR (o.tipo = 'Ajuste' AND NEW.tipo <> 'Ajuste')
          OR NEW.solo_referencia <> o.solo_referencia) THEN
    RAISE EXCEPTION 'La reversión debe mover el dinero de la original en sentido contrario'
      USING ERRCODE = 'SIFR4', DETAIL = format('transaccion_original=%s', o.id);
  END IF;

  SELECT COALESCE(sum(sif.importe_revertido(r.moneda, r.monto_real, r.monto_destino, o.moneda, 'real')), 0),
         COALESCE(sum(sif.importe_revertido(r.moneda, r.monto_real, r.monto_destino, o.moneda, 'destino')), 0)
    INTO revertido_real, revertido_destino
    FROM transaccion r
   WHERE r.perfil_id = o.perfil_id
     AND r.transaccion_revertida_id = o.id
     AND r.estado_transaccion = 'Confirmada'
     AND r.id <> NEW.id;
  revertido_real := revertido_real + sif.importe_revertido(nueva_moneda, NEW.monto_real, NEW.monto_destino, o.moneda, 'real');
  revertido_destino := revertido_destino + sif.importe_revertido(nueva_moneda, NEW.monto_real, NEW.monto_destino, o.moneda, 'destino');

  IF revertido_real > o.monto_real THEN
    RAISE EXCEPTION 'La reversión excede lo que queda por revertir (quedan %)',
      o.monto_real - (revertido_real - sif.importe_revertido(nueva_moneda, NEW.monto_real, NEW.monto_destino, o.moneda, 'real'))
      USING ERRCODE = 'SIFR3', DETAIL = format('transaccion_original=%s', o.id);
  END IF;
  IF o.monto_destino IS NOT NULL AND revertido_destino > o.monto_destino THEN
    RAISE EXCEPTION 'La reversión excede el monto destino que queda por revertir (quedan %)',
      o.monto_destino - (revertido_destino - sif.importe_revertido(nueva_moneda, NEW.monto_real, NEW.monto_destino, o.moneda, 'destino'))
      USING ERRCODE = 'SIFR3', DETAIL = format('transaccion_original=%s', o.id);
  END IF;
  RETURN NEW;
END
$$;

-- ---------------------------------------------------------------------------
-- Reparto de una devolución (A-2, CP-17 a CP-21)
-- ---------------------------------------------------------------------------
-- Las partes de quien debe (cuenta_por_cobrar_ajuste) y de cada miembro (transaccion_reparto) las escribe
-- src/modules/transacciones/correcciones.ts. Se revisan al final de la transacción, ya con todas las filas.
CREATE FUNCTION sif.trg_reversion_reparto() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  r transaccion%ROWTYPE;
  ajustes numeric;
  partes numeric;
BEGIN
  SELECT * INTO r FROM transaccion
   WHERE perfil_id = NEW.perfil_id
     AND id = (CASE TG_TABLE_NAME WHEN 'transaccion_reparto' THEN to_jsonb(NEW) ->> 'transaccion_id'
                                  ELSE to_jsonb(NEW) ->> 'transaccion_reversion_id' END)::uuid;
  IF r.transaccion_revertida_id IS NULL THEN
    RETURN NULL;
  END IF;
  SELECT COALESCE(sum(monto), 0) INTO ajustes FROM cuenta_por_cobrar_ajuste WHERE perfil_id = r.perfil_id AND transaccion_reversion_id = r.id;
  -- Nulo si no lleva reparto propio: entonces el resto baja en proporción (vw_transaccion_parte_miembro).
  SELECT sum(COALESCE(monto, round(r.monto_real * porcentaje / 100, 4))) INTO partes
    FROM transaccion_reparto WHERE perfil_id = r.perfil_id AND transaccion_id = r.id;
  IF ajustes > r.monto_real OR ajustes + partes <> r.monto_real
     OR EXISTS (SELECT 1 FROM vw_transaccion_parte_miembro v
                 WHERE v.perfil_id = r.perfil_id AND v.transaccion_id = r.transaccion_revertida_id AND v.parte < 0) THEN
    RAISE EXCEPTION 'El reparto de la devolución no suma lo devuelto o deja una parte negativa'
      USING ERRCODE = 'SIFR5', DETAIL = format('transaccion_original=%s', r.transaccion_revertida_id);
  END IF;
  RETURN NULL;
END
$$;

CREATE CONSTRAINT TRIGGER trg_reversion_reparto AFTER INSERT ON transaccion_reparto
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION sif.trg_reversion_reparto();
CREATE CONSTRAINT TRIGGER trg_reversion_reparto AFTER INSERT ON cuenta_por_cobrar_ajuste
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION sif.trg_reversion_reparto();

-- ---------------------------------------------------------------------------
-- Cobros de algo que se dio por perdido en parte
-- ---------------------------------------------------------------------------
-- Condonar perdona lo que faltaba en ese momento; lo ya cobrado sigue siendo un cobro. Antes una Condonada valía 0 pasara
-- lo que pasara, y un cobro capturado en la cuenta equivocada ya no se podía corregir. Ahora, si ese cobro se revierte, su
-- monto vuelve a estar pendiente, y si se devuelve el gasto, aparece lo que hay que regresarle a quien pagó.
-- Una Condonada sin cambios sigue en 0.
CREATE OR REPLACE VIEW vw_saldo_por_cobrar WITH (security_invoker = true) AS
SELECT x.perfil_id,
       x.cuenta_por_cobrar_id,
       x.contraparte_id,
       x.moneda,
       GREATEST(x.saldo, 0)::numeric(19,4)  AS saldo_por_cobrar,
       GREATEST(-x.saldo, 0)::numeric(19,4) AS a_devolver
  FROM (SELECT c.perfil_id, c.id AS cuenta_por_cobrar_id, c.contraparte_id, g.moneda,
               c.monto
                 - COALESCE(c.monto_condonado, 0)
                 - COALESCE((SELECT sum(j.monto) FROM cuenta_por_cobrar_ajuste j
                              WHERE j.perfil_id = c.perfil_id AND j.cuenta_por_cobrar_id = c.id), 0)
                 - COALESCE((SELECT sum(CASE WHEN t.transaccion_revertida_id IS NULL THEN t.monto_real ELSE -t.monto_real END)
                               FROM transaccion t
                              WHERE t.perfil_id = c.perfil_id AND t.estado_transaccion = 'Confirmada'
                                AND (t.cuenta_por_cobrar_id = c.id
                                     OR t.transaccion_revertida_id IN (SELECT o.id FROM transaccion o
                                                                        WHERE o.perfil_id = c.perfil_id AND o.cuenta_por_cobrar_id = c.id
                                                                          AND o.transaccion_revertida_id IS NULL))), 0) AS saldo
          FROM cuenta_por_cobrar c
          JOIN transaccion g ON g.perfil_id = c.perfil_id AND g.id = c.transaccion_id AND g.estado_transaccion = 'Confirmada') x;

-- Igual que en 0014, sin excluir lo condonado: el saldo ya lo descuenta.
CREATE OR REPLACE FUNCTION sif.trg_transaccion_cobro() RETURNS trigger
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
  IF NOT FOUND OR s.saldo_por_cobrar = 0 THEN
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
