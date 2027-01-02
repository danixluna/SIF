/**
 * EP-4 HU-01 a HU-11 y EP-3 HU-08 y HU-09, con la sesión de la persona (RLS).
 * Las fórmulas se prueban en tests/db/deudas.test.ts; aquí, lo que se captura, lo que se rechaza y lo que se ve.
 */
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { crearCliente } from "@/db/cliente";
import { comoUsuario } from "@/db/sesion";
import type { Db } from "@/db/tipos";
import { mensajeDeRechazo } from "@/lib/mensajes";
import { crearDeuda, detalleDeuda, editarDeuda, listarDeudas, registrarCargo, sugerirPago, totalDeudas, type NuevaDeuda, type NuevoCargo } from "@/modules/deudas/deudas";
import { avisosVigentes, confirmarEstadoCuenta, estadosDeCuenta, ponerAlDia } from "@/modules/deudas/estadosCuenta";
import { crearCuenta, desactivarProducto, reactivarProducto } from "@/modules/productos/cuentas";
import { cuadrarSaldo } from "@/modules/productos/cuadrar";
import { crearInversion, detalleInversion, editarInversion, valuarInversion, type NuevaInversion } from "@/modules/productos/inversiones";
import { guardarTipoCambio } from "@/modules/productos/tipoCambio";
import { corregirMovimiento, deshacerMovimiento } from "@/modules/transacciones/correcciones";
import { registrarMovimiento, type NuevoMovimiento } from "@/modules/transacciones/movimientos";
import { conectar, crearPerfil, diferencias, saldo, type Sql } from "../db/ayudantes";

const HOY = "2026-02-12";
let sql: Sql;
let cliente: ReturnType<typeof crearCliente>;
beforeAll(() => {
  sql = conectar();
  cliente = crearCliente(inject("urlPrueba"));
});
afterAll(async () => {
  await cliente.cerrar();
  await sql.end();
});

async function nuevo() {
  const p = await crearPerfil(sql);
  const como = <T>(fn: (db: Db) => Promise<T>) => comoUsuario(cliente.db, p.usuarioId, fn);
  const cuenta = (moneda = "MXN") =>
    como((db) => crearCuenta(db, p.perfilId, { nombre: `Nómina ${moneda}`, tipoCuenta: "Efectivo", moneda, titulares: { [p.a]: "100" }, saldoInicial: "50000", fechaSaldo: "2026-01-01" }, HOY));
  const bbva = await cuenta();
  const crear = (d: Partial<NuevaDeuda> = {}) =>
    como((db) =>
      crearDeuda(db, p.perfilId, { nombre: "Coche", tipo: "Automotriz", contraparte: { nombre: "Banco Azul" }, titulares: { [p.a]: "100" }, moneda: "MXN", montoOriginal: "12000", saldoInicial: "12000", fechaSaldo: "2026-01-10", ...d }, HOY),
    );
  const mover = async (m: Partial<NuevoMovimiento>, hoy = HOY) =>
    como(async (db) => (await registrarMovimiento(db, p.perfilId, { tipo: "Transferencia", productoId: bbva, monto: "100", fecha: "2026-02-11", categoriaId: await p.categoria("Deuda"), ...m }, hoy)).id);
  return {
    ...p, como, cuenta, bbva, crear, mover,
    tarjeta: (d: Partial<NuevaDeuda> = {}) => crear({ nombre: "Oro", tipo: "TarjetaCredito", montoOriginal: "", diaCorte: "10", diaLimite: "28", limiteCredito: "30000", saldoInicial: "11652", fechaSaldo: "2026-01-15", ...d }),
    cargo: (id: string, c: Partial<NuevoCargo> = {}) => como((db) => registrarCargo(db, p.perfilId, id, { clase: "intereses", monto: "348", fecha: "2026-02-09", yaIncluido: false, deQuien: p.a, ...c }, HOY)),
    ver: async (id: string, hoy = HOY) => (await como((db) => detalleDeuda(db, p.perfilId, id, hoy)))!,
    alDia: (hoy = HOY) => como((db) => ponerAlDia(db, p.perfilId, hoy)),
    estados: (id: string, hoy = HOY) => como((db) => estadosDeCuenta(db, p.perfilId, id, hoy)),
    avisos: () => como((db) => avisosVigentes(db, p.perfilId)),
    cuadra: async () => expect(await diferencias(sql, p)).toHaveLength(0),
  };
}

