import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { expect, inject } from "vitest";

export type Sql = postgres.Sql;

export function conectar(): Sql {
  return postgres(inject("urlPrueba"), { max: 4, onnotice: () => {} });
}

/** Espera que la promesa falle con el SQLSTATE indicado (p. ej. 'SIFC2' o '23503'). */
export async function rechaza(promesa: Promise<unknown>, codigo: string) {
  const error = await promesa.then(
    () => null,
    (e: unknown) => e as { code?: string; message?: string },
  );
  expect(error, `se esperaba el error ${codigo}`).not.toBeNull();
  expect(error?.code, error?.message).toBe(codigo);
  return error as { code: string; message: string; detail?: string };
}

export interface Perfil {
  usuarioId: string;
  perfilId: string;
  a: string; // miembro Principal
  b: string; // miembro Pareja
  categoria: (nombre: string) => Promise<string>;
}

/** Usuario de Auth, usuario, perfil y dos miembros (A Principal, B Pareja). Copia la lista base de categorías. */
export async function crearPerfil(sql: Sql): Promise<Perfil> {
  const usuarioId = randomUUID();
  const perfilId = randomUUID();
  const a = randomUUID();
  const b = randomUUID();
  await sql.begin(async (tx) => {
    await tx`INSERT INTO auth.users (id, email) VALUES (${usuarioId}, ${`${usuarioId}@prueba.local`})`;
    await tx`INSERT INTO usuario (id, nombre_usuario) VALUES (${usuarioId}, 'prueba')`;
    await tx`INSERT INTO perfil_financiero (id, usuario_id, nombre) VALUES (${perfilId}, ${usuarioId}, 'Hogar')`;
    await tx`INSERT INTO miembro (id, perfil_id, nombre, rol) VALUES (${a}, ${perfilId}, 'A', 'Principal'), (${b}, ${perfilId}, 'B', 'Pareja')`;
  });
  const categoria = async (nombre: string) => {
    const [fila] = await sql<{ id: string }[]>`
      SELECT id FROM categoria WHERE perfil_id = ${perfilId} AND nombre_normalizado = sif.normalizar_nombre(${nombre})`;
    if (!fila) throw new Error(`No existe la categoría ${nombre}`);
    return fila.id;
  };
  return { usuarioId, perfilId, a, b, categoria };
}

/** Cuenta individual de A, sin saldo inicial. */
export async function crearCuenta(
  sql: Sql,
  p: Perfil,
  opciones: { nombre?: string; moneda?: "MXN" | "USD"; tipo?: "Bancaria" | "Efectivo" } = {},
): Promise<string> {
  const id = randomUUID();
  const tipo = opciones.tipo ?? "Efectivo";
  await sql.begin(async (tx) => {
    await tx`INSERT INTO producto (id, perfil_id, tipo_producto, moneda, titularidad)
             VALUES (${id}, ${p.perfilId}, 'Cuenta', ${opciones.moneda ?? "MXN"}, 'Individual')`;
    await tx`INSERT INTO cuenta (id, perfil_id, nombre, tipo_cuenta)
             VALUES (${id}, ${p.perfilId}, ${opciones.nombre ?? "Cuenta"}, ${tipo})`;
    await tx`INSERT INTO producto_titular (producto_id, miembro_id, perfil_id, porcentaje)
             VALUES (${id}, ${p.a}, ${p.perfilId}, 100)`;
  });
  return id;
}

