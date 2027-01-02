# SIF · guía para sesiones de IA

SIF (Sistema de Información Financiera Personal) es una app de finanzas personales para un hogar: perfiles con miembros, cuentas, deudas, transacciones, presupuesto y finanzas compartidas. Todo el proyecto (código, comentarios, documentos y mensajes) va en **español de México**.

## Dónde está la verdad

- **Diseño funcional:** en Dropbox, `/SIF/Docs`. Versiones vigentes y lo que el esquema resolvió por su cuenta: `docs/dominio/README.md`. Las reglas tienen claves (D2, X-02, I-1, CP-86…); cítalas en comentarios y PR.
- **Documentos:** nunca se borran ni se sobrescriben. Una versión nueva es un archivo nuevo. Revisa la numeración antes de crear una.
- **Decisiones técnicas:** `docs/adr/`.
- **Esquema:** `db/migrations/*.sql` (escrito a mano, fiel a `ModeloRelacional_v0.19.md`). `src/db/generado/schema.ts` se genera; no se edita.

## Comandos

```bash
npm ci
DATABASE_URL=postgres://... npm run db:migrate -- --shim   # PostgreSQL sin Supabase: aplica el shim y las migraciones
npm run db:seed                                          # catálogo de instituciones
npm run db:pull                                          # regenera src/db/generado/schema.ts
DATABASE_URL=postgres://.../postgres npm test            # crea su propia base y corre las pruebas
DATABASE_URL=postgres://.../postgres npm run test:e2e    # pantallas con Playwright, sin Supabase (tests/e2e/preparar.ts)
npm run typecheck && npm run build
```

## Reglas que no se rompen

