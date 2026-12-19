-- 0003 · Producto (supertipo), subtipos, titulares, tarjetas y estados de cuenta
-- Fuente: ModeloRelacional_v0.14.md, sección "Producto (supertipo) y subtipos".
-- Class Table Inheritance: cada subtipo reutiliza el Id de su fila en producto y guarda perfil_id y su
-- tipo_producto fijo, con FK compuesta (perfil_id, id, tipo_producto) → producto (X-02).

CREATE TABLE producto (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  perfil_id     uuid NOT NULL REFERENCES perfil_financiero (id),
  tipo_producto tipo_producto NOT NULL,
  moneda        moneda NOT NULL,
  titularidad   titularidad NOT NULL,
  estado        estado_producto NOT NULL DEFAULT 'Activo',
  UNIQUE (perfil_id, id),
  UNIQUE (perfil_id, id, tipo_producto),
  -- Una deuda es Activa o Liquidada y no se desactiva (P-04, P-09); los demás no se "liquidan".
  CONSTRAINT producto_estado_deuda_ck CHECK (
    (tipo_producto = 'Deuda' AND estado IN ('Activo', 'Liquidada'))
    OR (tipo_producto <> 'Deuda' AND estado IN ('Activo', 'Inactivo')))
);

CREATE TABLE producto_titular (
  producto_id uuid NOT NULL,
  miembro_id  uuid NOT NULL,
  perfil_id   uuid NOT NULL REFERENCES perfil_financiero (id),
  porcentaje  numeric(5,2) NOT NULL CHECK (porcentaje > 0 AND porcentaje <= 100),
  PRIMARY KEY (producto_id, miembro_id),
  FOREIGN KEY (perfil_id, producto_id) REFERENCES producto (perfil_id, id) ON DELETE CASCADE,
  FOREIGN KEY (perfil_id, miembro_id)  REFERENCES miembro (perfil_id, id)
);

CREATE TABLE cuenta (
  id                             uuid PRIMARY KEY,
  perfil_id                      uuid NOT NULL REFERENCES perfil_financiero (id),
  tipo_producto                  tipo_producto NOT NULL DEFAULT 'Cuenta' CHECK (tipo_producto = 'Cuenta'),
  nombre                         text NOT NULL,
  tipo_cuenta                    tipo_cuenta NOT NULL,
  institucion_financiera_id      uuid REFERENCES institucion_financiera (id),
  saldo_actual                   numeric(19,4) NOT NULL DEFAULT 0,   -- puede ser negativo (P-10); solo lo cambia confirmarTransaccion (D2)
  genera_rendimiento             boolean NOT NULL DEFAULT false,
  tasa                           numeric(9,6),
  modelo_generacion_rendimiento  modelo_rendimiento NOT NULL DEFAULT 'NoAplica',
  periodicidad_pago_rendimiento  periodicidad_rendimiento,
  base_calculo_rendimiento       base_calculo_rendimiento,
  UNIQUE (perfil_id, id),
  FOREIGN KEY (perfil_id, id, tipo_producto) REFERENCES producto (perfil_id, id, tipo_producto),
  CONSTRAINT cuenta_efectivo_institucion_ck CHECK ((tipo_cuenta = 'Efectivo') = (institucion_financiera_id IS NULL))
);

CREATE TABLE apartado (
  id               uuid PRIMARY KEY,
  perfil_id        uuid NOT NULL REFERENCES perfil_financiero (id),
  tipo_producto    tipo_producto NOT NULL DEFAULT 'Apartado' CHECK (tipo_producto = 'Apartado'),
  cuenta_padre_id  uuid NOT NULL,
  nombre           text NOT NULL,
  saldo_actual     numeric(19,4) NOT NULL DEFAULT 0 CHECK (saldo_actual >= 0),   -- P-10
  UNIQUE (perfil_id, id),
  FOREIGN KEY (perfil_id, id, tipo_producto) REFERENCES producto (perfil_id, id, tipo_producto),
  FOREIGN KEY (perfil_id, cuenta_padre_id)   REFERENCES cuenta (perfil_id, id)
);

