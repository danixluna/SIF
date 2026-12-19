# 0005 · Migraciones y despliegues

**Estado:** Propuesta.

## Contexto

Stack del Plan v0.8 (3.1): Next.js en Vercel y Supabase. El dueño del producto ya tiene un dominio y hosting contratados con IONOS (19-dic-2026); no se sabe todavía si el hosting es web compartido o un servidor virtual (VPS).

## Migraciones

- Archivos `db/migrations/NNNN_nombre.sql`, numerados y en orden (ADR 0002).
- `npm run db:migrate` (`scripts/migrate.ts`) aplica las pendientes, cada una en su propia transacción, y las registra en `migraciones.aplicada` con el hash del archivo. **Una migración aplicada no se edita**: si el hash cambia, el comando falla. El cambio va en una migración nueva.
- Mientras nada esté aplicado en un ambiente real (Sprint 0), las migraciones todavía se pueden reescribir.
- `db/test/supabase-shim.sql` solo se aplica fuera de Supabase (`--shim`).
- En producción las migraciones se aplican con un flujo manual de GitHub Actions (`workflow_dispatch`) con la cadena de conexión directa como secreto, **antes** de desplegar el código que las usa, y después de un respaldo (ADR 0004). Ese flujo se agrega cuando exista el proyecto de Supabase.

## Despliegue de la aplicación (propuesta)

- **Vercel** para Next.js: una vista previa por cada PR y producción desde `main`.
- **Dominio de IONOS apuntando por DNS** a Vercel, por ejemplo un subdominio `sif.<tu-dominio>` con un registro CNAME. El dominio se queda en IONOS; no se transfiere.
- Las variables `NEXT_PUBLIC_SUPABASE_URL` y `NEXT_PUBLIC_SUPABASE_ANON_KEY` van en Vercel; `SUPABASE_SERVICE_ROLE_KEY` y `DATABASE_URL` solo en el servidor, nunca con prefijo `NEXT_PUBLIC_`.

### Alternativa: IONOS

- Un hosting web compartido de IONOS por lo general solo sirve sitios estáticos o PHP, así que no corre el servidor de Next.js.
- Si el plan es un **VPS**, la aplicación puede correr ahí (Node 22 o un contenedor con `next start`), con el costo de administrar el servidor, los certificados y las actualizaciones. Supabase seguiría como base de datos.

## Consecuencias

- Se elige cuando se conozca el tipo de hosting de IONOS. No se cambia nada en IONOS ni en el DNS hasta entonces.