const falla = async (promesa: Promise<unknown>) => {
  const error = await promesa.then(() => null, (e: unknown) => e);
  expect(error, "se esperaba un rechazo").not.toBeNull();
  const mensaje = mensajeDeRechazo(error);
  expect(mensaje, String((error as { cause?: unknown }).cause ?? error)).not.toBeNull();
  return mensaje;
};

describe("EP-4 HU-01 y HU-02 · crear y editar", () => {
  it("guarda el saldo inicial como Ajuste, sugiere el pago y no acepta nombres repetidos", async () => {
    const s = await nuevo();
    const pago = await s.como((db) => sugerirPago(db, { saldo: "12,000", tasa: "24", periodicidad: "Mensual", cantidadPagos: "12" }));
    expect(pago).toBe("1134.72");
    const id = await s.crear({ generaIntereses: true, tasa: "24", periodicidad: "Mensual", cantidadPagos: "12", pagoEsperado: pago, fechaOrigen: "2026-01-01" });
    const d = await s.ver(id);
    expect(d).toMatchObject({ estado: "Activo", contraparte: "Banco Azul", costo: "0.0000", disponible: null, proximoPago: null });
    expect(d.deuda).toMatchObject({ saldoPendiente: "12000.0000", pagoEsperado: "1134.7200", cantidadPagos: 12, tasa: "24.000000" });
    expect(await falla(s.crear({ nombre: "coche" }))).toMatch(/Ya hay uno activo con ese nombre/);
    await s.cuadra();
  });

  it("rechaza lo incompleto y solo guarda cantidad de pagos donde aplica", async () => {
    const s = await nuevo();
    expect(await falla(s.crear({ contraparte: {} }))).toMatch(/a quién se le debe/);
    expect(await falla(s.crear({ saldoInicial: "0" }))).toMatch(/mayor que 0/);
    expect(await falla(s.crear({ montoOriginal: "" }))).toMatch(/Falta lo que se recibió/);
    expect(await falla(s.crear({ generaIntereses: true, tasa: "0" }))).toMatch(/tasa anual/);
    expect(await falla(s.crear({ fechaOrigen: "2026-01-20" }))).toMatch(/no puede ser anterior/);
    expect(await falla(s.tarjeta({ diaCorte: "32" }))).toMatch(/del 1 al 31/);
    expect((await s.ver(await s.crear({ nombre: "Ropa", tipo: "Departamental", cantidadPagos: "6" }))).deuda.cantidadPagos).toBeNull();
  });

  it("una tarjeta muestra lo disponible y su próxima fecha, también en ceros o con saldo a favor", async () => {
    const s = await nuevo();
    expect(await s.ver(await s.tarjeta({ saldoInicial: "12000" }))).toMatchObject({ disponible: "18000.0000", proximoPago: "2026-02-28", ultimoCorte: "2026-02-10" });
    expect(await s.ver(await s.tarjeta({ nombre: "Ceros", saldoInicial: "" }))).toMatchObject({ disponible: "30000.0000" });
    expect((await s.ver(await s.tarjeta({ nombre: "A favor", saldoInicial: "-50" }))).deuda.saldoPendiente).toBe("-50.0000");
    await s.cuadra();
  });

  it("editar cambia las condiciones, no el saldo; en una tarjeta, desde el siguiente corte", async () => {
    const s = await nuevo();
    const id = await s.tarjeta();
    await s.como((db) => editarDeuda(db, s.perfilId, id, { nombre: "Platino", contraparte: { nombre: "Banco Rojo" }, titulares: { [s.a]: "50", [s.b]: "50" }, diaCorte: "20", diaLimite: "5", limiteCredito: "", cortes: "banco" }, HOY));
    expect(await s.ver(id)).toMatchObject({ contraparte: "Banco Rojo", deuda: { nombre: "Platino", saldoPendiente: "11652.0000", diaCorte: 20, limiteCredito: null }, titulares: [{ porcentaje: "50.00" }, { porcentaje: "50.00" }] });
    await s.alDia("2026-02-25");
    expect((await s.estados(id)).map((e) => [e.inicio, e.corte, e.limite])).toEqual([["2026-02-11", "2026-02-20", "2026-03-05"], ["2026-01-11", "2026-02-10", "2026-02-28"]]);
  });

  it("U-3: si las fechas estaban mal, los estados de cuenta se rehacen con las correctas", async () => {
    const s = await nuevo();
    const id = await s.tarjeta();
    await s.como((db) => editarDeuda(db, s.perfilId, id, { nombre: "Platino", contraparte: { nombre: "Banco Rojo" }, titulares: { [s.a]: "100" }, diaCorte: "20", diaLimite: "5", limiteCredito: "" }, HOY));
    await s.alDia("2026-02-25");
    expect((await s.estados(id)).map((e) => [e.inicio, e.corte, e.limite])).toEqual([["2026-01-21", "2026-02-20", "2026-03-05"], ["2025-12-21", "2026-01-20", "2026-02-05"]]);
  });
});

