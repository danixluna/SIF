-- 0007 · Bitácora de cambios y snapshot diario
-- Fuente: ModeloRelacional_v0.14.md, "BitacoraCambio" (P-11, P2-01) y "Snapshot".

CREATE TABLE bitacora_cambio (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  perfil_id      uuid NOT NULL REFERENCES perfil_financiero (id),
  entidad        text NOT NULL,          -- nombre de la tabla
  registro_id    text NOT NULL,          -- Id del registro (o llave compuesta "a|b")
  accion         accion_bitacora NOT NULL,
  campo          text,
  valor_anterior jsonb,
  valor_nuevo    jsonb,
  fecha_hora     timestamptz NOT NULL DEFAULT now(),
  usuario_id     uuid NOT NULL REFERENCES usuario (id)   -- FK simple permitida (OBS-03)
);
CREATE INDEX ix_bitacora_registro ON bitacora_cambio (perfil_id, entidad, registro_id);

-- Solo inserción: sin UPDATE ni DELETE.
CREATE FUNCTION sif.trg_bitacora_solo_insercion() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'La bitácora solo admite inserciones' USING ERRCODE = 'SIFB1';
END
$$;

CREATE TRIGGER trg_bitacora_solo_insercion
  BEFORE UPDATE OR DELETE ON bitacora_cambio
  FOR EACH ROW EXECUTE FUNCTION sif.trg_bitacora_solo_insercion();
CREATE TRIGGER trg_bitacora_sin_truncate
  BEFORE TRUNCATE ON bitacora_cambio
  FOR EACH STATEMENT EXECUTE FUNCTION sif.trg_bitacora_solo_insercion();

-- ---------------------------------------------------------------------------
-- Snapshot (P2-02: regenerar reemplaza la fila y sus detalles, sin historial)
-- ---------------------------------------------------------------------------
CREATE TABLE snapshot_financiero (
  id                               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  perfil_id                        uuid NOT NULL REFERENCES perfil_financiero (id),
  fecha_snapshot                   date NOT NULL,
  saldo_total_cuentas              numeric(19,4) NOT NULL,
  saldo_disponible                 numeric(19,4) NOT NULL,
  saldo_total_apartados            numeric(19,4) NOT NULL,
  valor_total_inversiones          numeric(19,4) NOT NULL,
  saldo_total_deudas               numeric(19,4) NOT NULL,
  total_ingresos_dia               numeric(19,4) NOT NULL,
  total_gastos_dia                 numeric(19,4) NOT NULL,
  total_transferencias_dia         numeric(19,4) NOT NULL,
  patrimonio_financiero            numeric(19,4) NOT NULL,
  saldo_por_cobrar_terceros        numeric(19,4) NOT NULL DEFAULT 0,
  saldo_por_cobrar_miembros        numeric(19,4),
  tipo_cambio_usd_mxn_aplicado     numeric(18,6),
  tipo_cambio_es_de_fecha_anterior boolean NOT NULL DEFAULT false,
  estado_emocional                 text,
  comentario_emocional             text,
  UNIQUE (perfil_id, id),
  UNIQUE (perfil_id, fecha_snapshot),
  CONSTRAINT snapshot_disponible_ck CHECK (saldo_disponible = saldo_total_cuentas - saldo_total_apartados),
  CONSTRAINT snapshot_patrimonio_ck CHECK (patrimonio_financiero = saldo_total_cuentas + valor_total_inversiones - saldo_total_deudas)
);

CREATE TABLE snapshot_miembro_detalle (
  snapshot_id           uuid NOT NULL,
  miembro_id            uuid NOT NULL,
  perfil_id             uuid NOT NULL REFERENCES perfil_financiero (id),
  patrimonio_financiero numeric(19,4) NOT NULL,
  total_ingresos_dia    numeric(19,4) NOT NULL,
  total_gastos_dia      numeric(19,4) NOT NULL,
  saldo_por_cobrar      numeric(19,4) NOT NULL,
  PRIMARY KEY (snapshot_id, miembro_id),
  FOREIGN KEY (perfil_id, snapshot_id) REFERENCES snapshot_financiero (perfil_id, id) ON DELETE CASCADE,
  FOREIGN KEY (perfil_id, miembro_id)  REFERENCES miembro (perfil_id, id)
);

