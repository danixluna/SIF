# 0002 · ORM: Drizzle, con migraciones escritas en SQL

**Estado:** Aceptada por el dueño del producto el 19-dic-2026 (Drizzle). La forma de usarlo es propuesta.

## Contexto

El Plan v0.8 (2.3) dejaba abierto Drizzle o Prisma. Buena parte de las reglas del modelo vive en la base de datos: más de 30 triggers, FK compuestas con `perfil_id`, checks, índices parciales, `EXCLUDE` y políticas RLS. Ningún ORM genera bien todo eso desde su propio esquema.

## Decisión

1. **Drizzle ORM** para las consultas desde TypeScript.
2. **Las migraciones se escriben a mano en SQL** (`db/migrations/NNNN_nombre.sql`) y son la fuente de verdad del esquema.
3. El esquema de Drizzle (`src/db/generado/schema.ts`) **se genera** leyendo la base ya migrada: `npm run db:pull` (drizzle-kit pull + `scripts/ajustar-esquema.ts`). Solo trae columnas, tipos y enums; las llaves y restricciones se quedan en SQL. No se edita a mano y la CI revisa que esté al día.
4. `drizzle-kit generate` y `drizzle-kit push` no se usan.

## Motivo

- Drizzle es SQL con tipos: las consultas se leen como SQL y no esconden lo que hace la base.
- Con SQL a mano, cada regla del modelo se traduce tal cual y se puede revisar línea por línea contra `ModeloRelacional_v0.14.md`.
- `drizzle-kit pull` lee mal las FK compuestas (invierte columnas) y corta expresiones de índices; por eso el paso de ajuste deja solo columnas.

## Nombres

- El modelo usa PascalCase (`PerfilId`, `TransaccionCorregidaId`); la base usa el equivalente en snake_case (`perfil_id`, `transaccion_corregida_id`) y Drizzle lo expone en camelCase (`perfilId`).
- Los valores de los enums van sin acentos ni espacios: `InstitucionFinanciera`, `TarjetaCredito`, `FondoInversion`.
- Los triggers se llaman `trg_<tabla>_<regla>`; los que nombra el modelo conservan su nombre (`trg_transaccion_correccion`, `trg_transaccion_reversion`).

## Consecuencias

- Cambiar el esquema es: nueva migración SQL → `npm run db:migrate` → `npm run db:pull` → pruebas.
- Las relaciones de Drizzle (`relations`) se declaran en cada módulo cuando hagan falta.
