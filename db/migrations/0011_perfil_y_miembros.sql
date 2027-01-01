-- 0011 · Reglas de usuario, miembros y categorías (Sprint 1, EP-1)
-- Fuente: SIF_Historias_Usuario_MVP_v0.11.md (EP-1 HU-01, 02, 06, 07 y 10; RT-06) y Domain_v0.22.md (Miembro).
-- No agrega tablas. La única columna nueva es categoria.clave_base (docs/dominio/README.md, punto 5).
--
-- SQLSTATE nuevos:
--   SIFU1  el nombre de usuario no cambia después de crear el perfil (HU-02)
--   SIFM1  un perfil tiene exactamente un miembro Principal, y está activo (HU-06, HU-07)
--   SIFM2  no se desactiva a quien es titular de un producto o una tarjeta activos (HU-07)
--   SIFK3  la clave de una categoría base no cambia

-- ---------------------------------------------------------------------------
-- Usuario: nombre único sin distinguir mayúsculas ni espacios al inicio o al final (P-14)
-- ---------------------------------------------------------------------------
CREATE UNIQUE INDEX ux_usuario_nombre ON usuario (lower(btrim(nombre_usuario)));

-- Si el nombre que sale del correo ya existe, se le agrega un número, para no impedir el alta en Auth.
CREATE OR REPLACE FUNCTION sif.crear_usuario_desde_auth() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  base text := btrim(COALESCE(NULLIF(btrim(NEW.raw_user_meta_data ->> 'nombre_usuario'), ''),
                              NULLIF(split_part(COALESCE(NEW.email, ''), '@', 1), ''), NEW.id::text));
  nombre text := base;
  n integer := 1;
BEGIN
  WHILE EXISTS (SELECT 1 FROM usuario u WHERE lower(btrim(u.nombre_usuario)) = lower(nombre) AND u.id <> NEW.id) LOOP
    n := n + 1;
    nombre := base || n;
  END LOOP;
  INSERT INTO usuario (id, nombre_usuario, nombre_para_mostrar)
  VALUES (NEW.id, nombre, NULLIF(NEW.raw_user_meta_data ->> 'nombre_para_mostrar', ''))
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END
$$;

-- El nombre se confirma al configurar el perfil (HU-01); después ya no es editable (HU-02).
CREATE FUNCTION sif.trg_usuario_nombre_fijo() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM perfil_financiero WHERE usuario_id = OLD.id) THEN
    RAISE EXCEPTION 'El nombre de usuario no se puede cambiar' USING ERRCODE = 'SIFU1';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER trg_usuario_nombre_fijo
  BEFORE UPDATE ON usuario
  FOR EACH ROW WHEN (OLD.nombre_usuario IS DISTINCT FROM NEW.nombre_usuario)
  EXECUTE FUNCTION sif.trg_usuario_nombre_fijo();

-- ---------------------------------------------------------------------------
-- Miembro
-- ---------------------------------------------------------------------------
-- RT-06: no hay dos miembros activos con el mismo nombre en el perfil.
CREATE UNIQUE INDEX ux_miembro_nombre ON miembro (perfil_id, sif.normalizar_nombre(nombre)) WHERE estado = 'Activo';

-- Exactamente un Principal, activo. Diferido al COMMIT, para poder pasar el rol de una persona a otra.
CREATE FUNCTION sif.trg_miembro_principal() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  pid uuid := COALESCE(NEW.perfil_id, OLD.perfil_id);
BEGIN
  IF EXISTS (SELECT 1 FROM miembro WHERE perfil_id = pid)
     AND NOT EXISTS (SELECT 1 FROM miembro WHERE perfil_id = pid AND rol = 'Principal' AND estado = 'Activo') THEN
    RAISE EXCEPTION 'El perfil necesita un miembro Principal activo'
      USING ERRCODE = 'SIFM1', DETAIL = format('perfil=%s', pid);
  END IF;
  RETURN NULL;
END
$$;

