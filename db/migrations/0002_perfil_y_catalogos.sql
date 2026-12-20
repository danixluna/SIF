-- 0002 · Usuario, perfil, miembros y catálogos
-- Fuente: ModeloRelacional_v0.14.md, secciones "Tablas de Perfil y Miembros", "Tablas Maestras",
-- "Etiqueta" y "TipoCambio".
-- Regla general (X-02, P1-09): toda tabla con perfil_id declara UNIQUE (perfil_id, id) y las FK
-- entre tablas con perfil_id son compuestas. Solo usuario, perfil_financiero e institucion_financiera
-- no llevan perfil_id (lista cerrada, CP-80).

-- Usuario: su Id es el de Supabase Auth (auth.users). Un perfil por usuario en el MVP.
CREATE TABLE usuario (
  id                  uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  nombre_usuario      text NOT NULL,
  nombre_para_mostrar text
);

CREATE TABLE perfil_financiero (
  id                        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  usuario_id                uuid NOT NULL REFERENCES usuario (id),
  nombre                    text NOT NULL,
  liquidacion_activa        boolean NOT NULL DEFAULT false,
  periodo_liquidacion       periodo_liquidacion,
  fecha_inicio_liquidacion  date,
  estado                    estado_registro NOT NULL DEFAULT 'Activo',
  CONSTRAINT perfil_financiero_usuario_unico UNIQUE (usuario_id),   -- un perfil por usuario (MVP)
  CONSTRAINT perfil_financiero_liquidacion_ck CHECK (
    NOT liquidacion_activa OR (periodo_liquidacion IS NOT NULL AND fecha_inicio_liquidacion IS NOT NULL))
);

CREATE TABLE miembro (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  perfil_id      uuid NOT NULL REFERENCES perfil_financiero (id),
  nombre         text NOT NULL,
  rol            rol_miembro NOT NULL,
  rfc            text,
  regimen_fiscal text,
  ocupacion      text,
  estado         estado_registro NOT NULL DEFAULT 'Activo',
  UNIQUE (perfil_id, id)
);
-- Un solo miembro Principal por perfil.
CREATE UNIQUE INDEX ux_miembro_principal ON miembro (perfil_id) WHERE rol = 'Principal';

CREATE TABLE contraparte (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  perfil_id uuid NOT NULL REFERENCES perfil_financiero (id),
  nombre    text NOT NULL,
  tipo      tipo_contraparte NOT NULL,
  alias     text,
  estado    estado_registro NOT NULL DEFAULT 'Activo',
  UNIQUE (perfil_id, id)
);

-- Catálogo global, sin perfil_id.
CREATE TABLE institucion_financiera (
  id     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre text NOT NULL UNIQUE,
  tipo   tipo_institucion NOT NULL,
  estado estado_registro NOT NULL DEFAULT 'Activo'
);

CREATE TABLE categoria (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  perfil_id            uuid NOT NULL REFERENCES perfil_financiero (id),
  nombre               text NOT NULL,
  categoria_padre_id   uuid,
  nombre_normalizado   text GENERATED ALWAYS AS (sif.normalizar_nombre(nombre)) STORED,
  aplica_ingreso       boolean NOT NULL DEFAULT false,
  aplica_gasto         boolean NOT NULL DEFAULT false,
  aplica_transferencia boolean NOT NULL DEFAULT false,
  es_base              boolean NOT NULL DEFAULT false,
  estado               estado_registro NOT NULL DEFAULT 'Activo',
  UNIQUE (perfil_id, id),
  CONSTRAINT categoria_padre_fk FOREIGN KEY (perfil_id, categoria_padre_id) REFERENCES categoria (perfil_id, id),
  CONSTRAINT categoria_aplica_ck CHECK (aplica_ingreso OR aplica_gasto OR aplica_transferencia),
  CONSTRAINT categoria_no_es_su_padre_ck CHECK (categoria_padre_id IS DISTINCT FROM id)
);
-- P1-14: nombre único por perfil y padre entre las activas (PostgreSQL 15+: NULLS NOT DISTINCT).
CREATE UNIQUE INDEX ux_categoria_nombre ON categoria (perfil_id, categoria_padre_id, nombre_normalizado)
  NULLS NOT DISTINCT WHERE estado = 'Activo';

CREATE TABLE etiqueta (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  perfil_id uuid NOT NULL REFERENCES perfil_financiero (id),
  nombre    text NOT NULL,
  UNIQUE (perfil_id, id),
  UNIQUE (perfil_id, nombre)
);

