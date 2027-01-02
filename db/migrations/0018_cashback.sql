-- 0018 · Cashback en una tarjeta de crédito (pedido por Luna, 1-ene-2027; cambia P0-01, P0-04 y RT-02)
-- Un Ingreso de la categoría Cashback puede llegar a una cuenta o a una deuda, donde baja lo que se debe. Como todo Ingreso,
-- no cuenta como pago del estado de cuenta (EP-4 HU-11). Un rendimiento sigue sin poder llegar a una deuda.
-- No agrega tablas, columnas ni SQLSTATE, y no cambia ningún movimiento ni saldo.

-- ---------------------------------------------------------------------------
-- Categoría base "Cashback"
-- ---------------------------------------------------------------------------
-- Igual que en 0017, más Cashback.
CREATE OR REPLACE FUNCTION sif.copiar_categorias_base(p_perfil_id uuid) RETURNS void
LANGUAGE sql AS $$
  INSERT INTO categoria (perfil_id, nombre, aplica_ingreso, aplica_gasto, aplica_transferencia, es_base, clave_base)
  SELECT p_perfil_id, b.nombre, b.ing, b.gas, b.tra, true, sif.normalizar_nombre(b.nombre)
  FROM (VALUES
    ('Alimentación',               false, true,  false),
    ('Transporte',                 false, true,  false),
    ('Vivienda',                   false, true,  false),
    ('Servicios',                  false, true,  false),
    ('Salud',                      false, true,  false),
    ('Mascotas',                   false, true,  false),
    ('Educación',                  false, true,  false),
    ('Entretenimiento',            false, true,  false),
    ('Ahorro',                     false, true,  true),
    ('Inversión',                  false, true,  true),
    ('Deuda',                      false, true,  true),
    ('Impuestos',                  false, true,  false),
    ('Comisiones',                 false, true,  false),
    ('Rendimientos',               true,  false, false),
    ('Nómina',                     true,  false, false),
    ('Cashback',                   true,  false, false),
    ('Reembolsos',                 true,  false, false),
    ('Contracargos',               true,  false, false),
    ('Liquidación entre miembros', false, false, true),
    ('Otro',                       true,  true,  true)
  ) AS b(nombre, ing, gas, tra);
  INSERT INTO categoria (perfil_id, nombre, categoria_padre_id, aplica_gasto, es_base, clave_base)
  SELECT p_perfil_id, 'Intereses', c.id, true, true, 'intereses'
    FROM categoria c WHERE c.perfil_id = p_perfil_id AND c.clave_base = 'comisiones'
$$;

-- Perfiles que ya existen: se toma la suya si ya la habían creado; si no, se agrega.
ALTER TABLE categoria DISABLE TRIGGER trg_categoria_clave_fija;
UPDATE categoria SET es_base = true, clave_base = 'cashback', aplica_ingreso = true
 WHERE categoria_padre_id IS NULL AND nombre_normalizado = 'cashback' AND estado = 'Activo' AND NOT es_base;
ALTER TABLE categoria ENABLE TRIGGER trg_categoria_clave_fija;
INSERT INTO categoria (perfil_id, nombre, aplica_ingreso, es_base, clave_base)
-- El otro nombre es por si alguien le puso Cashback a una categoría base (EP-1 HU-10): no pueden repetirse.
SELECT p.id,
       CASE WHEN EXISTS (SELECT 1 FROM categoria c WHERE c.perfil_id = p.id AND c.categoria_padre_id IS NULL
                                                     AND c.estado = 'Activo' AND c.nombre_normalizado = 'cashback')
            THEN 'Cashback de tarjetas' ELSE 'Cashback' END,
       true, true, 'cashback'
  FROM perfil_financiero p
 WHERE NOT EXISTS (SELECT 1 FROM categoria c WHERE c.perfil_id = p.id AND c.clave_base = 'cashback');

-- ---------------------------------------------------------------------------
-- Una deuda también recibe Cashback (P0-04)
-- ---------------------------------------------------------------------------
-- Igual que en 0015, más Cashback.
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
  -- Deuda como destino de un Ingreso solo con Cashback, Reembolsos o Contracargos.
  -- Se identifica la categoría base por su clave, que no cambia al renombrarla (0011).
  IF NEW.tipo = 'Gasto' AND origen.tipo_producto = 'Inversion'
     AND 'comisiones' NOT IN (COALESCE(cat_clave, ''), COALESCE(padre_clave, '')) THEN
    RAISE EXCEPTION 'Un gasto desde una inversión solo puede ser de la categoría Comisiones' USING ERRCODE = 'SIFT4';
  END IF;
  IF NEW.tipo = 'Ingreso' AND destino.tipo_producto = 'Deuda'
     AND NOT (COALESCE(cat_clave, '') IN ('cashback', 'reembolsos', 'contracargos') OR COALESCE(padre_clave, '') IN ('cashback', 'reembolsos', 'contracargos')) THEN
    RAISE EXCEPTION 'Un ingreso hacia una deuda solo puede ser de la categoría Cashback, Reembolsos o Contracargos' USING ERRCODE = 'SIFT4';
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
