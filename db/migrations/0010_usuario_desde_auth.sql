-- 0010 · Usuario desde Supabase Auth (RT-01)
-- Cada usuario de Supabase Auth (auth.users) tiene su fila en usuario con el mismo Id, creada en el mismo
-- momento que la cuenta. El perfil financiero y sus miembros se crean después, en EP-1 (Sprint 1).
-- Ver docs/adr/0009-inicio-de-sesion.md.

CREATE FUNCTION sif.crear_usuario_desde_auth() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  INSERT INTO usuario (id, nombre_usuario, nombre_para_mostrar)
  VALUES (NEW.id,
          COALESCE(NULLIF(NEW.raw_user_meta_data ->> 'nombre_usuario', ''), split_part(COALESCE(NEW.email, NEW.id::text), '@', 1)),
          NULLIF(NEW.raw_user_meta_data ->> 'nombre_para_mostrar', ''))
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END
$$;

REVOKE EXECUTE ON FUNCTION sif.crear_usuario_desde_auth() FROM PUBLIC, authenticated;

CREATE TRIGGER trg_usuario_desde_auth
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION sif.crear_usuario_desde_auth();
