-- 0004 · Servicios, dependientes, nómina, metas y presupuesto
-- Fuente: ModeloRelacional_v0.14.md, secciones "Servicios y Dependientes", "Nómina" y "Planeación".

CREATE TABLE servicio (
  id                          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  perfil_id                   uuid NOT NULL REFERENCES perfil_financiero (id),
  proveedor_id                uuid NOT NULL,
  nombre                      text NOT NULL,
  tipo                        tipo_servicio NOT NULL,
  fecha_contratacion          date,
  fecha_pago                  date NOT NULL,       -- fecha original del primer pago (S-3)
  periodicidad                periodicidad NOT NULL,
  metodo_pago                 text,                -- valores no definidos en Domain_v0.22
  importe_actual              numeric(19,4) NOT NULL CHECK (importe_actual > 0),
  ambito_predeterminado       ambito NOT NULL DEFAULT 'Compartido',
  miembro_predeterminado_id   uuid,
  necesidad                   necesidad NOT NULL,
  tipo_contrato               tipo_contrato NOT NULL DEFAULT 'Indeterminado',
  fecha_fin_contrato          date,
  plazo_minimo                text,
  renovacion_automatica       boolean NOT NULL DEFAULT false,
  penalizable                 boolean NOT NULL DEFAULT false,
  condiciones_cancelacion     text,
  metodo_calculo_penalizacion text,
  estado                      estado_registro NOT NULL DEFAULT 'Activo',
  UNIQUE (perfil_id, id),
  FOREIGN KEY (perfil_id, proveedor_id)              REFERENCES contraparte (perfil_id, id),
  FOREIGN KEY (perfil_id, miembro_predeterminado_id) REFERENCES miembro (perfil_id, id),
  -- P-16: miembro predeterminado obligatorio si el ámbito es Individual (y vacío si es Compartido).
  CONSTRAINT servicio_miembro_ck CHECK ((ambito_predeterminado = 'Individual') = (miembro_predeterminado_id IS NOT NULL))
);

CREATE TABLE dependiente (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  perfil_id uuid NOT NULL REFERENCES perfil_financiero (id),
  nombre    text NOT NULL,
  tipo      tipo_dependiente NOT NULL,
  estado    estado_registro NOT NULL DEFAULT 'Activo',
  notas     text,
  UNIQUE (perfil_id, id)
);

CREATE TABLE gasto_estimado_dependiente (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  perfil_id        uuid NOT NULL REFERENCES perfil_financiero (id),
  dependiente_id   uuid NOT NULL,
  nombre           text NOT NULL,
  importe_esperado numeric(19,4) NOT NULL CHECK (importe_esperado > 0),
  periodicidad     periodicidad NOT NULL,
  categoria_id     uuid NOT NULL,
  esencial         boolean NOT NULL DEFAULT false,
  estado           estado_registro NOT NULL DEFAULT 'Activo',
  UNIQUE (perfil_id, id),
  FOREIGN KEY (perfil_id, dependiente_id) REFERENCES dependiente (perfil_id, id),
  FOREIGN KEY (perfil_id, categoria_id)   REFERENCES categoria (perfil_id, id)
);

CREATE TABLE nomina (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  perfil_id           uuid NOT NULL REFERENCES perfil_financiero (id),
  miembro_id          uuid NOT NULL,
  empleador_id        uuid NOT NULL,
  periodicidad        periodicidad NOT NULL,
  metodo_pago         text,   -- valores no definidos en Domain_v0.22
  cuenta_deposito_id  uuid,
  UNIQUE (perfil_id, id),
  FOREIGN KEY (perfil_id, miembro_id)         REFERENCES miembro (perfil_id, id),
  FOREIGN KEY (perfil_id, empleador_id)       REFERENCES contraparte (perfil_id, id),
  FOREIGN KEY (perfil_id, cuenta_deposito_id) REFERENCES cuenta (perfil_id, id)
);