CREATE TABLE snapshot_cuenta_detalle (
  snapshot_id uuid NOT NULL,
  cuenta_id   uuid NOT NULL,
  perfil_id   uuid NOT NULL REFERENCES perfil_financiero (id),
  saldo       numeric(19,4) NOT NULL,   -- moneda original de la cuenta
  PRIMARY KEY (snapshot_id, cuenta_id),
  FOREIGN KEY (perfil_id, snapshot_id) REFERENCES snapshot_financiero (perfil_id, id) ON DELETE CASCADE,
  FOREIGN KEY (perfil_id, cuenta_id)   REFERENCES cuenta (perfil_id, id)
);

CREATE TABLE snapshot_apartado_detalle (
  snapshot_id uuid NOT NULL,
  apartado_id uuid NOT NULL,
  perfil_id   uuid NOT NULL REFERENCES perfil_financiero (id),
  saldo       numeric(19,4) NOT NULL,
  PRIMARY KEY (snapshot_id, apartado_id),
  FOREIGN KEY (perfil_id, snapshot_id) REFERENCES snapshot_financiero (perfil_id, id) ON DELETE CASCADE,
  FOREIGN KEY (perfil_id, apartado_id) REFERENCES apartado (perfil_id, id)
);

CREATE TABLE snapshot_inversion_detalle (
  snapshot_id  uuid NOT NULL,
  inversion_id uuid NOT NULL,
  perfil_id    uuid NOT NULL REFERENCES perfil_financiero (id),
  valor_actual numeric(19,4) NOT NULL,
  PRIMARY KEY (snapshot_id, inversion_id),
  FOREIGN KEY (perfil_id, snapshot_id)  REFERENCES snapshot_financiero (perfil_id, id) ON DELETE CASCADE,
  FOREIGN KEY (perfil_id, inversion_id) REFERENCES inversion (perfil_id, id)
);

CREATE TABLE snapshot_deuda_detalle (
  snapshot_id     uuid NOT NULL,
  deuda_id        uuid NOT NULL,
  perfil_id       uuid NOT NULL REFERENCES perfil_financiero (id),
  saldo_pendiente numeric(19,4) NOT NULL,
  PRIMARY KEY (snapshot_id, deuda_id),
  FOREIGN KEY (perfil_id, snapshot_id) REFERENCES snapshot_financiero (perfil_id, id) ON DELETE CASCADE,
  FOREIGN KEY (perfil_id, deuda_id)    REFERENCES deuda (perfil_id, id)
);

CREATE TABLE snapshot_meta_financiera_detalle (
  snapshot_id        uuid NOT NULL,
  meta_financiera_id uuid NOT NULL,
  perfil_id          uuid NOT NULL REFERENCES perfil_financiero (id),
  monto_acumulado    numeric(19,4) NOT NULL,
  porcentaje_avance  numeric(9,2) NOT NULL,
  PRIMARY KEY (snapshot_id, meta_financiera_id),
  FOREIGN KEY (perfil_id, snapshot_id)        REFERENCES snapshot_financiero (perfil_id, id) ON DELETE CASCADE,
  FOREIGN KEY (perfil_id, meta_financiera_id) REFERENCES meta_financiera (perfil_id, id)
);

