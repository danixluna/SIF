# 0001 · Proveedor de PostgreSQL: Supabase

**Estado:** Aceptada por el dueño del producto el 19-dic-2026.

## Contexto

El modelo relacional (`ModeloRelacional_v0.14.md`) necesita PostgreSQL 15 o superior: columnas generadas, índices únicos parciales, `NULLS NOT DISTINCT` (índice de categorías), `EXCLUDE USING gist` (cortes y estados de cuenta sin traslape), triggers en PL/pgSQL y seguridad por fila (RLS). El Plan v0.8 (2.3) dejaba abierto Supabase o Neon. La autenticación prevista es Supabase Auth (RT-01: un usuario por perfil).

## Decisión

Supabase como proveedor de PostgreSQL y de autenticación.

## Motivo

- Base de datos, inicio de sesión y almacenamiento de archivos en un solo servicio, con plan gratuito suficiente para el MVP.
- La RLS se integra con la sesión: `auth.uid()` sale del JWT de Supabase Auth y las políticas lo usan directamente (ADR 0006).
- PostgreSQL completo, con extensiones como `btree_gist`.

Neon tenía a favor las ramas de base de datos por PR, pero obligaba a sumar un proveedor de autenticación y otro de archivos.

## Consecuencias

- Las migraciones usan las piezas que Supabase ya trae: los roles `anon`, `authenticated` y `service_role`, el esquema `auth` y `auth.uid()`. Para probar en un PostgreSQL normal, `db/test/supabase-shim.sql` las imita (ADR 0007).
- `usuario.id` es el Id de `auth.users`.
- La versión mínima es PostgreSQL 15; la CI prueba en 15 y 17.
- Crear el proyecto de Supabase (región, plan, llaves) queda para el dueño del producto; nada del repositorio guarda llaves.
