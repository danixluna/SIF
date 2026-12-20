# 0006 · Seguridad por fila y aislamiento por perfil

**Estado:** Propuesta. Aplicada en `db/migrations/0008_rls_y_vistas.sql`.

## Contexto

Todo dato financiero pertenece a un `PerfilFinanciero` (RT-01). El modelo pide FK compuestas `(PerfilId, XId) → X (PerfilId, Id)` en todas las relaciones entre tablas con `PerfilId` (X-02, P1-09, OBS-03) y RLS "como defensa adicional". La prueba CP-80 revisa el esquema completo.

## Decisión

Tres capas, de la más fuerte a la más débil:

1. **FK compuestas con `perfil_id`.** Una fila nunca apunta a otra de otro perfil, ni siquiera desde código del servidor que ignore la RLS. Las únicas tablas sin `perfil_id` son `usuario`, `perfil_financiero` e `institucion_financiera`; las únicas FK simples permitidas apuntan a `perfil_financiero`, a `institucion_financiera` (`cuenta`, `inversion`) y a `usuario` (`bitacora_cambio.usuario_id`). CP-80 tiene esas listas cerradas.
2. **RLS** en todas las tablas: una sesión con rol `authenticated` solo ve y escribe filas cuyo `perfil_id` es de un perfil suyo (`sif.es_mi_perfil(perfil_id)`, que compara `perfil_financiero.usuario_id` con `auth.uid()`). `institucion_financiera` es de solo lectura; `bitacora_cambio` solo se lee. El rol `anon` no ve nada. Las vistas usan `security_invoker`.
3. **Código del servidor.** El navegador solo usa la llave pública (`anon`) y la sesión del usuario. `service_role` y `DATABASE_URL` (que ignoran la RLS) solo existen en el servidor: procesos diarios, migraciones y `confirmarTransaccion` cuando corre con la conexión directa.

Además:

- **Bitácora** (P-11, P2-01): un trigger `trg_bitacora` en cada tabla con `perfil_id` registra altas, cambios y borrados en `bitacora_cambio`, en la misma transacción de base de datos. El usuario es el de la sesión o, si no hay, el dueño del perfil. La bitácora solo admite inserciones.
- **Errores con causa:** cada regla rechazada por un trigger usa un SQLSTATE propio (`SIFC2`: corrección sin reversión total, `SIFR3`: tope de reversiones, etc.) y en `DETAIL` el Id de la transacción a la que se enlaza. La aplicación traduce el código a un mensaje para el usuario.

## Consecuencias

- Toda tabla nueva con datos del usuario lleva `perfil_id`, `UNIQUE (perfil_id, id)`, FK compuestas, política RLS y el trigger de bitácora; CP-80 falla si falta algo.
- Acceso de otra persona al mismo perfil (Fase 2) cambiará `sif.es_mi_perfil`, no cada política.