CREATE TABLE inversion (
  id                         uuid PRIMARY KEY,
  perfil_id                  uuid NOT NULL REFERENCES perfil_financiero (id),
  tipo_producto              tipo_producto NOT NULL DEFAULT 'Inversion' CHECK (tipo_producto = 'Inversion'),
  nombre                     text NOT NULL,
  institucion_financiera_id  uuid REFERENCES institucion_financiera (id),
  tipo                       tipo_inversion NOT NULL,
  capital_invertido          numeric(19,4) NOT NULL DEFAULT 0,
  valor_actual               numeric(19,4) NOT NULL DEFAULT 0,
  fecha_valuacion            date,
  liquidez                   text,   -- valores no definidos en Domain_v0.22
  nivel_riesgo               text,   -- valores no definidos en Domain_v0.22
  UNIQUE (perfil_id, id),
  FOREIGN KEY (perfil_id, id, tipo_producto) REFERENCES producto (perfil_id, id, tipo_producto)
);

CREATE TABLE deuda (
  id                 uuid PRIMARY KEY,
  perfil_id          uuid NOT NULL REFERENCES perfil_financiero (id),
  tipo_producto      tipo_producto NOT NULL DEFAULT 'Deuda' CHECK (tipo_producto = 'Deuda'),
  contraparte_id     uuid NOT NULL,
  nombre             text NOT NULL,
  tipo               tipo_deuda NOT NULL,
  monto_original     numeric(19,4) NOT NULL CHECK (monto_original >= 0),
  saldo_pendiente    numeric(19,4) NOT NULL DEFAULT 0,
  cantidad_pagos     integer CHECK (cantidad_pagos IS NULL OR cantidad_pagos > 0),
  fecha_origen       date,
  fecha_vencimiento  date,
  pago_esperado      numeric(19,4),
  periodicidad       periodicidad,
  genera_intereses   boolean NOT NULL DEFAULT false,
  tasa               numeric(9,6),   -- tasa anual nominal (S-1)
  dia_corte          smallint CHECK (dia_corte BETWEEN 1 AND 31),
  dia_limite_pago    smallint CHECK (dia_limite_pago BETWEEN 1 AND 31),
  limite_credito     numeric(19,4),
  UNIQUE (perfil_id, id),
  FOREIGN KEY (perfil_id, id, tipo_producto) REFERENCES producto (perfil_id, id, tipo_producto),
  FOREIGN KEY (perfil_id, contraparte_id)    REFERENCES contraparte (perfil_id, id),
  -- Día de corte, día límite y límite de crédito solo en tarjetas de crédito (P-13b).
  CONSTRAINT deuda_datos_tarjeta_ck CHECK (
    tipo = 'TarjetaCredito' OR (dia_corte IS NULL AND dia_limite_pago IS NULL AND limite_credito IS NULL))
);

CREATE TABLE tarjeta (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  perfil_id           uuid NOT NULL REFERENCES perfil_financiero (id),
  producto_id         uuid NOT NULL,
  titular_miembro_id  uuid NOT NULL,
  tipo_tarjeta        tipo_tarjeta NOT NULL,
  modalidad           modalidad_tarjeta NOT NULL,
  terminacion         char(4) NOT NULL CHECK (terminacion ~ '^[0-9]{4}$'),   -- nunca el número completo
  alias               text,
  estado              estado_registro NOT NULL DEFAULT 'Activo',
  UNIQUE (perfil_id, id),
  FOREIGN KEY (perfil_id, producto_id)        REFERENCES producto (perfil_id, id),
  FOREIGN KEY (perfil_id, titular_miembro_id) REFERENCES miembro (perfil_id, id)
);

