-- 0005 · Transacción (tabla central), sus tablas hijas y finanzas compartidas
-- Fuente: ModeloRelacional_v0.14.md, secciones "Transacción" y "Finanzas compartidas".
-- Los triggers de Transaccion están en 0006.

CREATE TABLE regla_reparto (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  perfil_id      uuid NOT NULL REFERENCES perfil_financiero (id),
  vigente_desde  date NOT NULL,
  UNIQUE (perfil_id, id),
  UNIQUE (perfil_id, vigente_desde)
);

CREATE TABLE regla_reparto_miembro (
  regla_reparto_id uuid NOT NULL,
  miembro_id       uuid NOT NULL,
  perfil_id        uuid NOT NULL REFERENCES perfil_financiero (id),
  porcentaje       numeric(5,2) NOT NULL CHECK (porcentaje >= 0 AND porcentaje <= 100),
  PRIMARY KEY (regla_reparto_id, miembro_id),
  FOREIGN KEY (perfil_id, regla_reparto_id) REFERENCES regla_reparto (perfil_id, id) ON DELETE CASCADE,
  FOREIGN KEY (perfil_id, miembro_id)       REFERENCES miembro (perfil_id, id)
);

CREATE TABLE corte_liquidacion (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  perfil_id     uuid NOT NULL REFERENCES perfil_financiero (id),
  fecha_inicio  date NOT NULL,
  fecha_fin     date NOT NULL,
  estado        estado_corte NOT NULL DEFAULT 'Abierto',
  fecha_cierre  timestamptz,
  UNIQUE (perfil_id, id),
  CONSTRAINT corte_fechas_ck CHECK (fecha_inicio <= fecha_fin),
  CONSTRAINT corte_sin_traslape EXCLUDE USING gist (
    perfil_id WITH =, daterange(fecha_inicio, fecha_fin, '[]') WITH &&)
);
-- Un solo corte Abierto por perfil.
CREATE UNIQUE INDEX ux_corte_abierto ON corte_liquidacion (perfil_id) WHERE estado = 'Abierto';

