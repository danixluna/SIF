# 0007 · Pruebas contra un PostgreSQL real

**Estado:** Propuesta. Aplicada en `tests/db` y en la CI.

## Contexto

Las reglas más delicadas del modelo están en la base de datos: la corrección con reversión total exacta a 4 decimales (I-1), el bloqueo `FOR UPDATE` entre reversiones y correcciones, los índices parciales de ocurrencias, las FK compuestas y la RLS. Una base simulada no ejecuta triggers ni bloqueos, así que esas pruebas no dirían nada.

## Decisión

- **Vitest** contra un **PostgreSQL real**. Antes de la corrida, `tests/db/preparar.ts` crea una base nueva, aplica `db/test/supabase-shim.sql` (roles, `auth.users`, `auth.uid()`) y todas las migraciones; al terminar la borra.
- Las pruebas de RLS cambian al rol `authenticated` con el `sub` del JWT, igual que una petición real a Supabase.
- La concurrencia se prueba con dos conexiones (CP-86, caso 4).
- **CI en GitHub Actions** con el servicio `postgres` en las versiones 15 (mínima del modelo) y 17 (la de Supabase hoy), más tipos, build de Next.js y la revisión de que el esquema de Drizzle está al día.
- Los escenarios CP y PM se escriben como pruebas con su número en el título. CP-80, CP-83, CP-85, CP-86 y CP-87 son de regresión obligatoria en cada cambio del esquema de `Transaccion`.
- Las pruebas de flujo de pantallas usarán **Playwright** cuando haya pantallas (Sprint 1).

## Consecuencias

- Correr las pruebas en local necesita un PostgreSQL 15+ (por ejemplo con Docker o Postgres.app) y `DATABASE_URL` con permiso para crear bases.
- Las pruebas no usan Supabase en la nube ni llaves.