CREATE TABLE estado_cuenta_tarjeta (
  id                        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  perfil_id                 uuid NOT NULL REFERENCES perfil_financiero (id),
  deuda_id                  uuid NOT NULL,
  fecha_inicio_periodo      date NOT NULL,
  fecha_corte               date NOT NULL,
  fecha_limite_pago         date NOT NULL,
  saldo_al_corte            numeric(19,4) NOT NULL,
  intereses_periodo         numeric(19,4) NOT NULL DEFAULT 0 CHECK (intereses_periodo >= 0),
  limite_credito_al_corte   numeric(19,4),
  pago_minimo_sugerido      numeric(19,4) NOT NULL CHECK (pago_minimo_sugerido >= 0),
  pago_minimo               numeric(19,4) NOT NULL CHECK (pago_minimo >= 0),
  pago_no_generar_intereses numeric(19,4) CHECK (pago_no_generar_intereses >= 0),
  saldo_banco_al_corte      numeric(19,4),
  estado                    estado_estado_cuenta NOT NULL DEFAULT 'Estimado',
  fecha_confirmacion        timestamptz,
  UNIQUE (perfil_id, id),
  UNIQUE (deuda_id, fecha_corte),
  FOREIGN KEY (perfil_id, deuda_id) REFERENCES deuda (perfil_id, id),
  CONSTRAINT ect_confirmacion_ck CHECK ((estado = 'Confirmado') = (fecha_confirmacion IS NOT NULL)),
  CONSTRAINT ect_periodo_ck      CHECK (fecha_inicio_periodo <= fecha_corte),
  CONSTRAINT ect_limite_ck       CHECK (fecha_limite_pago > fecha_corte),
  CONSTRAINT ect_minimo_ck       CHECK (estado = 'Confirmado' OR pago_minimo = pago_minimo_sugerido),
  -- Los periodos de una deuda no se traslapan.
  CONSTRAINT ect_sin_traslape EXCLUDE USING gist (
    deuda_id WITH =, daterange(fecha_inicio_periodo, fecha_corte, '[]') WITH &&)
);

CREATE TABLE aviso_estado_cuenta (
  id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  perfil_id                uuid NOT NULL REFERENCES perfil_financiero (id),
  estado_cuenta_tarjeta_id uuid NOT NULL,
  tipo_aviso               tipo_aviso NOT NULL,
  falta_minimo             numeric(19,4) NOT NULL,
  fecha_envio              timestamptz NOT NULL DEFAULT now(),
  UNIQUE (perfil_id, id),
  UNIQUE (estado_cuenta_tarjeta_id, tipo_aviso),   -- cada aviso una sola vez (ON CONFLICT DO NOTHING)
  FOREIGN KEY (perfil_id, estado_cuenta_tarjeta_id) REFERENCES estado_cuenta_tarjeta (perfil_id, id)
);

-- ---------------------------------------------------------------------------
-- Triggers de integridad de productos
-- ---------------------------------------------------------------------------

-- Titulares (D1): Σ porcentaje = 100; Individual = una fila; Mancomunada = dos o más;
-- los apartados no tienen filas propias. Se valida al final de la transacción de base de datos,
-- para poder dar de alta el producto y sus titulares en la misma operación.
CREATE FUNCTION sif.validar_titulares(p_producto_id uuid) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  p producto%ROWTYPE;
  n integer;
  suma numeric;
BEGIN
  SELECT * INTO p FROM producto WHERE id = p_producto_id;
  IF NOT FOUND THEN
    RETURN;  -- el producto se borró en la misma transacción
  END IF;
  SELECT count(*), COALESCE(sum(porcentaje), 0) INTO n, suma FROM producto_titular WHERE producto_id = p_producto_id;
  IF p.tipo_producto = 'Apartado' THEN
    IF n > 0 THEN
      RAISE EXCEPTION 'Un apartado no tiene titulares propios: hereda los de su cuenta padre'
        USING ERRCODE = 'SIFP1', DETAIL = format('producto=%s', p_producto_id);
    END IF;
    RETURN;
  END IF;
  IF p.titularidad = 'Individual' AND n <> 1 THEN
    RAISE EXCEPTION 'Un producto Individual tiene exactamente un titular (tiene %)', n
      USING ERRCODE = 'SIFP2', DETAIL = format('producto=%s', p_producto_id);
  END IF;
  IF p.titularidad = 'Mancomunada' AND n < 2 THEN
    RAISE EXCEPTION 'Un producto Mancomunado tiene dos o más titulares (tiene %)', n
      USING ERRCODE = 'SIFP2', DETAIL = format('producto=%s', p_producto_id);
  END IF;
  IF suma <> 100 THEN
    RAISE EXCEPTION 'Los porcentajes de los titulares suman % y deben sumar 100', suma
      USING ERRCODE = 'SIFP3', DETAIL = format('producto=%s', p_producto_id);
  END IF;
END
$$;

CREATE FUNCTION sif.trg_producto_titulares() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'producto' THEN
    PERFORM sif.validar_titulares(NEW.id);
  ELSIF TG_OP = 'DELETE' THEN
    PERFORM sif.validar_titulares(OLD.producto_id);
  ELSE
    PERFORM sif.validar_titulares(NEW.producto_id);
    IF TG_OP = 'UPDATE' AND OLD.producto_id <> NEW.producto_id THEN
      PERFORM sif.validar_titulares(OLD.producto_id);
    END IF;
  END IF;
  RETURN NULL;