CREATE TABLE transaccion (
  id                        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  perfil_id                 uuid NOT NULL REFERENCES perfil_financiero (id),
  folio                     text,
  fecha_registro            timestamptz NOT NULL DEFAULT now(),
  estado_transaccion        estado_transaccion NOT NULL,
  fecha_esperada            date,
  fecha_real                date,
  monto_esperado            numeric(19,4),
  monto_real                numeric(19,4),     -- en transferencias entre monedas, en la moneda del origen
  monto_destino             numeric(19,4),     -- lo que llegó, en la moneda del destino (P-01)
  fecha_confirmacion        timestamptz,
  fue_planeada              boolean GENERATED ALWAYS AS (fecha_esperada IS NOT NULL AND monto_esperado IS NOT NULL) STORED,
  moneda                    moneda NOT NULL,   -- la pone trg_transaccion_validar (P1-15)
  tipo_cambio_aplicado      numeric(18,6),     -- MXN por 1 USD; solo entre monedas distintas
  tipo                      tipo_transaccion NOT NULL,
  categoria_id              uuid,
  producto_origen_id        uuid,
  producto_destino_id       uuid,
  tarjeta_id                uuid,
  contraparte_id            uuid,
  ambito                    ambito,
  responsable_miembro_id    uuid,
  concepto_presupuestal_id  uuid,
  meta_financiera_id        uuid,
  servicio_id               uuid,
  dependiente_id            uuid,
  nomina_id                 uuid,
  recibo_nomina_id          uuid,
  cuenta_por_cobrar_id      uuid,
  corte_liquidacion_id      uuid,
  corte_asignado_id         uuid,
  transaccion_revertida_id  uuid,
  modo_reparto_reversion    modo_reparto_reversion,
  transaccion_corregida_id  uuid,
  sentido_meta              sentido_meta,
  origen_ocurrencia         origen_ocurrencia,
  fecha_ocurrencia          date,
  ocurrencia_vigente        boolean NOT NULL DEFAULT true,
  solo_referencia           boolean NOT NULL DEFAULT false,
  motivo                    motivo,
  motivo_libre              text,
  tipo_decision             tipo_decision,
  necesidad_percibida       necesidad,
  resultado_esperado        resultado_esperado,
  notas                     text,
  UNIQUE (perfil_id, id),

  -- FK compuestas (X-02, P1-09)
  CONSTRAINT transaccion_categoria_fk     FOREIGN KEY (perfil_id, categoria_id)             REFERENCES categoria (perfil_id, id),
  CONSTRAINT transaccion_origen_fk        FOREIGN KEY (perfil_id, producto_origen_id)       REFERENCES producto (perfil_id, id),
  CONSTRAINT transaccion_destino_fk       FOREIGN KEY (perfil_id, producto_destino_id)      REFERENCES producto (perfil_id, id),
  CONSTRAINT transaccion_tarjeta_fk       FOREIGN KEY (perfil_id, tarjeta_id)               REFERENCES tarjeta (perfil_id, id),
  CONSTRAINT transaccion_contraparte_fk   FOREIGN KEY (perfil_id, contraparte_id)           REFERENCES contraparte (perfil_id, id),
  CONSTRAINT transaccion_responsable_fk   FOREIGN KEY (perfil_id, responsable_miembro_id)   REFERENCES miembro (perfil_id, id),
  CONSTRAINT transaccion_concepto_fk      FOREIGN KEY (perfil_id, concepto_presupuestal_id) REFERENCES concepto_presupuestal (perfil_id, id),
  CONSTRAINT transaccion_meta_fk          FOREIGN KEY (perfil_id, meta_financiera_id)       REFERENCES meta_financiera (perfil_id, id),
  CONSTRAINT transaccion_servicio_fk      FOREIGN KEY (perfil_id, servicio_id)              REFERENCES servicio (perfil_id, id),
  CONSTRAINT transaccion_dependiente_fk   FOREIGN KEY (perfil_id, dependiente_id)           REFERENCES dependiente (perfil_id, id),
  CONSTRAINT transaccion_nomina_fk        FOREIGN KEY (perfil_id, nomina_id)                REFERENCES nomina (perfil_id, id),
  CONSTRAINT transaccion_recibo_fk        FOREIGN KEY (perfil_id, recibo_nomina_id)         REFERENCES recibo_nomina (perfil_id, id),
  CONSTRAINT transaccion_corte_liq_fk     FOREIGN KEY (perfil_id, corte_liquidacion_id)     REFERENCES corte_liquidacion (perfil_id, id),
  CONSTRAINT transaccion_corte_asig_fk    FOREIGN KEY (perfil_id, corte_asignado_id)        REFERENCES corte_liquidacion (perfil_id, id),
  CONSTRAINT transaccion_revertida_fk     FOREIGN KEY (perfil_id, transaccion_revertida_id) REFERENCES transaccion (perfil_id, id),
  CONSTRAINT transaccion_corregida_fk     FOREIGN KEY (perfil_id, transaccion_corregida_id) REFERENCES transaccion (perfil_id, id),
  -- transaccion_cxc_fk se agrega abajo, después de crear cuenta_por_cobrar.

  -- Checks declarativos del modelo (sección "Checks declarativos")
  -- Ámbito solo en Ingreso y Gasto
  CONSTRAINT tx_ambito_ck CHECK ((tipo IN ('Ingreso','Gasto') AND ambito IS NOT NULL)
                              OR (tipo IN ('Transferencia','Ajuste') AND ambito IS NULL)),
  -- Responsable solo en Individual
  CONSTRAINT tx_responsable_ck CHECK ((ambito = 'Individual' AND responsable_miembro_id IS NOT NULL)
                                   OR (ambito IS DISTINCT FROM 'Individual' AND responsable_miembro_id IS NULL)),
  -- Ajuste: un solo producto
  CONSTRAINT tx_ajuste_un_producto_ck CHECK (tipo <> 'Ajuste' OR (producto_origen_id IS NULL) <> (producto_destino_id IS NULL)),
  -- v0.6: transferencia entre monedas guarda ambos montos y el tipo de cambio
  CONSTRAINT tx_destino_tc_ck CHECK ((monto_destino IS NULL) = (tipo_cambio_aplicado IS NULL)),
  -- v0.7 (P1-02): MontoDestino solo en transferencias (lo demás, en trg_transaccion_validar)
  CONSTRAINT tx_destino_transferencia_ck CHECK (monto_destino IS NULL OR tipo = 'Transferencia'),
  -- v0.7 (P0-04): productos requeridos por tipo
  CONSTRAINT tx_ingreso_productos_ck CHECK (tipo <> 'Ingreso' OR (producto_origen_id IS NULL AND producto_destino_id IS NOT NULL)),
  CONSTRAINT tx_gasto_productos_ck   CHECK (tipo <> 'Gasto'   OR (producto_origen_id IS NOT NULL AND producto_destino_id IS NULL)),
  CONSTRAINT tx_transferencia_productos_ck CHECK (tipo <> 'Transferencia'
                                   OR (producto_origen_id IS NOT NULL AND producto_destino_id IS NOT NULL
                                       AND producto_origen_id <> producto_destino_id)),
  -- v0.7 (P0-01): categoría obligatoria salvo en Ajuste
  CONSTRAINT tx_categoria_ck CHECK ((tipo = 'Ajuste') = (categoria_id IS NULL)),
  -- v0.7 (P1-15): montos positivos y datos según estado
  CONSTRAINT tx_monto_real_ck      CHECK (monto_real IS NULL OR monto_real > 0),
  CONSTRAINT tx_monto_esperado_ck  CHECK (monto_esperado IS NULL OR monto_esperado > 0),
  CONSTRAINT tx_monto_destino_ck   CHECK (monto_destino IS NULL OR monto_destino > 0),
  CONSTRAINT tx_tipo_cambio_ck     CHECK (tipo_cambio_aplicado IS NULL OR tipo_cambio_aplicado > 0),
  CONSTRAINT tx_confirmada_ck      CHECK (estado_transaccion <> 'Confirmada' OR (fecha_real IS NOT NULL AND monto_real IS NOT NULL)),
  CONSTRAINT tx_no_confirmada_ck   CHECK (estado_transaccion = 'Confirmada' OR (fecha_real IS NULL AND monto_real IS NULL
                                          AND fecha_esperada IS NOT NULL AND monto_esperado IS NOT NULL)),
  CONSTRAINT tx_ajuste_confirmado_ck CHECK (tipo <> 'Ajuste' OR estado_transaccion = 'Confirmada'),
  -- v0.7 (P1-03) y v0.10 (X-01): el origen de la ocurrencia coincide con su FK
  CONSTRAINT tx_ocurrencia_fecha_ck CHECK ((origen_ocurrencia IS NULL) = (fecha_ocurrencia IS NULL)),
  CONSTRAINT tx_ocurrencia_origen_ck CHECK (origen_ocurrencia IS NULL
      OR (origen_ocurrencia = 'Servicio'             AND servicio_id IS NOT NULL)
      OR (origen_ocurrencia = 'ConceptoPresupuestal' AND concepto_presupuestal_id IS NOT NULL)
      OR (origen_ocurrencia = 'Nomina'               AND nomina_id IS NOT NULL AND recibo_nomina_id IS NOT NULL)),
  -- v0.10 (X-01)
  CONSTRAINT tx_reversion_sin_ocurrencia_ck CHECK (transaccion_revertida_id IS NULL OR origen_ocurrencia IS NULL),
  CONSTRAINT tx_ocurrencia_vigente_ck CHECK (ocurrencia_vigente OR (origen_ocurrencia IS NOT NULL AND estado_transaccion = 'Confirmada')),
  CONSTRAINT tx_recibo_nomina_ck CHECK (recibo_nomina_id IS NULL OR nomina_id IS NOT NULL),
  -- v0.7 (A-4): sentido de la meta
  CONSTRAINT tx_sentido_meta_ck CHECK ((meta_financiera_id IS NULL) = (sentido_meta IS NULL)),
  -- v0.7 (A-2, P1-08) y v0.14 (I-2, H-02): modo de reparto y corrección
  CONSTRAINT tx_modo_reparto_ck CHECK (modo_reparto_reversion IS NULL OR transaccion_revertida_id IS NOT NULL),
  CONSTRAINT tx_corregida_no_reversion_ck CHECK (transaccion_corregida_id IS NULL OR transaccion_revertida_id IS NULL),
  CONSTRAINT tx_corregida_no_ella_ck CHECK (transaccion_corregida_id IS DISTINCT FROM id),
  -- v0.6 (P-12): vínculos permitidos por tipo
  CONSTRAINT tx_concepto_servicio_ck CHECK (NOT (concepto_presupuestal_id IS NOT NULL AND servicio_id IS NOT NULL)),
  CONSTRAINT tx_servicio_tipo_ck    CHECK (servicio_id IS NULL OR tipo = 'Gasto' OR transaccion_revertida_id IS NOT NULL),
  CONSTRAINT tx_nomina_tipo_ck      CHECK (nomina_id IS NULL OR tipo = 'Ingreso' OR transaccion_revertida_id IS NOT NULL),
  CONSTRAINT tx_meta_tipo_ck        CHECK (meta_financiera_id IS NULL OR tipo IN ('Ingreso','Transferencia') OR transaccion_revertida_id IS NOT NULL),
  CONSTRAINT tx_dependiente_tipo_ck CHECK (dependiente_id IS NULL OR tipo = 'Gasto' OR transaccion_revertida_id IS NOT NULL),
  CONSTRAINT tx_cxc_tipo_ck         CHECK (cuenta_por_cobrar_id IS NULL OR tipo = 'Ingreso' OR transaccion_revertida_id IS NOT NULL),
  CONSTRAINT tx_corte_tipo_ck       CHECK (corte_liquidacion_id IS NULL OR tipo = 'Transferencia'),
  CONSTRAINT tx_ajuste_sin_vinculos_ck CHECK (tipo <> 'Ajuste' OR (concepto_presupuestal_id IS NULL AND servicio_id IS NULL
       AND meta_financiera_id IS NULL AND dependiente_id IS NULL AND nomina_id IS NULL
       AND cuenta_por_cobrar_id IS NULL AND corte_liquidacion_id IS NULL)),
  -- v0.6 (P-02): una reversión es Confirmada y no se revierte a sí misma
  CONSTRAINT tx_reversion_confirmada_ck CHECK (transaccion_revertida_id IS NULL OR estado_transaccion = 'Confirmada'),
  CONSTRAINT tx_revertida_no_ella_ck CHECK (transaccion_revertida_id IS DISTINCT FROM id)
);

