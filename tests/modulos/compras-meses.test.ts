/**
 * Lo que trae 0019, con la sesión de la persona (RLS): compras a meses (T-1), ciclo por días (T-2), archivar (T-3), lo pagado
 * antes de SIF (T-4) y errores corregidos después de un corte (T-5). Escenarios CP-90 a CP-98.
 */
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { crearCliente } from "@/db/cliente";
import { comoUsuario } from "@/db/sesion";
import type { Db } from "@/db/tipos";
import { mensualidadDe } from "@/lib/dinero";
import { mensajeDeRechazo } from "@/lib/mensajes";
import { adelantarCompra, comprasMeses, quitarCompra, registrarCompraEmpezada, type CompraEmpezada } from "@/modules/deudas/comprasMeses";
import { crearDeuda, detalleDeuda, editarDeuda, listarDeudas, type DatosDeuda, type NuevaDeuda } from "@/modules/deudas/deudas";
import { avisosVigentes, estadosDeCuenta, ponerAlDia } from "@/modules/deudas/estadosCuenta";
import { crearCuenta, desactivarProducto, reactivarProducto } from "@/modules/productos/cuentas";
import { cuadrarSaldo } from "@/modules/productos/cuadrar";
import { registrarTarjeta, productosParaTarjeta } from "@/modules/tarjetas/tarjetas";
import { detalleMovimiento, opcionesMovimiento } from "@/modules/transacciones/consultas";
import { corregirMovimiento, deshacerMovimiento } from "@/modules/transacciones/correcciones";
import { registrarMovimiento, type NuevoMovimiento } from "@/modules/transacciones/movimientos";
import { conectar, crearPerfil, diferencias, rechaza, saldo, type Sql } from "../db/ayudantes";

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

const falla = async (promesa: Promise<unknown>) => {
  const error = await promesa.then(() => null, (e: unknown) => e);
  expect(error, "se esperaba un rechazo").not.toBeNull();
  const mensaje = mensajeDeRechazo(error);
  expect(mensaje, String((error as { cause?: unknown }).cause ?? error)).not.toBeNull();
  return mensaje;
};

async function nuevo() {
  const p = await crearPerfil(sql);
  const como = <T>(fn: (db: Db) => Promise<T>) => comoUsuario(cliente.db, p.usuarioId, fn);
  const bbva = await como((db) => crearCuenta(db, p.perfilId, { nombre: "Nómina", tipoCuenta: "Efectivo", moneda: "MXN", titulares: { [p.a]: "100" }, saldoInicial: "50000", fechaSaldo: "2026-01-01" }, HOY));
  const comunes = { contraparte: { nombre: "Banco Azul" }, titulares: { [p.a]: "100" } };
  const crear = (d: Partial<NuevaDeuda> = {}, hoy = HOY) =>
    como((db) => crearDeuda(db, p.perfilId, { ...comunes, nombre: "Coche", tipo: "Automotriz", moneda: "MXN", montoOriginal: "12000", saldoInicial: "12000", fechaSaldo: "2026-01-10", ...d }, hoy));
  /** Corta el 10 y vence el 28. Nace con 0 para que solo cuenten las compras. */
  const tarjeta = (d: Partial<NuevaDeuda> = {}, hoy = HOY) => crear({ nombre: "Oro", tipo: "TarjetaCredito", montoOriginal: "", diaCorte: "10", diaLimite: "28", limiteCredito: "30000", saldoInicial: "0", fechaSaldo: "2026-01-15", ...d }, hoy);
  const alimentacion = await p.categoria("Alimentación");
  const compra = (productoId: string, m: Partial<NuevoMovimiento> = {}): NuevoMovimiento => ({ tipo: "Gasto", productoId, monto: "2000", fecha: "2026-01-20", categoriaId: alimentacion, deQuien: p.a, meses: "3", ...m });
  const mover = async (m: NuevoMovimiento, hoy = HOY) => (await como((db) => registrarMovimiento(db, p.perfilId, m, hoy))).id;
  return {
    ...p, como, bbva, crear, tarjeta, compra, mover, comunes,
    pagar: async (destinoId: string, monto: string, fecha: string, hoy = HOY) => mover({ tipo: "Transferencia", productoId: bbva, destinoId, monto, fecha, categoriaId: await p.categoria("Deuda"), sobrepago: true }, hoy),
    corregir: (id: string, m: NuevoMovimiento, hoy = HOY) => como((db) => corregirMovimiento(db, p.perfilId, id, m, hoy)),
    deshacer: (id: string, monto: string, caso = "error", fecha = HOY) => como((db) => deshacerMovimiento(db, p.perfilId, id, { caso, fecha, monto }, fecha)),
    empezada: (deudaId: string, d: Partial<CompraEmpezada> = {}, hoy = HOY) =>
      como((db) => registrarCompraEmpezada(db, p.perfilId, deudaId, { descripcion: "Refri", total: "2000", meses: "3", faltan: "1", enSaldo: true, ...d }, hoy)),
    compras: (deudaId: string, hoy = HOY) => como((db) => comprasMeses(db, p.perfilId, { deudaId }, hoy)),
    ver: async (id: string, hoy = HOY) => (await como((db) => detalleDeuda(db, p.perfilId, id, hoy)))!,
    estados: async (id: string, hoy = HOY) => {
      await como((db) => ponerAlDia(db, p.perfilId, hoy));
      return como((db) => estadosDeCuenta(db, p.perfilId, id, hoy));
    },
    plan: async (deudaId: string) =>
      (await sql<{ n: number; c: string; m: string }[]>`
        SELECT m.numero AS n, m.fecha_corte::text AS c, m.monto::text AS m FROM compra_meses_mensualidad m JOIN compra_meses x ON x.id = m.compra_meses_id
         WHERE x.deuda_id = ${deudaId} AND x.fecha_cancelacion IS NULL ORDER BY x.fecha_registro, m.numero`).map((x) => [x.n, x.c, x.m]),
    cuadra: async () => expect(await diferencias(sql, p)).toHaveLength(0),
  };
}