CREATE TABLE tipo_cambio (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  perfil_id   uuid NOT NULL REFERENCES perfil_financiero (id),
  fecha       date NOT NULL,
  mxn_por_usd numeric(18,6) NOT NULL CHECK (mxn_por_usd > 0),
  fuente      fuente_tipo_cambio NOT NULL DEFAULT 'Manual',
  UNIQUE (perfil_id, id),
  UNIQUE (perfil_id, fecha)
);

-- ---------------------------------------------------------------------------
-- Categoría: máximo dos niveles y la subcategoría solo aplica a lo que aplica su padre (D5).
-- ---------------------------------------------------------------------------
CREATE FUNCTION sif.trg_categoria_jerarquia() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  padre categoria%ROWTYPE;
BEGIN
  IF NEW.categoria_padre_id IS NOT NULL THEN
    SELECT * INTO padre FROM categoria WHERE perfil_id = NEW.perfil_id AND id = NEW.categoria_padre_id;
    IF padre.categoria_padre_id IS NOT NULL THEN
      RAISE EXCEPTION 'Una subcategoría no puede tener subcategorías'
        USING ERRCODE = 'SIFK1', DETAIL = format('categoria_padre=%s', padre.id);
    END IF;
    IF (NEW.aplica_ingreso AND NOT padre.aplica_ingreso)
       OR (NEW.aplica_gasto AND NOT padre.aplica_gasto)
       OR (NEW.aplica_transferencia AND NOT padre.aplica_transferencia) THEN
      RAISE EXCEPTION 'La subcategoría solo puede aplicar a tipos que también aplica su categoría padre'
        USING ERRCODE = 'SIFK2', DETAIL = format('categoria_padre=%s', padre.id);
    END IF;
  END IF;
  -- Si esta categoría ya es padre, no puede volverse subcategoría ni dejar de aplicar a lo que aplican sus hijas.
  IF TG_OP = 'UPDATE' THEN
    IF NEW.categoria_padre_id IS NOT NULL
       AND EXISTS (SELECT 1 FROM categoria h WHERE h.perfil_id = NEW.perfil_id AND h.categoria_padre_id = NEW.id) THEN
      RAISE EXCEPTION 'Una categoría con subcategorías no puede volverse subcategoría' USING ERRCODE = 'SIFK1';
    END IF;
    IF EXISTS (SELECT 1 FROM categoria h
                WHERE h.perfil_id = NEW.perfil_id AND h.categoria_padre_id = NEW.id
                  AND ((h.aplica_ingreso AND NOT NEW.aplica_ingreso)
                    OR (h.aplica_gasto AND NOT NEW.aplica_gasto)
                    OR (h.aplica_transferencia AND NOT NEW.aplica_transferencia))) THEN
      RAISE EXCEPTION 'Hay subcategorías que aplican a un tipo que la categoría dejaría de aplicar' USING ERRCODE = 'SIFK2';
    END IF;
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER trg_categoria_jerarquia
  BEFORE INSERT OR UPDATE ON categoria
  FOR EACH ROW EXECUTE FUNCTION sif.trg_categoria_jerarquia();

-- ---------------------------------------------------------------------------
-- Lista base de categorías (Domain_v0.22, "Lista base precargada"): se copia al crear el perfil.
-- ---------------------------------------------------------------------------
CREATE FUNCTION sif.copiar_categorias_base(p_perfil_id uuid) RETURNS void
LANGUAGE sql AS $$
  INSERT INTO categoria (perfil_id, nombre, aplica_ingreso, aplica_gasto, aplica_transferencia, es_base)
  SELECT p_perfil_id, b.nombre, b.ing, b.gas, b.tra, true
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
    ('Reembolsos',                 true,  false, false),
    ('Contracargos',               true,  false, false),
    ('Liquidación entre miembros', false, false, true),
    ('Otro',                       true,  true,  true)
  ) AS b(nombre, ing, gas, tra)
$$;

CREATE FUNCTION sif.trg_perfil_categorias_base() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM sif.copiar_categorias_base(NEW.id);
  RETURN NULL;
END
$$;

CREATE TRIGGER trg_perfil_categorias_base
  AFTER INSERT ON perfil_financiero
  FOR EACH ROW EXECUTE FUNCTION sif.trg_perfil_categorias_base();