-- Una ocurrencia tiene como máximo una transacción vigente (v0.6, P-07; v0.10, X-01).
CREATE UNIQUE INDEX ux_transaccion_ocurrencia
  ON transaccion (perfil_id, origen_ocurrencia,
                  (CASE origen_ocurrencia WHEN 'Servicio' THEN servicio_id
                                          WHEN 'ConceptoPresupuestal' THEN concepto_presupuestal_id
                                          WHEN 'Nomina' THEN recibo_nomina_id END),
                  fecha_ocurrencia)
  WHERE origen_ocurrencia IS NOT NULL
    AND estado_transaccion <> 'Anulada'
    AND ocurrencia_vigente;

-- Una transacción tiene como máximo un movimiento correcto no anulado (v0.13, R-2).
CREATE UNIQUE INDEX ux_transaccion_corregida
  ON transaccion (perfil_id, transaccion_corregida_id)
  WHERE transaccion_corregida_id IS NOT NULL
    AND estado_transaccion <> 'Anulada';

-- Índices de apoyo para las sumas de reversiones y las búsquedas habituales.
CREATE INDEX ix_transaccion_revertida ON transaccion (perfil_id, transaccion_revertida_id) WHERE transaccion_revertida_id IS NOT NULL;
CREATE INDEX ix_transaccion_fecha_real ON transaccion (perfil_id, fecha_real);
CREATE INDEX ix_transaccion_origen ON transaccion (perfil_id, producto_origen_id);
CREATE INDEX ix_transaccion_destino ON transaccion (perfil_id, producto_destino_id);