CREATE CONSTRAINT TRIGGER trg_miembro_principal
  AFTER INSERT OR UPDATE OR DELETE ON miembro
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION sif.trg_miembro_principal();

-- Productos activos de los que es titular y sus tarjetas activas: lo que impide desactivarlo (HU-07).
CREATE FUNCTION sif.titularidades_activas(p_perfil_id uuid, p_miembro_id uuid)
RETURNS TABLE (tipo text, nombre text)
LANGUAGE sql STABLE AS $$
  SELECT p.tipo_producto::text, COALESCE(c.nombre, i.nombre, d.nombre)
    FROM producto_titular pt
    JOIN producto p       ON p.perfil_id = pt.perfil_id AND p.id = pt.producto_id AND p.estado = 'Activo'
    LEFT JOIN cuenta c    ON c.perfil_id = p.perfil_id AND c.id = p.id
    LEFT JOIN inversion i ON i.perfil_id = p.perfil_id AND i.id = p.id
    LEFT JOIN deuda d     ON d.perfil_id = p.perfil_id AND d.id = p.id
   WHERE pt.perfil_id = p_perfil_id AND pt.miembro_id = p_miembro_id
  UNION ALL
  SELECT 'Tarjeta', COALESCE(t.alias || ' ', '') || '•••• ' || t.terminacion
    FROM tarjeta t
   WHERE t.perfil_id = p_perfil_id AND t.titular_miembro_id = p_miembro_id AND t.estado = 'Activo'
   ORDER BY 1, 2
$$;
GRANT EXECUTE ON FUNCTION sif.titularidades_activas(uuid, uuid) TO authenticated, service_role;

CREATE FUNCTION sif.trg_miembro_desactivar() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  lista text;
BEGIN
  SELECT string_agg(t.tipo || ' "' || t.nombre || '"', ', ') INTO lista
    FROM sif.titularidades_activas(NEW.perfil_id, NEW.id) t;
  IF lista IS NOT NULL THEN
    RAISE EXCEPTION 'El miembro es titular de productos o tarjetas activos' USING ERRCODE = 'SIFM2', DETAIL = lista;
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER trg_miembro_desactivar
  BEFORE UPDATE ON miembro
  FOR EACH ROW WHEN (OLD.estado = 'Activo' AND NEW.estado = 'Inactivo')
  EXECUTE FUNCTION sif.trg_miembro_desactivar();

-- ---------------------------------------------------------------------------
-- Categorías base: clave fija, para que renombrarlas (HU-10) no rompa las reglas que dependen de ellas (P0-04)
-- ---------------------------------------------------------------------------
ALTER TABLE categoria ADD COLUMN clave_base text;
UPDATE categoria SET clave_base = nombre_normalizado WHERE es_base;
ALTER TABLE categoria ADD CONSTRAINT categoria_clave_base_ck CHECK (es_base = (clave_base IS NOT NULL));
ALTER TABLE categoria ADD CONSTRAINT categoria_clave_base_unica UNIQUE (perfil_id, clave_base);

CREATE FUNCTION sif.trg_categoria_clave_fija() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'La clave de una categoría base no cambia' USING ERRCODE = 'SIFK3';
END
$$;

CREATE TRIGGER trg_categoria_clave_fija
  BEFORE UPDATE ON categoria
  FOR EACH ROW WHEN ((OLD.clave_base, OLD.es_base) IS DISTINCT FROM (NEW.clave_base, NEW.es_base))
  EXECUTE FUNCTION sif.trg_categoria_clave_fija();

-- Igual que en 0002, más la clave.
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
    ('Reembolsos',                 true,  false, false),
    ('Contracargos',               true,  false, false),
    ('Liquidación entre miembros', false, false, true),
    ('Otro',                       true,  true,  true)
  ) AS b(nombre, ing, gas, tra)
$$;

-- Igual que en 0006, salvo que P0-04 busca la categoría por su clave y no por su nombre.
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
      IF abs(NEW.monto_destino - esperado) > 0.0001 THEN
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

  RETURN NEW;
END
$$;
