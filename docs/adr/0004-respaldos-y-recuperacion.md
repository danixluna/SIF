# 0004 · Respaldos y recuperación

**Estado:** Propuesta. Depende del plan de Supabase que se contrate.

## Contexto

SIF guarda la historia financiera completa; la bitácora y las reversiones evitan perder datos por error de captura, pero no protegen contra la pérdida del proyecto, un borrado masivo o un error de migración. Lo que incluye Supabase cambia por plan (respaldos diarios y recuperación a un punto en el tiempo son de los planes de pago); hay que confirmarlo en el plan que se contrate.

## Propuesta

1. **Respaldo lógico propio, además del de Supabase:** un flujo programado de GitHub Actions corre `pg_dump` cada día con un usuario de solo lectura y cifra el archivo antes de guardarlo fuera de Supabase. El destino (por ejemplo una carpeta privada de Dropbox) y las llaves los define el dueño del producto; el repositorio es público, así que el respaldo nunca se guarda como artefacto del repositorio.
2. **Retención:** 7 diarios, 4 semanales y 12 mensuales.
3. **Prueba de recuperación mensual:** restaurar el último respaldo en un PostgreSQL local, correr las migraciones pendientes y el proceso de recálculo de saldos (D2), y comparar contra lo guardado. Un respaldo que nunca se restauró no cuenta.
4. **Antes de cada migración en producción**, un respaldo manual.
5. Los archivos adjuntos (ADR 0003) se respaldan aparte, con la misma retención.

## Consecuencias

- Requiere un usuario de base de datos de solo lectura y secretos en GitHub (cadena de conexión y llave de cifrado), que crea el dueño del producto.
- Objetivo inicial: perder como máximo 24 horas de datos y recuperar en menos de 4 horas.