CREATE TABLE cuenta_por_cobrar (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  perfil_id          uuid NOT NULL REFERENCES perfil_financiero (id),
  transaccion_id     uuid NOT NULL,   -- gasto de origen
  contraparte_id     uuid NOT NULL,   -- quién debe
  monto              numeric(19,4) NOT NULL CHECK (monto > 0),
  fecha_compromiso   date,
  estado             estado_cuenta_por_cobrar NOT NULL DEFAULT 'Pendiente',
  monto_condonado    numeric(19,4) CHECK (monto_condonado >= 0),
  fecha_condonacion  date,
  notas              text,
  UNIQUE (perfil_id, id),
  FOREIGN KEY (perfil_id, transaccion_id) REFERENCES transaccion (perfil_id, id),
  FOREIGN KEY (perfil_id, contraparte_id) REFERENCES contraparte (perfil_id, id),
  CONSTRAINT cxc_condonacion_ck CHECK ((estado = 'Condonada') = (fecha_condonacion IS NOT NULL))
);

ALTER TABLE transaccion
  ADD CONSTRAINT transaccion_cxc_fk FOREIGN KEY (perfil_id, cuenta_por_cobrar_id) REFERENCES cuenta_por_cobrar (perfil_id, id);

CREATE TABLE cuenta_por_cobrar_ajuste (
  id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  perfil_id                uuid NOT NULL REFERENCES perfil_financiero (id),
  cuenta_por_cobrar_id     uuid NOT NULL,
  transaccion_reversion_id uuid NOT NULL,
  monto                    numeric(19,4) NOT NULL CHECK (monto > 0),
  fecha                    date NOT NULL,
  UNIQUE (perfil_id, id),
  FOREIGN KEY (perfil_id, cuenta_por_cobrar_id)     REFERENCES cuenta_por_cobrar (perfil_id, id),
  FOREIGN KEY (perfil_id, transaccion_reversion_id) REFERENCES transaccion (perfil_id, id)
);