-- ---------------------------------------------------------------------------
-- Bitácora automática (P2-01): toda escritura en una tabla con perfil_id inserta en bitacora_cambio,
-- en la misma transacción de base de datos.
--   INSERT → Alta (Reversion si es una reversión de transacción)
--   UPDATE → Cambio; Anulacion, Desactivacion/Reactivacion o Cierre/Reapertura según el estado
--   DELETE → Cambio con valor_nuevo nulo (solo pasa al reemplazar titulares o regenerar un snapshot)
-- En UPDATE se guardan solo las columnas que cambiaron.
-- El usuario es el de la sesión (auth.uid()) o, si no hay, el dueño del perfil (un usuario por perfil en el MVP).
-- Los argumentos del trigger son las columnas de la llave del registro.
-- SECURITY DEFINER: inserta aunque el rol de la sesión no tenga permiso directo de escribir la bitácora.
-- ---------------------------------------------------------------------------
CREATE FUNCTION sif.trg_bitacora() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  viejo jsonb := CASE WHEN TG_OP IN ('UPDATE', 'DELETE') THEN to_jsonb(OLD) END;
  nuevo jsonb := CASE WHEN TG_OP IN ('INSERT', 'UPDATE') THEN to_jsonb(NEW) END;
  fila  jsonb := COALESCE(nuevo, viejo);
  llave text;
  v_accion accion_bitacora;
  antes jsonb;
  despues jsonb;
  usuario uuid;
  k text;
BEGIN
  SELECT string_agg(fila ->> col, '|') INTO llave FROM unnest(TG_ARGV) AS col;

  IF TG_OP = 'INSERT' THEN
    v_accion := CASE WHEN TG_TABLE_NAME = 'transaccion' AND (fila ->> 'transaccion_revertida_id') IS NOT NULL
                     THEN 'Reversion' ELSE 'Alta' END;
    despues := nuevo;
  ELSIF TG_OP = 'DELETE' THEN
    v_accion := 'Cambio';
    antes := viejo;
  ELSE
    antes := '{}'::jsonb;
    despues := '{}'::jsonb;
    FOR k IN SELECT jsonb_object_keys(nuevo) LOOP
      IF nuevo -> k IS DISTINCT FROM viejo -> k THEN
        antes := antes || jsonb_build_object(k, viejo -> k);
        despues := despues || jsonb_build_object(k, nuevo -> k);
      END IF;
    END LOOP;
    IF despues = '{}'::jsonb THEN
      RETURN NULL;  -- nada cambió
    END IF;
    v_accion := CASE
      WHEN despues ->> 'estado_transaccion' = 'Anulada' THEN 'Anulacion'
      WHEN despues ->> 'estado' = 'Inactivo' THEN 'Desactivacion'
      WHEN despues ->> 'estado' = 'Activo' AND antes ->> 'estado' = 'Inactivo' THEN 'Reactivacion'
      WHEN despues ->> 'estado' = 'Cerrado' AND antes ->> 'estado' IN ('Abierto') THEN 'Cierre'
      WHEN despues ->> 'estado' = 'Abierto' AND antes ->> 'estado' IN ('Cerrado', 'Liquidado') THEN 'Reapertura'
      ELSE 'Cambio' END;
  END IF;

  usuario := NULLIF(COALESCE(current_setting('request.jwt.claim.sub', true),
                             (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid;
  IF usuario IS NULL THEN
    SELECT usuario_id INTO usuario FROM perfil_financiero WHERE id = (fila ->> 'perfil_id')::uuid;
  END IF;

  INSERT INTO bitacora_cambio (perfil_id, entidad, registro_id, accion, valor_anterior, valor_nuevo, usuario_id)
  VALUES ((fila ->> 'perfil_id')::uuid, TG_TABLE_NAME, llave, v_accion, antes, despues, usuario);
  RETURN NULL;
END
$$;

-- Se adjunta a toda tabla con perfil_id, salvo la propia bitácora.
DO $$
DECLARE
  t record;
  llave text;
BEGIN
  FOR t IN
    SELECT c.relname AS tabla, c.oid
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND c.relkind = 'r'
       AND c.relname <> 'bitacora_cambio'
       AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'perfil_id' AND NOT a.attisdropped)
  LOOP
    SELECT string_agg(quote_literal(a.attname), ', ' ORDER BY array_position(con.conkey, a.attnum))
      INTO llave
      FROM pg_constraint con
      JOIN pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = ANY (con.conkey)
     WHERE con.conrelid = t.oid AND con.contype = 'p';
    EXECUTE format('CREATE TRIGGER trg_bitacora AFTER INSERT OR UPDATE OR DELETE ON %I
                    FOR EACH ROW EXECUTE FUNCTION sif.trg_bitacora(%s)', t.tabla, llave);
  END LOOP;
END
$$;