END
$$;

CREATE CONSTRAINT TRIGGER trg_producto_titulares
  AFTER INSERT OR UPDATE OF titularidad, tipo_producto ON producto
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION sif.trg_producto_titulares();

CREATE CONSTRAINT TRIGGER trg_producto_titular_suma
  AFTER INSERT OR UPDATE OR DELETE ON producto_titular
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION sif.trg_producto_titulares();

-- La moneda del apartado es la de su cuenta padre.
CREATE FUNCTION sif.trg_apartado_moneda() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'apartado' THEN
    IF (SELECT moneda FROM producto WHERE id = NEW.id)
       IS DISTINCT FROM (SELECT moneda FROM producto WHERE id = NEW.cuenta_padre_id) THEN
      RAISE EXCEPTION 'La moneda del apartado debe ser la de su cuenta padre'
        USING ERRCODE = 'SIFP4', DETAIL = format('cuenta_padre=%s', NEW.cuenta_padre_id);
    END IF;
  ELSE  -- cambio de moneda en producto
    IF NEW.moneda IS DISTINCT FROM OLD.moneda AND (
         EXISTS (SELECT 1 FROM apartado a JOIN producto pa ON pa.id = a.cuenta_padre_id
                  WHERE a.id = NEW.id AND pa.moneda <> NEW.moneda)
      OR EXISTS (SELECT 1 FROM apartado a JOIN producto pa ON pa.id = a.id
                  WHERE a.cuenta_padre_id = NEW.id AND pa.moneda <> NEW.moneda)) THEN
      RAISE EXCEPTION 'La moneda del apartado debe ser la de su cuenta padre' USING ERRCODE = 'SIFP4';
    END IF;
  END IF;
  RETURN NULL;
END
$$;

CREATE CONSTRAINT TRIGGER trg_apartado_moneda
  AFTER INSERT OR UPDATE ON apartado
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION sif.trg_apartado_moneda();

CREATE CONSTRAINT TRIGGER trg_producto_moneda_apartado
  AFTER UPDATE OF moneda ON producto
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION sif.trg_apartado_moneda();

-- Tarjeta: débito sobre una Cuenta; crédito o adicional sobre una Deuda TarjetaCredito (sin importar la modalidad).
CREATE FUNCTION sif.trg_tarjeta_producto() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  tp tipo_producto;
  td tipo_deuda;
BEGIN
  SELECT tipo_producto INTO tp FROM producto WHERE perfil_id = NEW.perfil_id AND id = NEW.producto_id;
  SELECT tipo INTO td FROM deuda WHERE perfil_id = NEW.perfil_id AND id = NEW.producto_id;
  IF NEW.tipo_tarjeta = 'Debito' AND tp IS DISTINCT FROM 'Cuenta' THEN
    RAISE EXCEPTION 'Una tarjeta de débito va sobre una Cuenta' USING ERRCODE = 'SIFP5';
  END IF;
  IF NEW.tipo_tarjeta IN ('Credito', 'Adicional') AND td IS DISTINCT FROM 'TarjetaCredito' THEN
    RAISE EXCEPTION 'Una tarjeta de crédito o adicional va sobre una Deuda de tipo TarjetaCredito' USING ERRCODE = 'SIFP5';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER trg_tarjeta_producto
  BEFORE INSERT OR UPDATE OF producto_id, tipo_tarjeta ON tarjeta
  FOR EACH ROW EXECUTE FUNCTION sif.trg_tarjeta_producto();

-- Estado de cuenta: solo de deudas TarjetaCredito.
CREATE FUNCTION sif.trg_estado_cuenta_deuda() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF (SELECT tipo FROM deuda WHERE perfil_id = NEW.perfil_id AND id = NEW.deuda_id) IS DISTINCT FROM 'TarjetaCredito' THEN
    RAISE EXCEPTION 'El estado de cuenta solo aplica a deudas de tipo TarjetaCredito' USING ERRCODE = 'SIFP6';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER trg_estado_cuenta_deuda
  BEFORE INSERT OR UPDATE OF deuda_id ON estado_cuenta_tarjeta
  FOR EACH ROW EXECUTE FUNCTION sif.trg_estado_cuenta_deuda();
