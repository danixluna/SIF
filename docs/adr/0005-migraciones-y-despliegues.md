# 0005 · Migraciones y despliegues

**Estado:** Aceptada (1-ene-2027) en lo que toca al despliegue: Vercel, con el subdominio provisional `sif.alunar.mx`.

## Contexto

Stack del Plan v0.8 (3.1): Next.js en Vercel y Supabase. El dueño del producto ya tiene un dominio y hosting contratados con IONOS (19-dic-2026). El 1-ene-2027 confirmó que el plan es **hosting web**, no un servidor virtual (VPS).

## Migraciones

- Archivos `db/migrations/NNNN_nombre.sql`, numerados y en orden (ADR 0002).
- `npm run db:migrate` (`scripts/migrate.ts`) aplica las pendientes, cada una en su propia transacción, y las registra en `migraciones.aplicada` con el hash del archivo. **Una migración aplicada no se edita**: si el hash cambia, el comando falla. El cambio va en una migración nueva.
- Mientras nada esté aplicado en un ambiente real (Sprint 0), las migraciones todavía se pueden reescribir.
- `db/test/supabase-shim.sql` solo se aplica fuera de Supabase (`--shim`).
- En producción las migraciones se aplican con el flujo manual **Migrar Supabase** (`.github/workflows/migrar-supabase.yml`), con la cadena del Session pooler como secreto `SUPABASE_DATABASE_URL`, **antes** de desplegar el código que las usa y después de un respaldo (ADR 0004).

## Despliegue de la aplicación

- **Vercel** para Next.js: una vista previa por cada PR y producción desde `main`. El plan Hobby (gratuito) alcanza para un hogar.
- **`sif.alunar.mx`** apunta a Vercel con un registro CNAME en IONOS. El dominio y sus servidores DNS se quedan en IONOS, así que el sitio y el correo de `alunar.mx` no cambian.
- **El nombre es provisional**, mientras se define el definitivo. El dominio no se escribe en el código: vive en Vercel, en IONOS y en la Site URL de Supabase, y cambiarlo no requiere programar.
- Las variables `NEXT_PUBLIC_SUPABASE_URL` y `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` van en Vercel, **solo en Production**: hay un único proyecto de Supabase, con datos reales, y las vistas previas no deben escribir en él. `DATABASE_URL` (Transaction pooler) hace falta desde el Sprint 1, también solo en Production y solo en el servidor. La llave secreta no se carga mientras la aplicación no la use. Ninguna de las dos lleva el prefijo `NEXT_PUBLIC_`.
- **Node 22** (`engines` en `package.json`), la misma versión que prueba la CI. Con `>=22`, Vercel usaría la más nueva que ofrezca.

Pasos: `docs/publicar-en-vercel.md`.

### Alternativa descartada: IONOS

- Un hosting web compartido de IONOS por lo general solo sirve sitios estáticos o PHP, así que no corre el servidor de Next.js.
- Con un **VPS** la aplicación podría correr ahí (Node 22 o un contenedor con `next start`), con el costo de administrar el servidor, los certificados y las actualizaciones. El plan contratado no lo es.

## Consecuencias

- Las vistas previas sirven para revisar que la aplicación construya y abra, no para probar con sesión. Si hace falta, se crea un segundo proyecto de Supabase para pruebas.
- Si el repositorio pasa a ser privado, el plan Hobby solo publica commits cuyo autor sea el dueño de la cuenta de Vercel; habría que revisar quién firma los commits.
