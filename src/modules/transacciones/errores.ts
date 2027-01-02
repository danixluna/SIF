/**
 * Traduce los rechazos de la base de datos (SQLSTATE propios, ver db/migrations/0006, 0009, 0013, 0014 y 0015) a mensajes
 * para la persona, con el Id de la transacción a la que se enlaza cuando la base lo da.
 */
const MENSAJES: Record<string, string> = {
  SIFA0: "Los saldos solo cambian al confirmar transacciones. Para fijar un saldo inicial o cuadrar, registra un Ajuste.",
  SIFA1: "Esa transferencia deja en negativo el disponible de la cuenta.",
  SIFA2: "Ese retiro deja la meta con un acumulado negativo.",
  SIFA3: "Esa transacción ya no está Planeada.",
  SIFC1: "Solo se corrige una transacción Confirmada que no sea una reversión.",
  SIFC2: "Antes de corregir, la transacción original debe estar revertida por completo.",
  SIFC3: "El movimiento correcto debe ser de la misma ocurrencia que la original, y la original debe estar revertida por completo.",
  SIFC4: "La original no viene de un servicio, concepto o recibo; el movimiento correcto tampoco.",
  SIFC5: "Esa transacción ya tiene un movimiento correcto. Para corregir otra vez, corrige ese movimiento.",
  SIFC6: "Un Ajuste solo se corrige con otro Ajuste, y un ingreso, gasto o transferencia no se corrige con un Ajuste.",
  SIFC7: "A qué transacción corrige un movimiento no se cambia después de registrarlo.",
  SIFI1: "Una transacción anulada ya no se modifica.",
  SIFI2: "Una transacción Confirmada no se anula: se revierte.",
  SIFI3: "Una transacción Confirmada no se edita: se revierte y se registra el movimiento correcto.",
  SIFI6: "Solo se borra un movimiento planeado. Uno confirmado se deshace.",
  SIFI5: "El reparto y las cuentas por cobrar de una transacción Confirmada no cambian.",
  SIFO1: "Ese pago ya se generó para esa fecha.",
  SIFR1: "Solo se revierte una transacción Confirmada.",
  SIFR2: "Una reversión no se revierte. Si fue un error, registra un movimiento igual al original.",
  SIFR3: "La reversión es mayor que lo que queda por revertir.",
  SIFR4: "Una reversión devuelve el dinero por el mismo camino, en sentido contrario.",
  SIFR5: "Lo que baja cada parte debe sumar lo devuelto, y ninguna puede quedar en negativo.",
  SIFT1: "Una transferencia entre monedas distintas necesita el monto que llegó y el tipo de cambio.",
  SIFT2: "El monto que llegó no corresponde al monto enviado y el tipo de cambio.",
  SIFT3: "Esa categoría no aplica a este tipo de movimiento.",
  SIFT4: "Esa categoría no se puede usar con ese producto. A una deuda solo llegan cashback, reembolsos o contracargos, y de una inversión solo salen comisiones.",
  SIFT5: "El recibo no es de esa nómina.",
  SIFT6: "Ese producto está inactivo. Reactívalo antes de registrar movimientos.",
  SIFT7: "Esa tarjeta está inactiva. Elige otra o reactívala.",
  SIFT8: "Esa tarjeta no carga a ese producto. Elige una que sí, o déjala vacía.",
  SIFX4: "El cobro es mayor que lo que falta cobrar.",
  SIFX5: "Ahí ya no hay nada pendiente de cobro.",
  SIFX6: "El cobro debe entrar a una cuenta de la misma moneda que el gasto.",
  SIFX7: "Lo que se dio por perdido ya no cambia.",
  SIFX8: "Lo que te deben no puede sumar más que el gasto.",
};

export interface RechazoSif {
  codigo: string;
  mensaje: string;
  /** Mensaje técnico de la base, con el detalle (por ejemplo, cuánto falta por revertir). */
  detalle: string;
  /** Transacción a la que se enlaza el rechazo, si la base la dio. */
  transaccionEnlazada?: string;
}

export function traducirError(error: unknown): RechazoSif | null {
  // Drizzle envuelve el error del controlador en `cause`.
  const e = ((error as { cause?: unknown })?.cause ?? error) as { code?: string; message?: string; detail?: string };
  if (!e?.code || !MENSAJES[e.code]) return null;
  const enlace = /transaccion(?:_original|_existente)?=([0-9a-f-]{36})/.exec(e.detail ?? "");
  return {
    codigo: e.code,
    mensaje: MENSAJES[e.code],
    detalle: e.message ?? "",
    transaccionEnlazada: enlace?.[1],
  };
}
