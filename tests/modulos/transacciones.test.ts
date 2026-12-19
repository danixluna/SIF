/**
 * Módulo de transacciones con Drizzle: registrarTransaccion, confirmarPlaneada, recalcularSaldos y traducirError.
 */
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { crearCliente } from "@/db/cliente";
import { comoUsuario } from "@/db/sesion";
import { confirmarPlaneada, recalcularSaldos, registrarTransaccion } from "@/modules/transacciones/confirmarTransaccion";
import { traducirError } from "@/modules/transacciones/errores";
import { conectar, crearCuenta, crearPerfil, saldo, type Perfil, type Sql } from "../db/ayudantes";

let sql: Sql;
let cliente: ReturnType<typeof crearCliente>;
let p: Perfil;
let cuenta: string;
let otro: string;

beforeAll(async () => {
  sql = conectar();
  cliente = crearCliente(inject("urlPrueba"));
  p = await crearPerfil(sql);
  cuenta = await crearCuenta(sql, p);
  otro = await p.categoria("Otro");
});
afterAll(async () => {
  await cliente.cerrar();
  await sql.end();
});

const base = () => ({ perfilId: p.perfilId, categoriaId: otro, ambito: "Individual" as const, responsableMiembroId: p.a });

describe("confirmarTransaccion con Drizzle", () => {
  it("registra un gasto con su cuenta por cobrar en una sola operación y mueve el saldo", async () => {
    const [k] = await sql<{ id: string }[]>`INSERT INTO contraparte (perfil_id, nombre, tipo) VALUES (${p.perfilId}, 'Primo', 'Persona') RETURNING id`;
    const id = await registrarTransaccion(
      cliente.db,
      { ...base(), estadoTransaccion: "Confirmada", tipo: "Gasto", productoOrigenId: cuenta, montoReal: "1000.50", fechaReal: "2027-02-01", moneda: "MXN" },
      { cuentasPorCobrar: [{ contraparteId: k!.id, monto: "300" }] },
    );
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(await saldo(sql, "cuenta", cuenta)).toBe("-1000.5000");
    const [c] = await sql<{ e: string }[]>`SELECT estado::text AS e FROM cuenta_por_cobrar WHERE transaccion_id = ${id}`;
    expect(c!.e).toBe("Pendiente");
  });

  it("una Planeada no mueve saldo hasta confirmarla", async () => {
    const antes = await saldo(sql, "cuenta", cuenta);
    const id = await registrarTransaccion(cliente.db, {
      ...base(), estadoTransaccion: "Planeada", tipo: "Ingreso", productoDestinoId: cuenta,
      montoEsperado: "2000", fechaEsperada: "2027-02-15", moneda: "MXN",
    });
    expect(await saldo(sql, "cuenta", cuenta)).toBe(antes);
    await confirmarPlaneada(cliente.db, { perfilId: p.perfilId, id, fechaReal: "2027-02-15", montoReal: "1999.99" });
    expect(Number(await saldo(sql, "cuenta", cuenta)) - Number(antes)).toBeCloseTo(1999.99, 4);
    expect(await recalcularSaldos(cliente.db, p.perfilId)).toEqual([]);
  });

  it("rechaza montos con más de 4 decimales antes de ir a la base", async () => {
    await expect(
      registrarTransaccion(cliente.db, {
        ...base(), estadoTransaccion: "Confirmada", tipo: "Gasto", productoOrigenId: cuenta, montoReal: "1.23456", fechaReal: "2027-02-01", moneda: "MXN",
      }),
    ).rejects.toThrow(/4 decimales/);
  });

  it("traduce el rechazo de una corrección y enlaza a la original (SIFC2)", async () => {
    const original = await registrarTransaccion(cliente.db, {
      ...base(), estadoTransaccion: "Confirmada", tipo: "Gasto", productoOrigenId: cuenta, montoReal: "300", fechaReal: "2027-02-02", moneda: "MXN",
    });
    const error = await registrarTransaccion(cliente.db, {
      ...base(), estadoTransaccion: "Confirmada", tipo: "Gasto", productoOrigenId: cuenta, montoReal: "280", fechaReal: "2027-02-02",
      moneda: "MXN", transaccionCorregidaId: original,
    }).catch((e: unknown) => e);
    expect(traducirError(error)).toMatchObject({ codigo: "SIFC2", transaccionEnlazada: original });
    expect(traducirError(error)?.detalle).toContain("faltan 300.0000");
  });
});

describe("comoUsuario: la RLS aplica aunque la conexión sea de dueño", () => {
  it("registra en su perfil y no puede escribir en el de otra persona", async () => {
    const id = await comoUsuario(cliente.db, p.usuarioId, (tx) =>
      registrarTransaccion(tx, { ...base(), estadoTransaccion: "Confirmada", tipo: "Gasto", productoOrigenId: cuenta, montoReal: "10", fechaReal: "2027-02-03", moneda: "MXN" }),
    );
    expect(id).toMatch(/^[0-9a-f-]{36}$/);

    const ajeno = await crearPerfil(sql);
    const error = await comoUsuario(cliente.db, ajeno.usuarioId, (tx) =>
      registrarTransaccion(tx, { ...base(), estadoTransaccion: "Confirmada", tipo: "Gasto", productoOrigenId: cuenta, montoReal: "10", fechaReal: "2027-02-03", moneda: "MXN" }),
    ).catch((e: { cause?: { code?: string } }) => e.cause?.code ?? e);
    expect(error).toBe("42501");
  });
});
