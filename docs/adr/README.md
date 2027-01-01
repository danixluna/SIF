# Registros de decisión de arquitectura (ADR)

Un archivo corto por decisión: contexto, decisión, motivo y consecuencias. Los ADR 0001 a 0007 son los que pide el Plan de Desarrollo v0.8 (sección 2.3) y el hallazgo H-04 de la auditoría integral del 19-dic-2026; se cierran en el Sprint 0. El 0008 y el 0009 describen el servicio de saldos y el inicio de sesión del mismo sprint.

| # | Decisión | Estado |
|---|---|---|
| [0001](0001-proveedor-postgresql.md) | Proveedor de PostgreSQL: Supabase | Aceptada (19-dic-2026) |
| [0002](0002-orm-drizzle.md) | ORM: Drizzle, con migraciones en SQL | Aceptada (19-dic-2026) |
| [0003](0003-almacenamiento-adjuntos.md) | Almacenamiento de adjuntos: Supabase Storage privado | Propuesta |
| [0004](0004-respaldos-y-recuperacion.md) | Respaldos y recuperación | Propuesta |
| [0005](0005-migraciones-y-despliegues.md) | Migraciones y despliegues: Vercel, dominio en IONOS | Aceptada (1-ene-2027) |
| [0006](0006-rls-aislamiento-perfil.md) | Seguridad por fila y aislamiento por perfil | Propuesta |
| [0007](0007-pruebas-postgresql-real.md) | Pruebas contra un PostgreSQL real | Propuesta |
| [0008](0008-confirmar-transaccion.md) | confirmarTransaccion: los saldos se mueven en la base de datos | Propuesta |
| [0009](0009-inicio-de-sesion.md) | Inicio de sesión con Supabase Auth | Propuesta |

Una decisión **Propuesta** ya está aplicada en el código del Sprint 0, pero espera el visto bueno del dueño del producto. Si se cambia, se escribe un ADR nuevo que reemplaza al anterior; el anterior no se borra.