describe("T-1 · compras a meses", () => {
  it("CP-90: un solo gasto por el total, todo el límite desde el primer día y una mensualidad por corte", async () => {
    const s = await nuevo();
    const id = await s.tarjeta();
    const gasto = await s.mover(s.compra(id));
    expect(await s.ver(id)).toMatchObject({ disponible: "28000.0000", deuda: { saldoPendiente: "2000.0000" } });
    expect(await s.plan(id)).toEqual([[1, "2026-02-10", "666.6700"], [2, "2026-03-10", "666.6700"], [3, "2026-04-10", "666.6600"]]);
    expect(mensualidadDe("2000", 3)).toBe("666.6700");
    const m = (await s.como((db) => detalleMovimiento(db, s.perfilId, gasto, HOY)))!;
    expect(m.partes).toEqual([{ nombre: "A", parte: "2000.0000" }]);
    expect(m.aMeses).toMatchObject({ meses: 3, cobradas: 1, porVencer: "1333.3300", proximoCorte: "2026-03-10", adelantable: true });
    // Mínimo: el 1.25 % del límite (375) más la mensualidad, sin pasar de lo que ya toca pagar (666.67).
    expect((await s.estados(id))[0]).toMatchObject({ saldo: "2000.0000", mensualidades: "666.6700", porVencer: "1333.3300", minimo: "666.6700", sinInteresesEstimado: "666.6700" });
    await s.pagar(id, "666.67", "2026-02-20", "2026-02-20");
    const [marzo] = await s.estados(id, "2026-03-12");
    expect(marzo).toMatchObject({ corte: "2026-03-10", saldo: "1333.3300", mensualidades: "666.6700", porVencer: "666.6600", minimo: "666.6700" });
    await s.cuadra();
  });

  it("PM-09: el mínimo del ejemplo de PM-01 más la mensualidad del corte", async () => {
    const s = await nuevo();
    const id = await s.tarjeta({ saldoInicial: "11652" });
    await s.mover(s.compra(id, { monto: "348", meses: "", fecha: "2026-02-09", categoriaId: await s.categoria("Intereses") }));
    await s.mover(s.compra(id, { monto: "9600", meses: "12" }));
    expect((await s.estados(id))[0]).toMatchObject({ saldo: "21600.0000", mensualidades: "800.0000", porVencer: "8800.0000", sinInteresesEstimado: "12800.0000", minimo: "1322.7800" });
  });

  it("solo con tarjeta de crédito, de 2 a 60 meses y sin centavos por mes", async () => {
    const s = await nuevo();
    const [id, coche] = [await s.tarjeta(), await s.crear()];
    expect(await falla(s.mover(s.compra(s.bbva)))).toMatch(/Solo una compra con tarjeta de crédito/);
    expect(await falla(s.mover(s.compra(coche)))).toMatch(/Solo una compra con tarjeta de crédito/);
    for (const meses of ["1", "61", "tres"]) expect(await falla(s.mover(s.compra(id, { meses })))).toMatch(/del 2 al 60/);
    expect(await falla(s.mover(s.compra(id, { monto: "2.99" })))).toMatch(/muy pequeño/);
    expect(await falla(s.empezada(coche))).toMatch(/dentro de una tarjeta/);
    const [c] = await sql<{ id: string }[]>`SELECT id FROM transaccion WHERE perfil_id = ${s.perfilId} AND producto_destino_id = ${s.bbva}`;
    await rechaza(sql`SELECT sif.registrar_compra_meses(${s.perfilId}, ${id}, ${c!.id}, NULL, 2000, 3, 0, '2026-01-01')`, "SIFQ1");
  });

  it("CP-91: corregir el monto o los meses cambia las mensualidades; devolver todo las quita y una parte no", async () => {
    const s = await nuevo();
    const id = await s.tarjeta();
    const gasto = await s.mover(s.compra(id, { monto: "3000" }));
    await s.estados(id);
    const r = await s.corregir(gasto, s.compra(id, { monto: "2400" }));
    expect(r.como).toBe("nuevo");
    expect((await s.plan(id)).map((m) => m[2])).toEqual(["800.0000", "800.0000", "800.0000"]);
    expect((await s.estados(id))[0]).toMatchObject({ saldo: "2400.0000", mensualidades: "800.0000", porVencer: "1600.0000" });
    expect(await falla(s.corregir(r.id, s.compra(id, { monto: "2400" })))).toMatch(/No cambiaste nada/);
    const seis = await s.corregir(r.id, s.compra(id, { monto: "2400", meses: "6" }));
    expect((await s.plan(id)).map((m) => m[2])).toEqual(Array(6).fill("400.0000"));
    const notas = await s.corregir(seis.id, s.compra(id, { monto: "2400", meses: "6", notas: "Sala" }));
    expect([notas.como, (await s.plan(id)).length]).toEqual(["datos", 6]);
    await s.deshacer(seis.id, "400", "devuelto");
    expect([await saldo(sql, "deuda", id), (await s.plan(id)).length]).toEqual(["2000.0000", 6]);
    await s.deshacer(seis.id, "2000", "devuelto");
    expect([await saldo(sql, "deuda", id), await s.plan(id), await s.compras(id)]).toEqual(["0.0000", [], []]);
    // El corte que ya pasó sí la tenía: la devolución es de después.
    expect((await s.estados(id))[0]).toMatchObject({ saldo: "2400.0000", mensualidades: "400.0000" });
    // Quitar los meses la deja en un solo pago.
    const otra = await s.mover(s.compra(id));
    await s.corregir(otra, s.compra(id, { meses: "" }));
    expect(await s.plan(id)).toEqual([]);
    await s.cuadra();
  });

  it("CP-92: una ya empezada entra por lo que falta, esté o no en el saldo, y nunca como gasto nuevo", async () => {
    const s = await nuevo();
    const id = await s.tarjeta({ saldoInicial: "1000" });
    await s.estados(id);
    expect(await s.empezada(id)).toEqual({ resto: "666.66", moneda: "MXN" });
    expect(await saldo(sql, "deuda", id)).toBe("1000.0000");
    expect(await s.compras(id)).toMatchObject([{ descripcion: "Refri", transaccionId: null, cobradas: 2, porVencer: "666.6600", proximoCorte: "2026-03-10", adelantable: false }]);
    expect(await falla(s.empezada(id, { faltan: "3" }))).toMatch(/faltan \$2,000.00 MXN, más de lo que se debe/);
    expect(await falla(s.empezada(id, { faltan: "4" }))).toMatch(/del 1 al 3/);
    await s.empezada(id, { descripcion: "Tele", faltan: "2", enSaldo: false, desde: "ultimo" });
    expect(await saldo(sql, "deuda", id)).toBe("2333.3300");
    const [e] = await s.estados(id);
    expect(e).toMatchObject({ corte: "2026-02-10", saldo: "2333.3300", mensualidades: "666.6700", porVencer: "666.6600" });
    const tele = (await s.compras(id)).find((c) => c.descripcion === "Tele")!;
    expect(tele).toMatchObject({ cobradas: 2, porVencer: "666.6600" });
    const [g] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM transaccion WHERE perfil_id = ${s.perfilId} AND tipo = 'Gasto'`;
    expect(g!.n).toBe(0);
    // Quitar y deshacer.
    const quitar = (cid: string) => s.como((db) => quitarCompra(db, s.perfilId, cid));
    expect(await falla(quitar(tele.id))).toMatch(/deshaz su movimiento/);
    const ajuste = { tipo: "Ajuste", productoId: id, sentido: "sube", monto: "5", fecha: "2026-02-10", notas: "x", categoriaId: undefined };
    expect(await falla(s.corregir(tele.transaccionId!, ajuste))).toMatch(/registra la compra otra vez/);
    await s.deshacer(tele.transaccionId!, "1333.33");
    await quitar((await s.compras(id))[0]!.id);
    expect([await s.compras(id), await saldo(sql, "deuda", id)]).toEqual([[], "1000.0000"]);
    expect((await s.estados(id))[0]).toMatchObject({ saldo: "1000.0000", mensualidades: "0.0000", porVencer: "0.0000" });
    await s.cuadra();
  });

  it("CP-93: adelantarla junta lo que falta en el próximo corte, sin cambiar lo que se debe", async () => {
    const s = await nuevo();
    const id = await s.tarjeta();
    await s.mover(s.compra(id));
    await s.estados(id);
    const [c] = await s.compras(id);
    await s.como((db) => adelantarCompra(db, s.perfilId, c!.id, HOY));
    expect(await s.compras(id)).toMatchObject([{ proximoCorte: "2026-03-10", proximoMonto: "1333.3300", adelantable: false }]);
    expect(await saldo(sql, "deuda", id)).toBe("2000.0000");
    const [marzo, febrero] = await s.estados(id, "2026-03-12");
    expect(marzo).toMatchObject({ mensualidades: "1333.3300", porVencer: "0.0000" });
    expect(febrero).toMatchObject({ mensualidades: "666.6700", porVencer: "1333.3300" });
    const otro = await nuevo();
    expect(await falla(otro.como((db) => adelantarCompra(db, otro.perfilId, c!.id, HOY)))).toMatch(/no existe/);
  });
});

describe("T-2 · ciclo cada tantos días", () => {
  const dias = (d: Partial<DatosDeuda> = {}) => ({ ciclo: "dias", cicloDias: "28", corteReferencia: "2026-02-05", diasParaPagar: "15", diaCorte: "", diaLimite: "", ...d });

  it("CP-94: corta cada 28 días con 15 para pagar, y cada 14 con 14", async () => {
    const s = await nuevo();
    const id = await s.tarjeta({ ...dias(), saldoInicial: "5000", fechaSaldo: "2026-01-02" });
    expect(await s.ver(id)).toMatchObject({ ultimoCorte: "2026-02-05", proximoCorte: "2026-03-05", proximoPago: "2026-02-20" });
    expect((await s.estados(id, "2026-03-05")).map((e) => [e.inicio, e.corte, e.limite])).toEqual([["2026-02-06", "2026-03-05", "2026-03-20"], ["2026-01-09", "2026-02-05", "2026-02-20"], ["2025-12-12", "2026-01-08", "2026-01-23"]]);
    const catorce = await s.tarjeta({ ...dias({ cicloDias: "14", diasParaPagar: "14", corteReferencia: "2026-06-11" }), nombre: "Catorce", saldoInicial: "900", fechaSaldo: "2026-01-20" });
    expect((await s.estados(catorce)).map((e) => [e.corte, e.limite])).toEqual([["2026-02-05", "2026-02-19"], ["2026-01-22", "2026-02-05"]]);
    expect(await falla(s.tarjeta({ ...dias({ cicloDias: "6" }), nombre: "X" }))).toMatch(/del 7 al 60/);
    expect(await falla(s.tarjeta({ ...dias({ corteReferencia: "" }), nombre: "X" }))).toMatch(/fecha de uno de sus cortes/);
  });

  it("CP-95: cambiar el ciclo respeta los cortes que ya pasaron y mueve las mensualidades que faltan", async () => {
    const s = await nuevo();
    const id = await s.tarjeta();
    await s.mover(s.compra(id));
    await s.como((db) => editarDeuda(db, s.perfilId, id, { ...s.comunes, nombre: "Oro", limiteCredito: "30000", ...dias({ corteReferencia: "2026-02-19" }) }, HOY));
    expect(await s.ver(id)).toMatchObject({ deuda: { cicloDias: 28, diaCorte: null, diaLimitePago: null } });
    expect((await s.plan(id)).map((m) => m[1])).toEqual(["2026-02-10", "2026-02-19", "2026-03-19"]);
    expect((await s.estados(id, "2026-02-20")).map((e) => [e.corte, e.limite, e.mensualidades])).toEqual([["2026-02-19", "2026-03-06", "666.6700"], ["2026-02-10", "2026-02-28", "666.6700"]]);
  });
});

describe("T-3 · archivar", () => {
  it("CP-96: solo en ceros; sale de las listas, desactiva sus plásticos y se puede recuperar", async () => {
    const s = await nuevo();
    const id = await s.tarjeta({ saldoInicial: "500" });
    const plastico = () => s.como((db) => registrarTarjeta(db, s.perfilId, { tipo: "Credito", productoId: id, modalidad: "Fisica", miembroId: s.a, terminacion: "1234" }));
    await plastico();
    await s.estados(id, "2026-02-26");
    const archivar = () => s.como((db) => desactivarProducto(db, s.perfilId, id));
    expect(await falla(archivar())).toMatch(/saldo debe quedar en 0/);
    await s.pagar(id, "500", "2026-02-11");
    await archivar();
    const nombres = async (estado?: string) => (await s.como((db) => listarDeudas(db, s.perfilId, HOY, { estado }))).map((d) => d.nombre);
    expect([await nombres(), await nombres("Archivada"), await nombres("todas")]).toEqual([[], ["Oro"], ["Oro"]]);
    expect((await s.como((db) => opcionesMovimiento(db, s.perfilId))).productos.map((p) => p.nombre)).toEqual(["Nómina"]);
    expect((await s.como((db) => productosParaTarjeta(db, s.perfilId))).map((p) => p.nombre)).toEqual(["Nómina"]);
    expect(await s.como((db) => avisosVigentes(db, s.perfilId))).toEqual([]);
    expect(await falla(s.mover(s.compra(id, { meses: "" })))).toMatch(/inactivo/);
    // Su nombre queda libre; recuperarla con otra igual se rechaza.
    const otra = await s.tarjeta({ saldoInicial: "" });
    const recuperar = () => s.como((db) => reactivarProducto(db, s.perfilId, id));
    expect(await falla(recuperar())).toMatch(/Ya hay uno activo con ese nombre/);
    await s.como((db) => desactivarProducto(db, s.perfilId, otra));
    await recuperar();
    expect(await s.ver(id)).toMatchObject({ estado: "Liquidada" });
    await s.mover(s.compra(id, { meses: "" }));
    expect(await s.ver(id)).toMatchObject({ estado: "Activo" });
    await rechaza(sql`UPDATE producto SET estado = 'Liquidada' WHERE id = ${id}`, "SIFA0");
    await s.cuadra();
  });

  it("una deuda liquidada no se ofrece en movimientos nuevos, salvo al corregir uno suyo; una tarjeta en ceros sí", async () => {
    const s = await nuevo();
    const [coche, oro] = [await s.crear({ saldoInicial: "100" }), await s.tarjeta()];
    await s.pagar(coche, "100", "2026-02-01");
    const ofrece = async (usados?: string[]) => (await s.como((db) => opcionesMovimiento(db, s.perfilId, usados))).productos.map((p) => p.id);
    expect(await ofrece()).toEqual([s.bbva, oro]);
    expect(await ofrece([coche])).toEqual([coche, s.bbva, oro]);
    // Con saldo a favor sigue: falta que lo devuelvan.
    await s.pagar(coche, "30", "2026-02-02");
    expect(await ofrece()).toContain(coche);
  });
});

describe("T-4 y T-5 · lo que se registró mal o ya empezado", () => {
  it("CP-97: lo pagado antes de SIF entra en el costo, y lo recibido se puede corregir", async () => {
    const s = await nuevo();
    const id = await s.crear({ tipo: "MSI", montoOriginal: "2000", saldoInicial: "666.66" });
    expect(await s.ver(id)).toMatchObject({ costo: "0.0000", deuda: { pagadoAntes: "1333.3400" } });
    await s.pagar(id, "666.66", "2026-02-01");
    expect(await s.ver(id)).toMatchObject({ costo: "0.0000", estado: "Liquidada" });
    const editar = (d: Partial<DatosDeuda>) => s.como((db) => editarDeuda(db, s.perfilId, id, { ...s.comunes, nombre: "Coche", ...d }, HOY));
    await editar({ montoOriginal: "1,900" });
    expect(await s.ver(id)).toMatchObject({ costo: "100.0000" });
    await editar({ pagadoAntes: "" });
    expect(await s.ver(id)).toMatchObject({ costo: "-1233.3400", deuda: { montoOriginal: "1900.0000", pagadoAntes: "0.0000" } });
    expect(await falla(editar({ montoOriginal: "0" }))).toMatch(/mayor que 0/);
    // Con comisiones dentro del saldo no se inventa nada.
    expect(await s.ver(await s.crear({ nombre: "Otra", montoOriginal: "1000", saldoInicial: "1080" }))).toMatchObject({ costo: "80.0000", deuda: { pagadoAntes: "0.0000" } });
    await s.cuadra();
  });

  it("CP-98: corregir el saldo inicial después del corte no suma el viejo y el nuevo", async () => {
    const s = await nuevo();
    const id = await s.tarjeta({ saldoInicial: "11652" });
    expect((await s.estados(id))[0]).toMatchObject({ saldo: "11652.0000" });
    const [t] = await sql<{ id: string }[]>`SELECT id FROM transaccion WHERE producto_destino_id = ${id}`;
    const ajuste = { tipo: "Ajuste", productoId: id, sentido: "sube", monto: "10000", fecha: "2026-01-15", notas: "Saldo inicial" };
    await s.corregir(t!.id, ajuste);
    expect((await s.estados(id))[0]).toMatchObject({ saldo: "10000.0000", saldoHoy: "10000.0000" });
    expect(await saldo(sql, "deuda", id)).toBe("10000.0000");
    // Cuadrar en esa fecha compara con el saldo ya corregido.
    const cuadrar = (saldoReal: string) => s.como((db) => cuadrarSaldo(db, s.perfilId, id, { saldoReal, fecha: "2026-02-10", nota: "Banco" }, HOY));
    expect(await cuadrar("10000")).toBeNull();
    expect(await cuadrar("10050")).toMatchObject({ diferencia: "50.0000" });
    // Mover una compra a otra tarjeta la quita del corte de la primera y la pone en el de la segunda.
    const otra = await s.tarjeta({ nombre: "Azul" });
    const compra = await s.mover(s.compra(id, { meses: "", monto: "700" }));
    await s.estados(otra);
    await s.corregir(compra, s.compra(otra, { meses: "", monto: "700" }));
    expect([(await s.estados(id))[0]!.saldo, (await s.estados(otra))[0]!.saldo]).toEqual(["10050.0000", "700.0000"]);
    await s.cuadra();
  });
});