/** Inversión individual de A: capital 48,000 y valor 50,000 (el valor entra con un Ajuste del 01-ene, D2). */
export async function crearInversion(sql: Sql, p: Perfil): Promise<string> {
  const id = randomUUID();
  await sql.begin(async (tx) => {
    await tx`INSERT INTO producto (id, perfil_id, tipo_producto, moneda, titularidad)
             VALUES (${id}, ${p.perfilId}, 'Inversion', 'MXN', 'Individual')`;
    await tx`INSERT INTO inversion (id, perfil_id, nombre, tipo, capital_invertido, valor_actual)
             VALUES (${id}, ${p.perfilId}, 'CETES A', 'CETES', 48000, 0)`;
    await tx`INSERT INTO producto_titular (producto_id, miembro_id, perfil_id, porcentaje)
             VALUES (${id}, ${p.a}, ${p.perfilId}, 100)`;
  });
  await insertarTx(sql, p, { tipo: "Ajuste", destino: id, monto: "50000", fecha: "2027-01-01" });
  return id;
}

type Tx = {
  tipo: "Ingreso" | "Gasto" | "Transferencia" | "Ajuste";
  origen?: string | null;
  destino?: string | null;
  monto: string;
  montoDestino?: string | null;
  tipoCambio?: string | null;
  fecha?: string;
  categoriaId?: string | null;
  revierte?: string | null;
  corrige?: string | null;
  ambito?: "Individual" | "Compartido" | null;
  responsable?: string | null;
  estado?: "Confirmada" | "Planeada";
  extra?: Record<string, unknown>;
};

/**
 * Inserta una transacción. Por defecto Confirmada, del 2027-01-14, ámbito Individual de A en Ingreso y Gasto.
 * Si queda Confirmada, trg_transaccion_aplicar mueve los saldos en el mismo INSERT (D2).
 */
export async function insertarTx(sql: Sql, p: Perfil, t: Tx): Promise<string> {
  const id = randomUUID();
  const ingresoGasto = t.tipo === "Ingreso" || t.tipo === "Gasto";
  const ambito = t.ambito !== undefined ? t.ambito : ingresoGasto ? "Individual" : null;
  const responsable = t.responsable !== undefined ? t.responsable : ambito === "Individual" ? p.a : null;
  const confirmada = (t.estado ?? "Confirmada") === "Confirmada";
  const fila: Record<string, unknown> = {
    id,
    perfil_id: p.perfilId,
    estado_transaccion: t.estado ?? "Confirmada",
    tipo: t.tipo,
    producto_origen_id: t.origen ?? null,
    producto_destino_id: t.destino ?? null,
    monto_real: confirmada ? t.monto : null,
    fecha_real: confirmada ? (t.fecha ?? "2027-01-14") : null,
    monto_esperado: confirmada ? null : t.monto,
    fecha_esperada: confirmada ? null : (t.fecha ?? "2027-01-14"),
    monto_destino: t.montoDestino ?? null,
    tipo_cambio_aplicado: t.tipoCambio ?? null,
    categoria_id: t.categoriaId ?? null,
    transaccion_revertida_id: t.revierte ?? null,
    transaccion_corregida_id: t.corrige ?? null,
    ambito,
    responsable_miembro_id: responsable,
    moneda: "MXN", // la recalcula trg_transaccion_validar
    ...t.extra,
  };
  await sql`INSERT INTO transaccion ${sql(fila)}`;
  return id;
}

/** Saldo guardado de una cuenta, apartado, inversión (valor) o deuda (pendiente), como texto con 4 decimales. */
export async function saldo(sql: Sql, tabla: "cuenta" | "apartado" | "inversion" | "deuda" | "meta_financiera", id: string) {
  const columna = { cuenta: "saldo_actual", apartado: "saldo_actual", inversion: "valor_actual", deuda: "saldo_pendiente", meta_financiera: "monto_acumulado" }[tabla];
  const [fila] = await sql<{ v: string }[]>`SELECT ${sql(columna)}::text AS v FROM ${sql(tabla)} WHERE id = ${id}`;
  return fila!.v;
}

/** Diferencias que reporta el recálculo de saldos del perfil (vacío si todo cuadra). */
export async function diferencias(sql: Sql, p: Perfil) {
  return sql`SELECT * FROM sif.recalcular_saldos(${p.perfilId})`;
}