describe("EP-4 HU-03, HU-05 y HU-08 · pagos y cargos", () => {
  it("pagar baja el saldo; pagar de más pide confirmarlo; con dólares usa lo que llegó", async () => {
    const s = await nuevo();
    const id = await s.crear({ saldoInicial: "1000" });
    await s.mover({ destinoId: id, monto: "400" });
    expect(await falla(s.mover({ destinoId: id, monto: "650" }))).toBe("Ese pago es más de lo que se debe en Coche: $600.00 MXN. Si es correcto, marca que quieres dejar saldo a favor.");
    await s.mover({ destinoId: id, monto: "650", sobrepago: true });
    expect(await s.ver(id)).toMatchObject({ estado: "Liquidada", deuda: { saldoPendiente: "-50.0000" } });
    const usd = await s.crear({ nombre: "Viaje", moneda: "USD", saldoInicial: "100" });
    await s.mover({ destinoId: usd, monto: "1850", montoDestino: "100" });
    expect((await s.ver(usd)).pagos).toMatchObject([{ monto: "100.0000", detalle: "Nómina MXN" }]);
    await s.cuadra();
  });

  it("los cargos suben el saldo, salvo los que ya estaban incluidos; el costo no los cuenta dos veces", async () => {
    const s = await nuevo();
    const id = await s.crear({ montoOriginal: "1000", saldoInicial: "1080" });
    await s.cargo(id, { clase: "comisiones", monto: "80", yaIncluido: true });
    await s.cargo(id, { monto: "20" });
    const pago = await s.mover({ destinoId: id, monto: "500" });
    await s.como((db) => deshacerMovimiento(db, s.perfilId, pago, { caso: "devuelto", fecha: HOY, monto: "200" }, HOY));
    const d = await s.ver(id);
    expect(d).toMatchObject({ costo: "100.0000", totalCargos: "20.0000", deuda: { saldoPendiente: "800.0000" } });
    expect(d.cargos.map((c) => [c.detalle, c.monto, c.soloReferencia])).toEqual([["Intereses", "20.0000", false], ["Comisiones", "80.0000", true]]);
    expect(d.pagos.map((x) => x.monto)).toEqual(["300.0000"]);
  });

  it("corregir o deshacer una compra con tarjeta regresa el saldo", async () => {
    const s = await nuevo();
    const id = await s.tarjeta({ saldoInicial: "0" });
    const compra = { tipo: "Gasto", productoId: id, categoriaId: await s.categoria("Alimentación"), deQuien: s.a, fecha: "2026-02-11" };
    const gasto = await s.mover({ ...compra, monto: "300" });
    const r = await s.como((db) => corregirMovimiento(db, s.perfilId, gasto, { ...compra, monto: "350" }, HOY));
    expect(await saldo(sql, "deuda", id)).toBe("350.0000");
    await s.como((db) => deshacerMovimiento(db, s.perfilId, r.id, { caso: "error", fecha: HOY, monto: "50" }, HOY));
    await s.como((db) => deshacerMovimiento(db, s.perfilId, r.id, { caso: "devuelto", fecha: HOY, monto: "100" }, HOY));
    expect(await saldo(sql, "deuda", id)).toBe("200.0000");
    await s.cuadra();
  });
});