CREATE TABLE recibo_nomina (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  perfil_id       uuid NOT NULL REFERENCES perfil_financiero (id),
  nomina_id       uuid NOT NULL,
  fecha           date NOT NULL,
  neto_calculado  numeric(19,4) NOT NULL DEFAULT 0,   -- Σ percepciones − Σ deducciones; lo guarda la aplicación
  neto_pagado     numeric(19,4) NOT NULL,
  diferencia      numeric(19,4) GENERATED ALWAYS AS (neto_pagado - neto_calculado) STORED,
  nota_diferencia text,
  UNIQUE (perfil_id, id),
  FOREIGN KEY (perfil_id, nomina_id) REFERENCES nomina (perfil_id, id),
  CONSTRAINT recibo_nota_diferencia_ck CHECK (neto_pagado = neto_calculado OR nota_diferencia IS NOT NULL)
);

CREATE TABLE recibo_nomina_concepto (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  perfil_id        uuid NOT NULL REFERENCES perfil_financiero (id),
  recibo_nomina_id uuid NOT NULL,
  naturaleza       naturaleza_concepto NOT NULL,
  concepto         concepto_nomina NOT NULL,
  descripcion      text,
  monto            numeric(19,4) NOT NULL CHECK (monto >= 0),
  UNIQUE (perfil_id, id),
  FOREIGN KEY (perfil_id, recibo_nomina_id) REFERENCES recibo_nomina (perfil_id, id) ON DELETE CASCADE,
  CONSTRAINT recibo_concepto_naturaleza_ck CHECK (
    (naturaleza = 'Percepcion' AND concepto IN ('Sueldo', 'Bonos', 'Comisiones', 'Prestaciones'))
    OR (naturaleza = 'Deduccion' AND concepto IN ('ISR', 'IMSS', 'Infonavit', 'Fonacot', 'Pensiones', 'Otras')))
);

CREATE TABLE meta_financiera (
  id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  perfil_id                uuid NOT NULL REFERENCES perfil_financiero (id),
  miembro_id               uuid,              -- vacío si la meta es del hogar
  nombre                   text NOT NULL,
  descripcion              text,
  estado                   estado_meta NOT NULL DEFAULT 'Planeada',
  fecha_creacion           date NOT NULL DEFAULT (now() AT TIME ZONE 'America/Mexico_City')::date,
  fecha_objetivo           date,
  prioridad                prioridad NOT NULL DEFAULT 'Media',
  monto_objetivo           numeric(19,4) NOT NULL CHECK (monto_objetivo > 0),
  monto_acumulado          numeric(19,4) NOT NULL DEFAULT 0 CHECK (monto_acumulado >= 0),
  monto_faltante           numeric(19,4) GENERATED ALWAYS AS (GREATEST(monto_objetivo - monto_acumulado, 0)) STORED,
  monto_excedente          numeric(19,4) GENERATED ALWAYS AS (GREATEST(monto_acumulado - monto_objetivo, 0)) STORED,
  porcentaje_avance        numeric(9,2)  GENERATED ALWAYS AS (round(monto_acumulado / NULLIF(monto_objetivo, 0) * 100, 2)) STORED,
  fuente_financiamiento    fuente_financiamiento NOT NULL DEFAULT 'Cualquiera',
  destino_producto_id      uuid,
  estrategia_aportacion    estrategia_aportacion NOT NULL,
  monto_por_aportacion     numeric(19,4) CHECK (monto_por_aportacion > 0),
  periodicidad_aportacion  periodicidad,
  fecha_inicio_aportacion  date,
  fecha_fin_aportacion     date,
  monto_sugerido           numeric(19,4) CHECK (monto_sugerido > 0),
  UNIQUE (perfil_id, id),
  FOREIGN KEY (perfil_id, miembro_id)          REFERENCES miembro (perfil_id, id),
  FOREIGN KEY (perfil_id, destino_producto_id) REFERENCES producto (perfil_id, id),
  CONSTRAINT meta_programada_ck CHECK (
    (estrategia_aportacion = 'Programada'
       AND monto_por_aportacion IS NOT NULL AND periodicidad_aportacion IS NOT NULL
       AND fecha_inicio_aportacion IS NOT NULL AND monto_sugerido IS NULL)
    OR (estrategia_aportacion = 'Libre'
       AND monto_por_aportacion IS NULL AND periodicidad_aportacion IS NULL
       AND fecha_inicio_aportacion IS NULL AND fecha_fin_aportacion IS NULL))
);

