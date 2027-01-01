# Documentos del dominio

Los documentos de análisis de SIF viven en Dropbox, en `/SIF/Docs`; las auditorías y sus validaciones, en `/SIF/Docs/auditoria`. **No se copian a este repositorio**, que es público. Nunca se borran ni se sobrescriben: cada cambio es una versión nueva en un archivo nuevo.

## Versiones vigentes (19-dic-2026)

Tabla 1.1 del Plan de Desarrollo v0.8.

| Documento | Versión vigente |
|---|---|
| Modelo de dominio | `Domain_v0.22.md` |
| Modelo relacional | `ModeloRelacional_v0.14.md` |
| Historias de usuario | `SIF_Historias_Usuario_MVP_v0.11.md` (112 HU, 12 épicas) |
| Épicas | `SIF_Epicas_MVP_v0.8.md` |
| Escenarios de prueba | `SIF_Escenarios_Prueba_v0.8.md` (CP-01 a CP-87, PM-01 a PM-08) |
| Matriz de trazabilidad | `SIF_Matriz_Trazabilidad_v0.7.md` |
| Plan de desarrollo | `Plan_Desarrollo_v0.8.md` |
| Auditoría integral pre-desarrollo | `auditoria/Auditoria_SIF_Integral_2026-12-19.md` |

Antes de trabajar, revisa en Dropbox si hay una versión más nueva que las de esta tabla.

## Cómo se tradujo el Modelo v0.14 a SQL

`db/migrations` sigue `ModeloRelacional_v0.14.md` tabla por tabla. Convenciones en `docs/adr/0002-orm-drizzle.md` (nombres) y `docs/adr/0006-rls-aislamiento-perfil.md` (aislamiento).

### Puntos por confirmar con el dueño del producto

Decisiones que el modelo no fija y que el esquema resolvió de una forma razonable; se pueden cambiar con una migración nueva.

1. **Reversión de una transferencia entre monedas.** El Domain dice que se devuelve con origen y destino invertidos, y el Modelo suma el `MontoReal` de las reversiones contra el `MontoReal` de la original. En una transferencia invertida, el `MontoReal` va en otra moneda. El esquema cuenta cada reversión por moneda: lo que está en la moneda del origen de la original cuenta contra `MontoReal` y lo demás contra `MontoDestino` (`sif.importe_revertido`). Así CP-86 fila p da el resultado esperado.
2. **Catálogos sin valores en el Domain:** `MetodoPago` (Servicio y Nómina), `Liquidez` y `NivelRiesgo` (Inversión) y `Prioridad` de Concepto Presupuestal quedan como texto libre hasta definir sus valores.
3. **Estado de una deuda:** `Producto.Estado` usa `Activo` para "Activa" y `Liquidada`; una deuda no puede quedar `Inactivo` (P-09).
4. **Tipo de deuda:** se guarda la hoja (`TarjetaCredito`, `Familiar`, `MSI`…); el grupo (Crédito, Préstamo personal…) se obtiene con `sif.grupo_tipo_deuda`.
5. **Reglas que dependen de una categoría base** (gasto desde una inversión solo con Comisiones; ingreso hacia una deuda solo con Reembolsos o Contracargos) identifican la categoría por `clave_base`, una columna que el modelo no tiene y que no cambia al renombrarla (migración 0011, 1-ene-2027). Así se cumple EP-1 HU-10 sin romper P0-04. Alternativa: no dejar renombrar esas tres.
6. **Servicio Compartido:** el modelo pide miembro predeterminado si el ámbito es Individual; el esquema además lo deja vacío si es Compartido.
7. **Bitácora de borrados:** el enum `Accion` no tiene "Baja"; un borrado (reemplazo de titulares, regeneración de snapshot) se registra como `Cambio` con el valor nuevo vacío.
8. **Un Ajuste que revierte una transferencia entre monedas** cubre solo el lado de su producto, así que esa transferencia no queda revertida por completo con Ajustes en una sola cuenta. La forma prevista es la transferencia invertida.

9. **Signo de un Ajuste en una deuda:** el saldo inicial de una deuda es un Ajuste con la deuda como **origen** (sube lo que se debe); con la deuda como destino, lo baja. Así una deuda se comporta igual que en un pago.
10. **Meta ligada a una transferencia entre monedas:** el acumulado usa `MontoReal`, en la moneda del origen.
11. **Capital de una inversión en una venta:** se resta `capital × monto ÷ valor` redondeado a 4 decimales; una Transferencia que entra es compra (suma capital) y un Ingreso que entra (rendimiento) no lo cambia.
12. **Nombre de usuario (EP-1 HU-01):** la cuenta se crea en Supabase (ADR 0009), así que el nombre se propone a partir del correo y se confirma al configurar el perfil; después no cambia.
13. **Cambio de Principal (EP-1 HU-06):** quien lo tenía toma el rol que deja la otra persona.
14. **Regla de reparto (EP-12 HU-01):** acepta cualquier fecha, también pasada, para registrar movimientos anteriores al alta. Una regla con la misma fecha reemplaza a la que había. Al cambiar los miembros se quitan las reglas programadas para después de hoy. Reactivar a un miembro pide regla nueva, igual que agregarlo.
15. **Reactivar una categoría** no reactiva sus subcategorías; una subcategoría no se reactiva si su padre está inactiva.

## Qué falta del Sprint 0

Ya están el esquema, `confirmarTransaccion` con el recálculo de saldos (ADR 0008), el inicio de sesión (ADR 0009), las pruebas y la CI. Para usar el inicio de sesión falta crear el proyecto de Supabase (`docs/configurar-supabase.md`). CP-80 está completo: la prueba general (`tests/db/cp80-aislamiento.test.ts`) y las pruebas fila por fila (`tests/db/cp80-filas.test.ts`). Las vistas restantes del modelo llegan con sus sprints.
