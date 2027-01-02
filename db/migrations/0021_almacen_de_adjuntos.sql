-- 0021 · Almacén de los archivos adjuntos (EP-10 HU-13, ADR 0003)
-- Un bucket privado de Supabase Storage y la política que deja a cada persona solo lo de sus perfiles (X-02). La tabla `adjunto` ya existía
-- (0005). La ruta es {perfil_id}/{transaccion_id}/{adjunto_id}-{nombre}. En un PostgreSQL sin el esquema storage no hace nada.
DO $migracion$
BEGIN
  IF to_regclass('storage.buckets') IS NULL OR to_regclass('storage.objects') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  VALUES ('adjuntos', 'adjuntos', false, 10485760, ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/heic', 'image/heif', 'image/webp'])
  ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;
  -- El texto de la ruta se compara como texto: una carpeta que no es un Id no debe fallar, solo no coincidir.
  EXECUTE $politica$
    CREATE POLICY adjuntos_del_perfil ON storage.objects FOR ALL TO authenticated
      USING (bucket_id = 'adjuntos' AND (storage.foldername(name))[1] IN (SELECT p.id::text FROM public.perfil_financiero p WHERE p.usuario_id = (SELECT auth.uid())))
      WITH CHECK (bucket_id = 'adjuntos' AND (storage.foldername(name))[1] IN (SELECT p.id::text FROM public.perfil_financiero p WHERE p.usuario_id = (SELECT auth.uid())))
  $politica$;
EXCEPTION WHEN insufficient_privilege THEN
  -- Lo demás de SIF no depende de esto. Se puede crear a mano en Supabase (docs/configurar-supabase.md).
  RAISE WARNING 'No hubo permiso para preparar el almacén de adjuntos: %', SQLERRM;
END
$migracion$;