CREATE TABLE transaccion_reparto (
  transaccion_id uuid NOT NULL,
  miembro_id     uuid NOT NULL,
  perfil_id      uuid NOT NULL REFERENCES perfil_financiero (id),
  porcentaje     numeric(5,2) CHECK (porcentaje >= 0 AND porcentaje <= 100),
  monto          numeric(19,4) CHECK (monto >= 0),
  PRIMARY KEY (transaccion_id, miembro_id),
  FOREIGN KEY (perfil_id, transaccion_id) REFERENCES transaccion (perfil_id, id),
  FOREIGN KEY (perfil_id, miembro_id)     REFERENCES miembro (perfil_id, id),
  CONSTRAINT reparto_un_criterio_ck CHECK ((porcentaje IS NULL) <> (monto IS NULL))
);

CREATE TABLE transaccion_etiqueta (
  transaccion_id uuid NOT NULL,
  etiqueta_id    uuid NOT NULL,
  perfil_id      uuid NOT NULL REFERENCES perfil_financiero (id),
  PRIMARY KEY (transaccion_id, etiqueta_id),
  FOREIGN KEY (perfil_id, transaccion_id) REFERENCES transaccion (perfil_id, id) ON DELETE CASCADE,
  FOREIGN KEY (perfil_id, etiqueta_id)    REFERENCES etiqueta (perfil_id, id)
);

CREATE TABLE adjunto (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  perfil_id           uuid NOT NULL REFERENCES perfil_financiero (id),
  transaccion_id      uuid NOT NULL,
  nombre_archivo      text NOT NULL,
  tipo_contenido      text NOT NULL,     -- MIME
  tamano_bytes        bigint NOT NULL CHECK (tamano_bytes >= 0),
  ruta_almacenamiento text NOT NULL,     -- ruta en el almacén de archivos (ADR 0003); el archivo no va en la BD
  fecha_carga         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (perfil_id, id),
  FOREIGN KEY (perfil_id, transaccion_id) REFERENCES transaccion (perfil_id, id)
);

CREATE TABLE corte_liquidacion_miembro (
  corte_liquidacion_id uuid NOT NULL,
  miembro_id           uuid NOT NULL,
  perfil_id            uuid NOT NULL REFERENCES perfil_financiero (id),
  saldo_neto           numeric(19,4) NOT NULL,
  PRIMARY KEY (corte_liquidacion_id, miembro_id),
  FOREIGN KEY (perfil_id, corte_liquidacion_id) REFERENCES corte_liquidacion (perfil_id, id),
  FOREIGN KEY (perfil_id, miembro_id)           REFERENCES miembro (perfil_id, id)
);

CREATE TABLE corte_obligacion (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  perfil_id            uuid NOT NULL REFERENCES perfil_financiero (id),
  corte_liquidacion_id uuid NOT NULL,
  deudor_miembro_id    uuid NOT NULL,
  acreedor_miembro_id  uuid NOT NULL,
  monto                numeric(19,4) NOT NULL CHECK (monto > 0),
  transaccion_id       uuid NOT NULL,
  UNIQUE (perfil_id, id),
  FOREIGN KEY (perfil_id, corte_liquidacion_id) REFERENCES corte_liquidacion (perfil_id, id),
  FOREIGN KEY (perfil_id, deudor_miembro_id)    REFERENCES miembro (perfil_id, id),
  FOREIGN KEY (perfil_id, acreedor_miembro_id)  REFERENCES miembro (perfil_id, id),
  FOREIGN KEY (perfil_id, transaccion_id)       REFERENCES transaccion (perfil_id, id),
  CONSTRAINT corte_obligacion_miembros_ck CHECK (deudor_miembro_id <> acreedor_miembro_id)
);
