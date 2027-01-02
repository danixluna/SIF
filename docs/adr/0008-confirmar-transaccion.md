# 0008 · confirmarTransaccion: los saldos se mueven en la base de datos

**Estado:** Propuesta. Aplicada en `db/migrations/0009_confirmar_transaccion.sql` y `src/modules/transacciones`.

## Contexto

D2 pide que confirmar una transacción (incluida una reversión) y actualizar los saldos (`Cuenta`, `Apartado`, `Inversion`, `Deuda`, `MetaFinanciera.MontoAcumulado`, `CuentaPorCobrar.Estado`) ocurra en una sola transacción de base de datos, en una función de servicio única, y que ningún otro código escriba esos campos. También pide un proceso que recalcule cada saldo desde sus transacciones y reporte diferencias.

## Decisión

- **Los saldos se mueven en PostgreSQL.** Cuando una transacción queda Confirmada (alta directa o Planeada → Confirmada), el trigger `trg_transaccion_aplicar` llama a `sif.aplicar_transaccion()` dentro del mismo INSERT o UPDATE. Si algo falla, no queda nada a medias.
- **Una sola regla para mover y para auditar:** `sif.deltas_transaccion()` dice cuánto cambia cada saldo. La usan `sif.aplicar_transaccion()` y `sif.recalcular_saldos()`, que reporta diferencias sin corregirlas.
- **Guardia:** un trigger rechaza cualquier escritura de saldos fuera de `sif.aplicar_transaccion()` (SQLSTATE `SIFA0`). Un producto nace con saldo 0 y el saldo inicial es un Ajuste.
- **Servicio en TypeScript** (`src/modules/transacciones/confirmarTransaccion.ts`): `registrarTransaccion` inserta la transacción y sus filas hijas (reparto, cuentas por cobrar) en una sola transacción de base de datos; `confirmarPlaneada` y `recalcularSaldos` llaman a las funciones de la base. `traducirError` convierte los SQLSTATE en mensajes para la persona.

## Motivo

- Atomicidad real: no depende de que cada llamada del código recuerde abrir una transacción.
- Los montos se calculan en `NUMERIC(19,4)`, nunca en `number` de JavaScript.
- La regla "nadie más escribe saldos" la hace cumplir la base, no una convención.

## Qué hace hoy

| Regla | Cómo |
|---|---|
| Cuentas, apartados (D3), inversiones, deudas | + entra, − sale; en una deuda al revés. Un apartado mueve también su cuenta padre, así una transferencia entre una cuenta y sus apartados no cambia la cuenta |
| Saldo inicial | Ajuste; en una deuda, con la deuda como origen |
| SoloReferencia (P-03) | No mueve nada |
| Deuda Activa/Liquidada (P-04) | Según `saldo_pendiente` |
| Disponible de la cuenta padre (P-10) | Una transferencia a un apartado que lo deje negativo se rechaza |
| Inversión (P1-13, I-2) | Compra suma capital; venta resta en proporción; un Ajuste que no es reversión fija la fecha de valuación |
| Metas (A-4) | Aportación suma, retiro resta, no queda negativa; una reversión invierte el sentido de la original |
| Ocurrencia vigente (X-01) | Al completar la reversión total, la original deja de ser vigente |
| Cuentas por cobrar (A-2, D6) | Cada cobro, reversión de cobro o ajuste recalcula el estado |
| Corte asignado (P-13e) | Con liquidación activa, el corte de la FechaReal si está Abierto; si no, el Abierto |

## Revertir y corregir (EP-10 HU-10 y HU-12)

`src/modules/transacciones/correcciones.ts` arma las filas: la reversión y, al corregir, el movimiento correcto ligado a la original, en la misma transacción de base de datos. El reparto según `ModoRepartoReversion` se calcula en `devolucion.ts`, que también usa la pantalla para mostrarlo antes de guardar. La base cuida el tope, la reversión total antes de corregir (0006), que la reversión invierta los productos y que el reparto cuadre (0015).

## Lo que llega con su sprint

Filas de `CorteObligacion` (Sprint 6), recálculo del estado de cuenta de tarjeta y `Reaviso` (Sprint 3). Cada uno se agrega en `sif.aplicar_transaccion()` con sus pruebas.

## Consecuencias

- El recálculo no revisa el capital invertido, que depende del orden de compras y ventas.
- Una sesión de PostgreSQL con acceso directo podría activar la guardia a mano (`sif.aplicando_saldos`); por PostgREST no se puede. El recálculo lo detectaría.