CREATE TABLE presupuesto (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  perfil_id      uuid NOT NULL REFERENCES perfil_financiero (id),
  periodo        char(7) NOT NULL CHECK (periodo ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),   -- 'AAAA-MM' (P-06)
  estado         estado_presupuesto NOT NULL DEFAULT 'Abierto',
  fecha_creacion timestamptz NOT NULL DEFAULT now(),
  UNIQUE (perfil_id, id),
  UNIQUE (perfil_id, periodo)
);

CREATE TABLE concepto_presupuestal (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  perfil_id           uuid NOT NULL REFERENCES perfil_financiero (id),
  presupuesto_id      uuid NOT NULL,
  nombre              text NOT NULL,
  tipo                tipo_concepto_presupuestal NOT NULL,
  categoria_id        uuid NOT NULL,
  miembro_id          uuid,          -- vacío si es del hogar
  monto_esperado      numeric(19,4) NOT NULL CHECK (monto_esperado >= 0),
  periodicidad        periodicidad NOT NULL DEFAULT 'Mensual',
  prioridad           text,          -- valores no definidos en el modelo
  obligatorio         boolean NOT NULL DEFAULT false,
  estado              estado_registro NOT NULL DEFAULT 'Activo',
  meta_financiera_id  uuid,
  servicio_id         uuid,
  deuda_id            uuid,
  modalidad_deuda     modalidad_deuda,
  UNIQUE (perfil_id, id),
  FOREIGN KEY (perfil_id, presupuesto_id)     REFERENCES presupuesto (perfil_id, id),
  FOREIGN KEY (perfil_id, categoria_id)       REFERENCES categoria (perfil_id, id),
  FOREIGN KEY (perfil_id, miembro_id)         REFERENCES miembro (perfil_id, id),
  FOREIGN KEY (perfil_id, meta_financiera_id) REFERENCES meta_financiera (perfil_id, id),
  FOREIGN KEY (perfil_id, servicio_id)        REFERENCES servicio (perfil_id, id),
  FOREIGN KEY (perfil_id, deuda_id)           REFERENCES deuda (perfil_id, id),
  CONSTRAINT concepto_servicio_ck  CHECK ((tipo = 'Servicio') = (servicio_id IS NOT NULL)),          -- A-3
  CONSTRAINT concepto_deuda_ck     CHECK ((tipo = 'Deuda') = (deuda_id IS NOT NULL)),                -- PM-3
  CONSTRAINT concepto_modalidad_ck CHECK ((tipo = 'Deuda') = (modalidad_deuda IS NOT NULL)),         -- PM-3
  CONSTRAINT concepto_meta_ck      CHECK (meta_financiera_id IS NULL OR tipo = 'AhorroProgramado')
);
-- D2 (v0.9): un concepto por meta y presupuesto mensual.
CREATE UNIQUE INDEX ux_concepto_meta ON concepto_presupuestal (presupuesto_id, meta_financiera_id)
  WHERE meta_financiera_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------

-- Meta: el destino es una Cuenta, un Apartado o una Inversión.
CREATE FUNCTION sif.trg_meta_destino() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.destino_producto_id IS NOT NULL
     AND (SELECT tipo_producto FROM producto WHERE perfil_id = NEW.perfil_id AND id = NEW.destino_producto_id) = 'Deuda' THEN
    RAISE EXCEPTION 'El destino de una meta es una Cuenta, un Apartado o una Inversión' USING ERRCODE = 'SIFM1';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER trg_meta_destino
  BEFORE INSERT OR UPDATE OF destino_producto_id ON meta_financiera
  FOR EACH ROW EXECUTE FUNCTION sif.trg_meta_destino();

-- Concepto de deuda: la modalidad PagoMinimo solo para tarjetas de crédito (PM-3).
CREATE FUNCTION sif.trg_concepto_modalidad_deuda() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.modalidad_deuda = 'PagoMinimo'
     AND (SELECT tipo FROM deuda WHERE perfil_id = NEW.perfil_id AND id = NEW.deuda_id) IS DISTINCT FROM 'TarjetaCredito' THEN
    RAISE EXCEPTION 'La modalidad PagoMinimo solo aplica a deudas de tipo TarjetaCredito' USING ERRCODE = 'SIFM2';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER trg_concepto_modalidad_deuda
  BEFORE INSERT OR UPDATE OF modalidad_deuda, deuda_id ON concepto_presupuestal
  FOR EACH ROW EXECUTE FUNCTION sif.trg_concepto_modalidad_deuda();