- **Dinero:** `NUMERIC(19,4)`; porcentajes `NUMERIC(5,2)`; tipo de cambio `NUMERIC(18,6)`. Nunca `number` de JavaScript para calcular montos: viajan como texto y se calculan en SQL o con aritmética decimal. Redondeo mitad hacia arriba solo al convertir o repartir (RT-04, P-11, S-2).
- **Fechas:** técnicas en UTC (`timestamptz`); de negocio `date` en hora de America/Mexico_City.
- **Aislamiento por perfil (X-02):** toda tabla nueva con datos del usuario lleva `perfil_id`, `UNIQUE (perfil_id, id)`, FK compuestas `(perfil_id, x_id) → x (perfil_id, id)`, política RLS y el trigger `trg_bitacora`. CP-80 (`tests/db/cp80-aislamiento.test.ts` y `cp80-filas.test.ts`) falla si falta algo: la tabla nueva necesita su fila en `tests/db/mundo.ts` y cada FK su caso en `cp80-filas.test.ts`; no amplíes sus listas cerradas sin una decisión del dueño del producto.
- **Saldos (D2):** los mueve la base al confirmar (`trg_transaccion_aplicar` → `sif.aplicar_transaccion`, con la regla de `sif.deltas_transaccion`); un trigger rechaza cualquier otra escritura. Desde TypeScript se usa `src/modules/transacciones/confirmarTransaccion.ts`. Un producto nace con saldo 0 y el inicial es un Ajuste. Una transacción Confirmada no cambia: se revierte y se corrige (P-02, I-1, I-2) con `src/modules/transacciones/correcciones.ts`. Ver `docs/adr/0008-confirmar-transaccion.md`.
- **Deudas (0017):** un Ajuste con la deuda como destino sube lo que se debe y como origen lo baja (RT-02); una compra sale de ella y un pago llega a ella. Los estados de cuenta, el mínimo, los avisos y el pago sugerido los calcula la base (`sif.generar_estados_cuenta`, `sif.pago_sugerido`…); desde TypeScript, `src/modules/deudas/`. Un estado de cuenta se recalcula con cada ajuste, corrección o cambio de la fecha de corte (`sif.recalcular_estados_cuenta`, `sif.rehacer_estados_cuenta`, 0020); en uno Confirmado, lo que dijo el banco nunca cambia (U-2, U-3). A una deuda solo llega un Ingreso de Cashback, Reembolsos o Contracargos (0018); la pantalla ofrece lo que la base acepta con `aceptaCategoria`. Se archiva solo en ceros (`Inactivo`, T-3).
- **Compras a meses y cortes (0019):** una compra a meses es un solo Gasto por el total con su plan en `compra_meses` (`src/modules/deudas/comprasMeses.ts`); sus mensualidades no son movimientos. Las fechas de una tarjeta salen de `sif.corte_siguiente`, `sif.corte_anterior` y `sif.limite_de_corte`, nunca de `dia_corte` directo, porque el ciclo puede ser por días (T-2). El saldo de un día pasado para un corte o un cuadre es `sif.saldo_corregido_al`, sin los errores ya corregidos (T-5).
- **Movimientos planeados (0020):** se anotan con `registrarMovimiento({ planeado: true })` y cambian con `src/modules/transacciones/planeadas.ts`. No mueven saldos hasta confirmarse, y solo una Planeada se borra (`SIFI6`).
- **Servicios (0020):** sus fechas salen de `sif.proximos_pagos` y `sif.ocurrencia`, siempre contadas desde la primera (RT-05). Un gasto se liga con `leerVinculo` (`src/modules/servicios/vinculo.ts`), que hereda la necesidad; la base impide repetir un pago (`SIFO1`). Su importe va en `servicio.moneda` (U-8, 0022), no en la de la cuenta: un pago desde otra moneda lleva lo que salió y, planeado, un estimado (`estimarEnOtra`). Si `fecha_pago_hecha`, su `fecha_pago` es la del último pago y ya no se propone (U-9, 0023).
- **Metas (0024):** `monto_acumulado` es como un saldo: solo lo mueve la base, en la moneda de la meta (W-1). El vínculo se lee con `leerMeta` y se hereda con `conservarMeta` (`src/modules/metas/vinculo.ts`), que deduce si suma o resta. Su renglón del presupuesto lo pone y lo quita `sif.sincronizar_metas`; nunca se edita desde el presupuesto.
- **Presupuesto (0024):** lo esperado, lo real y a qué renglón va cada movimiento salen de `sif.esperado_concepto` y `sif.movimientos_presupuesto` (W-3 a W-6), en pesos; no se suman en TypeScript ni en otra consulta. Las fechas de un mes, de `sif.ocurrencias_mes`. Un mes Cerrado no cambia: ni sus renglones ni los movimientos ligados a ellos. Módulo: `src/modules/presupuesto/`.
- **Archivos (0021, ADR 0003):** el navegador los sube directo a Storage con un permiso de un uso; la fila se guarda después con lo que dice el almacén (`src/lib/almacen.ts`, `src/modules/adjuntos/`). Nunca se usa la llave secreta.
- **Signos en la lista (U-1):** solo los pone `<Importe>` (`movimientos/importe.tsx`): un gasto −, un ingreso +, una transferencia sin signo, y un ajuste − si deja al hogar con menos.
- **Reparto (0016):** uno predeterminado por perfil, sin fechas (`regla_reparto.predeterminada`); cada Compartido confirmado guarda el suyo en `transaccion_reparto`. Nunca se calcula una parte con el predeterminado para algo ya registrado.
- **Migraciones:** una aplicada no se edita; el cambio va en una migración nueva. Después: `db:migrate`, `db:pull`, pruebas.
- **Regresión:** cualquier cambio del esquema de `transaccion` corre CP-80, CP-83, CP-85, CP-86 y CP-87.
- **Montos en pantalla:** se leen con `leerMonto` y se muestran con `formatearMonto` (`src/lib/dinero.ts`) o `<Monto>`; saldos y partes salen de `vw_producto_saldo` y `vw_producto_parte`; de quién es cada movimiento, de `vw_transaccion_parte_miembro`.
- **Errores:** los triggers rechazan con un SQLSTATE propio (`SIFC2`, `SIFR3`…) y en `DETAIL` el Id enlazado. Lista en el encabezado de `db/migrations/0006_transaccion_triggers.sql` (más `SIFA*` de saldos en `0009`); en `0011`, `SIFU*`, `SIFM*` y `SIFK3`; en `0013`, `SIFP7` a `SIFPA`, `SIFT6`, `SIFT7` y `SIFN1`; en `0014`, `SIFT8` y `SIFX4` a `SIFX8`; en `0015`, `SIFR4` y `SIFR5` (`0017` y `0018` no agregan ninguno); en `0019`, `SIFQ1`; en `0020`, `SIFI6`; en `0024`, `SIFM3` a `SIFM6` y `SIFV1` a `SIFV4`; los mensajes para la persona, en el `errores.ts` de cada módulo. Un rechazo de la aplicación es un `ErrorSif` (`src/lib/errores.ts`).
- **Sesión (ADR 0009):** todo lo que el servidor hace a nombre de una persona con Drizzle va dentro de `comoUsuario(db, usuarioId, …)` (`src/db/sesion.ts`), con el `usuarioId` de `supabase.auth.getUser()`. Sin eso la conexión ignora la RLS.
- **Pantallas:** las páginas y acciones usan `conPerfil` o `conUsuario` (`src/lib/sesion.ts`), que ya pasan por `comoUsuario`. Los formularios usan `<Formulario>` con una acción que devuelve `intentar(…)`. Para elegir o crear una contraparte, `<SelectorContraparte>` con `leerContraparte` y `resolverContraparte`. Componentes de shadcn/ui en `src/components/ui`.
- **Secretos:** nunca en el repositorio (es público). `SUPABASE_SERVICE_ROLE_KEY` y `DATABASE_URL` solo en el servidor.
- **Fase 2 fuera del MVP:** API de indicadores, Banxico, importación de estados de cuenta, asistente IA (X-3, D6).

## Estructura

```
db/migrations/   esquema (SQL)          db/seed/   catálogos globales      db/test/   shim de Supabase
docs/adr/        decisiones técnicas    docs/dominio/   versiones vigentes y puntos por confirmar
scripts/         migrar, sembrar, ajustar el esquema de Drizzle
src/app/         Next.js (App Router)   src/db/   cliente, sesión y esquema generado de Drizzle
src/lib/         Supabase (servidor y proxy), rutas        src/proxy.ts   sesión en cada petición
src/modules/     un módulo por épica (Plan v0.11, 3.2); hoy usuario/, perfil-miembros/, reparto/, transacciones/, contrapartes/, productos/, tarjetas/, deudas/, servicios/, metas/, presupuesto/, etiquetas/ y adjuntos/
tests/db/        reglas del esquema contra PostgreSQL real    tests/modulos/   módulos con Drizzle    tests/e2e/   pantallas
```
