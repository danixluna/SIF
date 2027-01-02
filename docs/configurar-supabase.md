# Configurar Supabase para SIF

Pasos que hace el dueño del producto. El repositorio es público: **ninguna llave ni contraseña va en el repositorio**, solo en `.env` (local, ignorado por git) y en las variables del hosting.

## 1. Crear el proyecto

1. Entra a supabase.com con tu cuenta y crea un proyecto nuevo (el plan gratuito basta para empezar).
2. Elige la región más cercana a México que ofrezca Supabase.
3. Guarda la contraseña de la base de datos en tu gestor de contraseñas; la vas a necesitar en el paso 3.

## 2. Llaves públicas

En la configuración del proyecto (sección de API) copia:

- La URL del proyecto → `NEXT_PUBLIC_SUPABASE_URL`
- La llave pública ("publishable", `sb_publishable_…`) → `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (la `anon` anterior también sirve, como `NEXT_PUBLIC_SUPABASE_ANON_KEY`)

La llave secreta ("secret", `sb_secret_…`, antes `service_role`) ignora la RLS y da acceso completo a la base. La app no la necesita hoy. No se comparte por chat ni correo; si algún día se usa, va solo en el servidor, nunca con prefijo `NEXT_PUBLIC_`. Si se expone, se revoca y se genera otra en la sección de llaves de API.

## 3. Base de datos

Las tablas se crean con el flujo **Migrar Supabase** de GitHub Actions, sin escribir la contraseña en ningún chat ni archivo:

1. En Supabase, en la sección de conexión a la base, copia la cadena del **Session pooler** (la conexión directa solo funciona por IPv6 y GitHub Actions no lo usa) y ponle la contraseña de tu base en lugar de `[YOUR-PASSWORD]`.
2. En GitHub, en el repositorio, ve a Settings → Secrets and variables → Actions → New repository secret. Nombre: `SUPABASE_DATABASE_URL`; valor: la cadena del paso anterior.
3. En la pestaña Actions abre **Migrar Supabase**, pulsa Run workflow, elige la rama y escribe `migrar`. GitHub solo muestra un flujo manual cuando ya está en la rama principal (`main`), así que aparece después de fusionar el PR que lo trae. Aplica las migraciones pendientes y el catálogo de instituciones.
4. Si la base ya tiene datos, haz un respaldo antes (ADR 0004). Correrlo dos veces no repite nada: cada migración se aplica una sola vez.

En local también se puede, con la misma cadena en `DATABASE_URL` de tu `.env`: `npm run db:migrate` y `npm run db:seed`, **sin** `--shim` (Supabase ya trae lo que el shim imita).

## 4. Inicio de sesión

En la sección de autenticación:

1. Deja activo el proveedor de correo (Email).
2. Crea tu usuario en la lista de usuarios ("Add user"), con tu correo y una contraseña, marcado como confirmado. La migración `0010` le crea su fila en `usuario`.
3. Desactiva el registro de usuarios nuevos ("Allow new users to sign up"), para que nadie más pueda crear cuentas.
4. En la configuración de URL pon como Site URL `http://localhost:3000` mientras pruebas en local; al publicar, cámbiala por `https://sif.alunar.mx` ([Publicar en Vercel](publicar-en-vercel.md), paso 4).

## 5. Probar en local

```bash
cp .env.example .env   # llena NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY y DATABASE_URL
npm run dev
```

Abre `http://localhost:3000`: te manda a `/entrar`. Con tu correo y contraseña entras y ves "Todavía no tienes perfil financiero"; el perfil llega con EP-1 en el Sprint 1.

## 6. Publicar

Sigue [Publicar SIF en Vercel](publicar-en-vercel.md).

## 7. Archivos adjuntos

La migración `0021` crea el bucket privado `adjuntos` y su política. Para comprobarlo, abre Storage en Supabase: debe aparecer `adjuntos`, marcado como privado. Solo si no está, o si **Migrar Supabase** mostró el aviso "No hubo permiso para preparar el almacén de adjuntos":

1. En Storage crea un bucket con el nombre `adjuntos`, **sin** marcarlo como público, con límite de 10 MB y estos tipos: `application/pdf, image/jpeg, image/png, image/heic, image/heif, image/webp`.
2. En las políticas de Storage, agrega a `adjuntos` una política para todas las operaciones (SELECT, INSERT, UPDATE y DELETE), con el rol `authenticated` y esta condición, tanto en USING como en WITH CHECK:

```sql
bucket_id = 'adjuntos' AND (storage.foldername(name))[1] IN (SELECT p.id::text FROM public.perfil_financiero p WHERE p.usuario_id = (SELECT auth.uid()))
```