describe("Cashback (0018)", () => {
  it("CP-100: baja lo que se debe sin contar como pago; un rendimiento no llega a una deuda", async () => {
    const s = await nuevo();
    const id = await s.tarjeta({ saldoInicial: "100" });
    await s.alDia();
    const ingreso = async (categoria: string, productoId = id) =>
      s.mover({ tipo: "Ingreso", productoId, monto: "3.6", categoriaId: await s.categoria(categoria), deQuien: s.a });
    const t = await ingreso("Cashback");
    expect(await saldo(sql, "deuda", id)).toBe("96.4000");
    expect(await s.ver(id)).toMatchObject({ pagos: [] });
    expect((await s.estados(id))[0]).toMatchObject({ saldo: "100.0000", pagado: "0.0000" });
    expect(await falla(ingreso("Rendimientos"))).toMatch(/solo llegan cashback/);
    await ingreso("Cashback", s.bbva);
    expect(await saldo(sql, "cuenta", s.bbva)).toBe("50003.6000");
    await s.como((db) => deshacerMovimiento(db, s.perfilId, t, { caso: "error", fecha: HOY, monto: "3.6" }, HOY));
    expect(await saldo(sql, "deuda", id)).toBe("100.0000");
    await s.cuadra();
  });
});

describe("EP-4 HU-06 y HU-07 · listado y total", () => {
  it("CP-49: filtra, y suma lo del hogar y lo de cada quien en pesos", async () => {
    const s = await nuevo();
    await s.crear({ titulares: { [s.a]: "60", [s.b]: "40" } });
    const tarjeta = await s.tarjeta({ saldoInicial: "0" });
    const usd = await s.crear({ nombre: "Viaje", moneda: "USD", saldoInicial: "100", tipo: "Amigo" });
    const listar = async (f = {}) => (await s.como((db) => listarDeudas(db, s.perfilId, HOY, f))).map((d) => d.nombre);
    const total = async () => (await s.como((db) => totalDeudas(db, s.perfilId, HOY))).totales.map((t) => [t.moneda, t.hogar, ...t.miembros.map((m) => `${m.nombre} ${m.parte}`)]);
    expect(await total()).toEqual([["MXN", "12000.0000", "A 7200.0000", "B 4800.0000"], ["USD", "100.0000", "A 100.0000"]]);
    await s.como((db) => guardarTipoCambio(db, s.perfilId, HOY, "18.5", HOY));
    expect(await total()).toEqual([["MXN", "13850.0000", "A 9050.0000", "B 4800.0000"]]);
    await s.mover({ destinoId: usd, monto: "1850", montoDestino: "100" });
    expect(await listar()).toEqual(["Coche", "Oro"]);
    expect(await listar({ estado: "Liquidada" })).toEqual(["Viaje"]);
    expect(await listar({ estado: "todas", tipo: "Amigo" })).toEqual(["Viaje"]);
    expect(await s.como((db) => listarDeudas(db, s.perfilId, HOY, { miembroId: s.b }))).toMatchObject([{ nombre: "Coche", saldo: "4800.0000", situacion: null }]);
    expect(tarjeta).toBeTruthy();
  });
});

describe("EP-4 HU-09 a HU-11 · estado de cuenta", () => {
  it("PM-06 y PM-08: confirmar no mueve dinero, compara con el banco y permite cuadrar", async () => {
    const s = await nuevo();
    const id = await s.tarjeta();
    await s.cargo(id);
    await s.alDia();
    const [e] = await s.estados(id);
    expect(e).toMatchObject({ corte: "2026-02-10", estado: "Estimado", saldo: "12000.0000", minimo: "522.7800", situacion: "Pendiente" });
    const confirmar = (d: Parameters<typeof confirmarEstadoCuenta>[3]) => s.como((db) => confirmarEstadoCuenta(db, s.perfilId, e!.id, d));
    expect(await falla(confirmar({ minimo: "1322.78", sinIntereses: "1000" }))).toMatch(/no puede ser menor/);
    await confirmar({ minimo: "1,322.78", sinIntereses: "12150", saldoBanco: "12150" });
    expect((await s.estados(id))[0]).toMatchObject({ estado: "Confirmado", saldo: "12000.0000", minimo: "1322.7800", faltaMinimo: "1322.7800" });
    await s.como((db) => cuadrarSaldo(db, s.perfilId, id, { saldoReal: "12150", fecha: "2026-02-10", nota: "Según el banco" }, HOY));
    expect((await s.estados(id))[0]).toMatchObject({ estado: "Confirmado", saldo: "12150.0000", saldoBanco: "12150.0000", minimo: "1322.7800", sugerido: "525.0300" });
    const otro = await nuevo();
    expect(await falla(otro.como((db) => confirmarEstadoCuenta(db, otro.perfilId, e!.id, { minimo: "1" })))).toMatch(/no existe/);
    await s.cuadra();
  });

  it("CP-70 y CP-71: el aviso se ve hasta cubrir el mínimo, y vuelve si se deshace el pago", async () => {
    const s = await nuevo();
    const id = await s.tarjeta();
    await s.cargo(id);
    await s.alDia("2026-02-24");
    expect(await s.avisos()).toEqual([]);
    await s.alDia("2026-02-25");
    expect(await s.avisos()).toMatchObject([{ nombre: "Oro", limite: "2026-02-28", falta: "522.7800", reaviso: false }]);
    const pago = await s.mover({ destinoId: id, monto: "522.78", fecha: "2026-02-25" }, "2026-02-25");
    expect(await s.avisos()).toEqual([]);
    expect((await s.como((db) => listarDeudas(db, s.perfilId, "2026-03-01")))[0]).toMatchObject({ situacion: "MinimoCubierto", minimoConfirmado: false });
    await s.como((db) => deshacerMovimiento(db, s.perfilId, pago, { caso: "devuelto", fecha: "2026-02-26", monto: "322.78" }, "2026-02-26"));
    expect(await s.avisos()).toMatchObject([{ falta: "322.7800", reaviso: true }]);
  });
});

describe("EP-3 HU-08 y HU-09 · inversiones", () => {
  const base: NuevaInversion = { nombre: "Fondo", tipo: "FondoInversion", moneda: "MXN", modo: "tenia", capital: "9000", valor: "10000", fecha: "2026-01-10", titulares: {} };

  it("ya la tenía: el capital y el valor van por separado; valuar ajusta la diferencia", async () => {
    const s = await nuevo();
    const { id } = await s.como((db) => crearInversion(db, s.perfilId, { ...base, titulares: { [s.a]: "100" }, riesgo: "Medio" }, HOY));
    const ver = async () => (await s.como((db) => detalleInversion(db, s.perfilId, id)))!;
    expect(await ver()).toMatchObject({ rendimiento: "1000.0000", inversion: { capitalInvertido: "9000.0000", valorActual: "10000.0000", fechaValuacion: "2026-01-10", nivelRiesgo: "Medio" } });
    const valuar = (valor: string, fecha = HOY) => s.como((db) => valuarInversion(db, s.perfilId, id, { valor, fecha }, HOY));
    expect(await valuar("9500", "2026-02-01")).toMatchObject({ diferencia: "-500.0000" });
    expect(await valuar("9500")).toBeNull();
    expect(await ver()).toMatchObject({ rendimiento: "500.0000", inversion: { capitalInvertido: "9000.0000", fechaValuacion: HOY } });
    expect(await falla(valuar("1", "2026-02-01"))).toMatch(/fecha posterior/);
    expect(await falla(s.como((db) => desactivarProducto(db, s.perfilId, id)))).toMatch(/saldo debe quedar en 0/);
    await valuar("0");
    await s.como((db) => desactivarProducto(db, s.perfilId, id));
    expect(await falla(s.como((db) => editarInversion(db, s.perfilId, id, base)))).toMatch(/Reactiva/);
    await s.como((db) => reactivarProducto(db, s.perfilId, id));
    await s.cuadra();
  });

  it("la compro ahora: sale de la cuenta, también en otra moneda", async () => {
    const s = await nuevo();
    const comprar = (d: Partial<NuevaInversion>) => s.como((db) => crearInversion(db, s.perfilId, { ...base, titulares: { [s.a]: "100" }, modo: "compro", cuentaId: s.bbva, ...d }, HOY));
    await comprar({ capital: "10000" });
    expect(await saldo(sql, "cuenta", s.bbva)).toBe("40000.0000");
    const { id } = await comprar({ nombre: "ETF", tipo: "ETF", moneda: "USD", capital: "100", salio: "1850" });
    expect(await s.como((db) => detalleInversion(db, s.perfilId, id))).toMatchObject({ rendimiento: "0.0000", inversion: { capitalInvertido: "100.0000", valorActual: "100.0000" } });
    expect(await falla(comprar({ nombre: "Otra", moneda: "USD" }))).toMatch(/Falta el monto/);
    await s.cuadra();
  });
});
