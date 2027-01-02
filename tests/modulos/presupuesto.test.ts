/**
 * EP-8 y EP-9 completas, con la sesión de la persona (RLS). Escenarios CP-14, CP-25, CP-26, CP-36 a CP-43, CP-51 a CP-55, CP-63, CP-73 a
 * CP-75, CP-84, CP-85 y PM-07.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { crearCliente } from "@/db/cliente";
import { comoUsuario } from "@/db/sesion";
import type { Db } from "@/db/tipos";
import { mensajeDeRechazo } from "@/lib/mensajes";
import { confirmarEstadoCuenta, estadosDeCuenta } from "@/modules/deudas/estadosCuenta";
import { crearDeuda, type NuevaDeuda } from "@/modules/deudas/deudas";
import { metaPropuesta } from "@/modules/metas/catalogos";
import { cambiarEstadoMeta, crearMeta, detalleMeta, editarMeta, listarMetas, type DatosMeta } from "@/modules/metas/metas";
import { opcionesMeta } from "@/modules/metas/vinculo";
import { agregarConcepto, editarConcepto, generarPlaneadas, ponerAlCorriente, quitarConcepto, recuperarConcepto, type DatosConcepto } from "@/modules/presupuesto/conceptos";
import { agregarServicios, cerrarPresupuesto, crearPresupuesto, movimientosDelPlan, pendientesDelMes, reabrirPresupuesto, verConcepto, verPresupuesto } from "@/modules/presupuesto/presupuestos";
import { crearApartado } from "@/modules/productos/apartados";
import { crearCuenta } from "@/modules/productos/cuentas";
import { guardarTipoCambio } from "@/modules/productos/tipoCambio";
import { registrarCobro } from "@/modules/reparto/porCobrar";
import { guardarReparto } from "@/modules/reparto/reglas";
import { crearServicio } from "@/modules/servicios/servicios";
import { COMPARTIDO } from "@/modules/transacciones/catalogos";
import { detalleMovimiento, listarMovimientos } from "@/modules/transacciones/consultas";
import { corregirMovimiento, deshacerMovimiento } from "@/modules/transacciones/correcciones";
import { clasificarMovimiento, registrarMovimiento, type NuevoMovimiento } from "@/modules/transacciones/movimientos";
import { anularPlaneado, confirmarPlaneado } from "@/modules/transacciones/planeadas";
import { conectar, crearPerfil, diferencias, rechaza, saldo, type Sql } from "../db/ayudantes";

const HOY = "2027-01-20";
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
  await como((db) => guardarReparto(db, p.perfilId, { [p.a]: "60", [p.b]: "40" }));
  const abrir = (nombre: string, saldoInicial: string, moneda = "MXN") =>
    como((db) => crearCuenta(db, p.perfilId, { nombre, tipoCuenta: "Efectivo", moneda, titulares: { [p.a]: "100" }, saldoInicial, fechaSaldo: "2027-01-01" }, "2027-01-01"));
  const cuenta = await abrir("Nómina", "50000");
  const cat = { comida: await p.categoria("Alimentación"), nomina: await p.categoria("Nómina"), ahorro: await p.categoria("Ahorro"), deuda: await p.categoria("Deuda"), otro: await p.categoria("Otro") };
  const mover = async (c: Partial<NuevoMovimiento>, hoy = HOY) =>
    (await como((db) => registrarMovimiento(db, p.perfilId, { tipo: "Gasto", productoId: cuenta, monto: "100", fecha: hoy, categoriaId: cat.comida, deQuien: p.a, ...c }, hoy))).id;
  const meta = (c: Partial<DatosMeta> = {}, hoy = HOY) => como((db) => crearMeta(db, p.perfilId, { nombre: "Viaje", deQuien: COMPARTIDO, objetivo: "20000", prioridad: "Alta", estrategia: "Libre", ...c }, hoy));
  const verMeta = async (id: string) => (await como((db) => detalleMeta(db, p.perfilId, id)))!;
  const crear = (periodo = "2027-01", copiar = false, hoy = HOY) => como((db) => crearPresupuesto(db, p.perfilId, periodo, copiar, hoy));
  const ver = async (periodo = "2027-01", hoy = HOY, miembro?: string) => (await como((db) => verPresupuesto(db, p.perfilId, periodo, hoy, miembro)))!;
  const concepto = (presupuestoId: string, c: Partial<DatosConcepto> = {}) =>
    como((db) => agregarConcepto(db, p.perfilId, presupuestoId, { tipo: "GastoOperativo", nombre: "Gasolina", monto: "500", categoriaId: cat.comida, deQuien: p.a, periodicidad: "Mensual", productoId: cuenta, ...c }));
  const de = async (id: string, periodo = "2027-01", hoy = HOY) => (await ver(periodo, hoy)).conceptos.find((c) => c.id === id)!;
  const generar = (presupuestoId: string, hoy: string, id?: string) => como((db) => generarPlaneadas(db, p.perfilId, presupuestoId, hoy, id));
  const deshacer = (id: string, monto: string, caso = "devuelto", hoy = HOY) => como((db) => deshacerMovimiento(db, p.perfilId, id, { caso, fecha: hoy, monto }, hoy));
  const planeadas = async (conceptoId: string) => (await sql<{ id: string; fecha: string; monto: string }[]>`SELECT id, fecha_esperada::text AS fecha, monto_esperado::text AS monto FROM transaccion WHERE concepto_presupuestal_id = ${conceptoId} AND estado_transaccion = 'Planeada' ORDER BY 2`);
  const cuadra = async () => expect(await diferencias(sql, p)).toHaveLength(0);
  return { ...p, como, abrir, cuenta, cat, mover, meta, verMeta, crear, ver, concepto, de, generar, deshacer, planeadas, cuadra };
}

const falla = async (promesa: Promise<unknown>) => {
  const error = await promesa.then(() => null, (e: unknown) => e);
  expect(error, "se esperaba un rechazo").not.toBeNull();
  const mensaje = mensajeDeRechazo(error);
  expect(mensaje, String((error as { cause?: unknown }).cause ?? error)).not.toBeNull();
  return mensaje;
};

describe("EP-8 · metas", () => {
  async function conApartado() {
    const s = await nuevo();
    const apartado = await s.como((db) => crearApartado(db, s.perfilId, s.cuenta, { nombre: "Viaje", monto: "" }, HOY));
    const viaje = await s.meta({ destinoId: apartado });
    const aportar = (monto: string, c: Partial<NuevoMovimiento> = {}) => s.mover({ tipo: "Transferencia", destinoId: apartado, monto, categoriaId: s.cat.ahorro, meta: { metaId: viaje }, ...c });
    const retirar = (monto: string, c: Partial<NuevoMovimiento> = {}) => s.mover({ tipo: "Transferencia", productoId: apartado, destinoId: s.cuenta, monto, categoriaId: s.cat.ahorro, meta: { metaId: viaje }, ...c });
    return { ...s, apartado, viaje, aportar, retirar };
  }

  it("CP-36 a CP-39 y CP-41: aportar, retirar, no pasarse y deshacer una parte", async () => {
    const s = await conApartado();
    const aporte = await s.aportar("5000");
    expect(await s.verMeta(s.viaje)).toMatchObject({ acumulado: "5000.0000", faltante: "15000.0000", avance: "25.00", alcanzada: false });
    await s.retirar("2000");
    expect(await s.verMeta(s.viaje)).toMatchObject({ acumulado: "3000.0000", avance: "15.00" });
    await s.mover({ tipo: "Transferencia", destinoId: s.apartado, monto: "2000", categoriaId: s.cat.ahorro });
    expect(await falla(s.retirar("4000"))).toMatch(/menos de cero/);
    await s.mover({ tipo: "Transferencia", productoId: s.apartado, destinoId: s.cuenta, monto: "4000", categoriaId: s.cat.ahorro });
    expect((await s.verMeta(s.viaje)).acumulado).toBe("3000.0000");
    await s.deshacer(aporte, "1000");
    const m = await s.verMeta(s.viaje);
    expect(m.acumulado).toBe("2000.0000");
    expect(m.movimientos.map((x) => [x.sentido, x.monto])).toEqual(expect.arrayContaining([["Aportacion", "4000.0000"], ["Retiro", "2000.0000"]]));
    await s.cuadra();
  });

  it("CP-40: sin destino, la persona dice si suma o resta", async () => {
    const s = await nuevo();
    const bici = await s.meta({ nombre: "Bici", objetivo: "8000" });
    await s.mover({ tipo: "Ingreso", monto: "1000", categoriaId: s.cat.nomina, meta: { metaId: bici } });
    const otra = await s.abrir("Ahorro", "1000");
    const t: Partial<NuevoMovimiento> = { tipo: "Transferencia", destinoId: otra, monto: "300", categoriaId: s.cat.ahorro };
    expect(await falla(s.mover({ ...t, meta: { metaId: bici } }))).toMatch(/Elige si es una aportación/);
    await s.mover({ ...t, meta: { metaId: bici, sentido: "Retiro" } });
    expect((await s.verMeta(bici)).acumulado).toBe("700.0000");
    await s.cuadra();
  });

  it("CP-42 y HU-09: solo ingresos y transferencias que tocan su destino; la base también lo cuida", async () => {
    const s = await conApartado();
    expect(await falla(s.mover({ meta: { metaId: s.viaje } }))).toMatch(/Solo un ingreso o una transferencia/);
    const otra = await s.abrir("Otra", "0");
    expect(await falla(s.mover({ tipo: "Transferencia", destinoId: otra, monto: "50", categoriaId: s.cat.ahorro, meta: { metaId: s.viaje } }))).toMatch(/no entra ni sale/);
    const suelto = await s.mover({ tipo: "Transferencia", destinoId: s.apartado, monto: "50", categoriaId: s.cat.ahorro });
    await rechaza(sql`UPDATE transaccion SET meta_financiera_id = ${s.viaje}, sentido_meta = 'Retiro' WHERE id = ${suelto}`, "SIFM4");
  });

  it("HU-09: ligar, cambiar y quitar la meta de algo ya registrado mueve los acumulados", async () => {
    const s = await conApartado();
    const t = await s.mover({ tipo: "Transferencia", destinoId: s.apartado, monto: "800", categoriaId: s.cat.ahorro });
    const clasificar = (metaId: string, sentido?: string) => s.como((db) => clasificarMovimiento(db, s.perfilId, t, { categoriaId: s.cat.ahorro, meta: { metaId, sentido } }));
    await clasificar(s.viaje);
    expect((await s.verMeta(s.viaje)).acumulado).toBe("800.0000");
    const libre = await s.meta({ nombre: "Libre" });
    await clasificar(libre, "Aportacion");
    expect([(await s.verMeta(s.viaje)).acumulado, (await s.verMeta(libre)).acumulado]).toEqual(["0.0000", "800.0000"]);
    expect(await falla(clasificar(libre, "Retiro"))).toMatch(/menos de cero/);
    await s.cuadra();
    await clasificar("");
    expect((await s.verMeta(libre)).acumulado).toBe("0.0000");
    await clasificar(s.viaje);
    await s.deshacer(t, "100");
    expect(await falla(clasificar(""))).toMatch(/ya se corrigió o se deshizo/);
    await rechaza(sql`UPDATE transaccion SET meta_financiera_id = NULL, sentido_meta = NULL WHERE id = ${t}`, "SIFM6");
    await s.cuadra();
  });

  it("HU-09: se propone la meta si su destino es de una sola activa", async () => {
    const s = await conApartado();
    const metas = () => s.como((db) => opcionesMeta(db, s.perfilId));
    expect(metaPropuesta(await metas(), s.cuenta, s.apartado)).toBe(s.viaje);
    expect(metaPropuesta(await metas(), s.cuenta)).toBe("");
    await s.meta({ nombre: "Otra", destinoId: s.apartado });
    expect(metaPropuesta(await metas(), s.apartado)).toBe("");
  });

  it("CP-43: superarla sugiere cumplirla, y una reversión ofrece regresarla", async () => {
    const s = await conApartado();
    await s.aportar("19000");
    expect(await falla(s.como((db) => cambiarEstadoMeta(db, s.perfilId, s.viaje, "Cumplida", HOY)))).toMatch(/Aún no llega/);
    const ultima = await s.aportar("2000");
    expect(await s.verMeta(s.viaje)).toMatchObject({ acumulado: "21000.0000", avance: "105.00", excedente: "1000.0000", faltante: "0.0000", alcanzada: true });
    await s.como((db) => cambiarEstadoMeta(db, s.perfilId, s.viaje, "Cumplida", HOY));
    await s.deshacer(ultima, "2000");
    expect(await s.verMeta(s.viaje)).toMatchObject({ acumulado: "19000.0000", estado: "Cumplida", yaNoAlcanza: true });
    await s.como((db) => cambiarEstadoMeta(db, s.perfilId, s.viaje, "Activa", HOY));
    expect((await s.verMeta(s.viaje)).yaNoAlcanza).toBe(false);
  });

  it("corregir una aportación conserva su meta, y la suelta si ya no entra a su destino", async () => {
    const s = await conApartado();
    const t = await s.aportar("500");
    const datos = { tipo: "Transferencia", productoId: s.cuenta, destinoId: s.apartado, monto: "700", fecha: HOY, categoriaId: s.cat.ahorro };
    const { id } = await s.como((db) => corregirMovimiento(db, s.perfilId, t, datos, HOY));
    expect((await s.verMeta(s.viaje)).acumulado).toBe("700.0000");
    const otra = await s.abrir("Otra", "0");
    const r = await s.como((db) => corregirMovimiento(db, s.perfilId, id, { ...datos, destinoId: otra }, HOY));
    expect((await s.verMeta(s.viaje)).acumulado).toBe("0.0000");
    expect((await s.como((db) => detalleMovimiento(db, s.perfilId, r.id)))!.meta).toBeUndefined();
    await s.cuadra();
  });

  it("una meta en dólares suma los dólares que llegaron, también al deshacer", async () => {
    const s = await nuevo();
    const usd = await s.abrir("Dólares", "0", "USD");
    const meta = await s.meta({ nombre: "Fondo", destinoId: usd, objetivo: "1000" });
    const t = await s.mover({ tipo: "Transferencia", destinoId: usd, monto: "1700", montoDestino: "100", categoriaId: s.cat.ahorro, meta: { metaId: meta } });
    expect(await s.verMeta(meta)).toMatchObject({ moneda: "USD", acumulado: "100.0000", avance: "10.00" });
    await s.como((db) => deshacerMovimiento(db, s.perfilId, t, { caso: "devuelto", fecha: HOY, monto: "850", montoDestino: "50" }, HOY));
    expect((await s.verMeta(meta)).acumulado).toBe("50.0000");
    expect(await falla(s.como((db) => editarMeta(db, s.perfilId, meta, { nombre: "Fondo", deQuien: COMPARTIDO, objetivo: "1000", prioridad: "Alta", estrategia: "Libre", destinoId: s.cuenta }, HOY)))).toMatch(/misma moneda/);
    await s.cuadra();
  });

  it("HU-01 y HU-08: valida lo que se captura y filtra", async () => {
    const s = await nuevo();
    expect(await falla(s.meta({ objetivo: "0" }))).toMatch(/mayor que 0/);
    expect(await falla(s.meta({ estrategia: "Programada", aportacion: "100", periodicidad: "Mensual" }))).toMatch(/primera aportación/);
    const mia = await s.meta({ nombre: "Mía", deQuien: s.a, prioridad: "Baja" });
    await s.meta({ nombre: "Nuestra" });
    const nombres = async (f: Parameters<typeof listarMetas>[2]) => (await s.como((db) => listarMetas(db, s.perfilId, f))).metas.map((m) => m.nombre);
    expect(await nombres({})).toEqual(["Nuestra", "Mía"]);
    expect(await nombres({ deQuien: COMPARTIDO })).toEqual(["Nuestra"]);
    expect(await nombres({ deQuien: s.a })).toEqual(["Mía"]);
    await s.como((db) => cambiarEstadoMeta(db, s.perfilId, mia, "Cancelada", HOY));
    expect(await nombres({})).toEqual(["Nuestra"]);
    expect(await nombres({ estado: "Cancelada" })).toEqual(["Mía"]);
  });
});

describe("EP-9 · conceptos y planeadas", () => {
  const fechas = (inicio: string, periodicidad: string, periodo: string) =>
    sql<{ f: string }[]>`SELECT fecha::text AS f FROM sif.ocurrencias_mes(${inicio}::date, NULL, ${periodicidad}::periodicidad, ${periodo})`.then((r) => r.map((x) => x.f.slice(5)));

  it("CP-51 y CP-84: las fechas de cada mes se cuentan desde la primera", async () => {
    expect(await fechas("2027-01-04", "Semanal", "2027-01")).toEqual(["01-04", "01-11", "01-18", "01-25"]);
    expect(await fechas("2027-01-01", "Semanal", "2027-01")).toHaveLength(5);
    expect(await fechas("2027-01-31", "Mensual", "2027-02")).toEqual(["02-28"]);
    expect(await fechas("2027-01-31", "Mensual", "2027-03")).toEqual(["03-31"]);
    expect(await fechas("2027-01-10", "Quincenal", "2027-01")).toEqual(["01-15", "01-31"]);
    expect(await fechas("2027-01-01", "Catorcenal", "2027-01")).toHaveLength(3);
    expect(await fechas("2027-01-01", "Catorcenal", "2027-02")).toHaveLength(2);
    expect(await fechas("2020-02-29", "Anual", "2027-02")).toEqual(["02-28"]);
    expect(await fechas("2026-11-30", "Trimestral", "2027-02")).toEqual(["02-28"]);
    expect(await fechas("2027-02-01", "Semanal", "2027-01")).toEqual([]);
  });

  it("CP-51 y CP-52: una planeada por fecha, sin repetir, con lo del concepto; lo que ya pasó no se anota", async () => {
    const s = await nuevo();
    const enero = await s.crear();
    const gas = await s.concepto(enero, { periodicidad: "Semanal", fecha: "2027-01-04", deQuien: COMPARTIDO });
    expect(await s.de(gas)).toMatchObject({ veces: 4, esperado: "2000.0000" });
    expect(await s.generar(enero, "2027-01-11")).toEqual({ anotados: 3, pasados: 1, sinCuenta: [] });
    expect((await s.planeadas(gas)).map((x) => x.fecha)).toEqual(["2027-01-11", "2027-01-18", "2027-01-25"]);
    expect((await s.generar(enero, "2027-01-11")).anotados).toBe(0);
    const [una] = await s.planeadas(gas);
    const [t] = await sql`SELECT ambito, origen_ocurrencia, categoria_id FROM transaccion WHERE id = ${una!.id}`;
    expect(t).toMatchObject({ ambito: "Compartido", origen_ocurrencia: "ConceptoPresupuestal", categoria_id: s.cat.comida });
    // CP-63: una anulada se puede volver a anotar.
    await s.como((db) => anularPlaneado(db, s.perfilId, una!.id));
    expect((await s.generar(enero, "2027-01-11")).anotados).toBe(1);
  });

  it("sin cuenta no se puede anotar, y lo dice", async () => {
    const s = await nuevo();
    const enero = await s.crear();
    await s.concepto(enero, { productoId: "", fecha: "2027-01-25" });
    expect(await s.generar(enero, HOY)).toEqual({ anotados: 0, pasados: 0, sinCuenta: ["Gasolina"] });
  });

  it("HU-03: cambiar el monto ofrece actualizar lo planeado", async () => {
    const s = await nuevo();
    const enero = await s.crear();
    const gas = await s.concepto(enero, { fecha: "2027-01-25" });
    await s.generar(enero, HOY);
    await s.como((db) => editarConcepto(db, s.perfilId, gas, { tipo: "", nombre: "Gasolina", monto: "650", categoriaId: s.cat.comida, deQuien: s.a, periodicidad: "Mensual", fecha: "2027-01-25", productoId: s.cuenta }));
    expect(await s.de(gas)).toMatchObject({ esperado: "650.0000", planeados: 1, distintos: 1 });
    await s.como((db) => ponerAlCorriente(db, s.perfilId, gas, HOY));
    expect((await s.de(gas)).distintos).toBe(0);
    expect((await s.planeadas(gas))[0]!.monto).toBe("650.0000");
  });

  it("HU-04: sin movimientos se borra; con ellos se cancela y se puede anular lo planeado", async () => {
    const s = await nuevo();
    const enero = await s.crear();
    const quitar = (id: string, anular = true) => s.como((db) => quitarConcepto(db, s.perfilId, id, anular));
    expect(await quitar(await s.concepto(enero))).toBe("borrado");
    const gas = await s.concepto(enero, { fecha: "2027-01-25" });
    await s.generar(enero, HOY);
    expect(await quitar(gas)).toBe("cancelado");
    expect(await s.planeadas(gas)).toHaveLength(0);
    expect(await s.de(gas)).toMatchObject({ activo: false, esperado: "0.0000" });
    await s.como((db) => recuperarConcepto(db, s.perfilId, gas));
    expect((await s.de(gas)).activo).toBe(true);
  });

  it("CP-75: nada de otro perfil", async () => {
    const [s, otro] = [await nuevo(), await nuevo()];
    const [enero, ajeno] = [await s.crear(), await otro.crear()];
    expect(await falla(s.concepto(enero, { categoriaId: otro.cat.comida }))).toMatch(/categoría/);
    expect(await falla(s.concepto(enero, { deQuien: otro.a }))).toMatch(/de quién/);
    expect(await falla(s.concepto(ajeno))).toMatch(/no existe/);
    const suyo = await otro.concepto(ajeno);
    expect(await falla(s.mover({ concepto: { conceptoId: suyo } }))).toMatch(/no existe/);
    expect(await falla(s.como((db) => editarMeta(db, s.perfilId, randomUUID(), { nombre: "x", deQuien: s.a, objetivo: "1", prioridad: "Alta", estrategia: "Libre" }, HOY)))).toMatch(/no existe/);
  });
});

describe("EP-9 HU-06 · el plan contra lo real", () => {
  it("cada gasto cuenta una vez: por su categoría, la más específica y la de su miembro", async () => {
    const s = await nuevo();
    const enero = await s.crear();
    const comida = await s.concepto(enero, { nombre: "Comida", monto: "3000", deQuien: COMPARTIDO });
    await s.mover({ monto: "1000", deQuien: COMPARTIDO });
    expect(await s.de(comida)).toMatchObject({ esperado: "3000.0000", real: "1000.0000" });
    const deB = await s.concepto(enero, { nombre: "Comida de B", monto: "500", deQuien: s.b });
    await s.mover({ monto: "200", deQuien: s.b });
    expect([(await s.de(comida)).real, (await s.de(deB)).real]).toEqual(["1000.0000", "200.0000"]);
    // Dos iguales: en ninguno, hasta que la persona elige.
    const otra = await s.concepto(enero, { nombre: "Despensa", monto: "800", deQuien: COMPARTIDO });
    const v = await s.ver();
    expect(v.cuentas.Gasto).toEqual({ esperado: "4300.0000", real: "1200.0000", fuera: "1000.0000" });
    const [suelto] = await s.como((db) => movimientosDelPlan(db, s.perfilId, enero, { fuera: "Gasto" }));
    await s.como((db) => clasificarMovimiento(db, s.perfilId, suelto!.id, { categoriaId: s.cat.comida, concepto: { conceptoId: otra } }));
    expect((await s.de(otra)).real).toBe("1000.0000");
    expect((await s.ver()).cuentas.Gasto.fuera).toBe("0.0000");
  });

  it("CP-25, CP-26 y CP-85: neto de devoluciones y con el monto corregido", async () => {
    const s = await nuevo();
    const enero = await s.crear();
    const gas = await s.concepto(enero, { monto: "3000" });
    const t = await s.mover({ monto: "1000" });
    await s.deshacer(t, "200");
    expect(await s.de(gas)).toMatchObject({ real: "800.0000" });
    expect((await s.ver()).cuentas.Ingreso.real).toBe("0.0000");
    const semanal = await s.concepto(enero, { nombre: "Camión", categoriaId: s.cat.otro, periodicidad: "Semanal", fecha: "2027-01-04" });
    await s.generar(enero, "2027-01-11", semanal);
    const [p11] = await s.planeadas(semanal);
    const datos = { tipo: "Gasto", productoId: s.cuenta, monto: "500", fecha: "2027-01-11", categoriaId: s.cat.otro, deQuien: s.a };
    await s.como((db) => confirmarPlaneado(db, s.perfilId, p11!.id, datos, HOY));
    await s.como((db) => corregirMovimiento(db, s.perfilId, p11!.id, { ...datos, monto: "520" }, HOY));
    expect(await s.de(semanal)).toMatchObject({ real: "520.0000", esperado: "2000.0000" });
    expect((await s.generar(enero, "2027-01-11", semanal)).anotados).toBe(0);
  });

  it("CP-53 y CP-54: el servicio cuenta en lo suyo; traspasos, ajustes y cobros no cuentan", async () => {
    const s = await nuevo();
    const internet = await s.como((db) => crearServicio(db, s.perfilId, { nombre: "Internet", proveedor: { nombre: "Telmex" }, tipo: "Internet", importe: "600", moneda: "MXN", fechaPago: "2027-01-25", periodicidad: "Mensual", productoId: s.cuenta, categoriaId: s.cat.comida, deQuien: s.a, necesidad: "Importante" }, HOY));
    const enero = await s.crear();
    expect((await s.ver()).serviciosFuera.map((x) => x.nombre)).toEqual(["Internet"]);
    expect(await s.como((db) => agregarServicios(db, s.perfilId, enero))).toEqual({ agregados: 1, fuera: [] });
    const c = (await s.ver()).conceptos[0]!;
    expect(c).toMatchObject({ nombre: "Internet", esperado: "600.0000", veces: 1 });
    expect(await falla(s.concepto(enero, { tipo: "Servicio", servicioId: internet }))).toMatch(/Ya está en el presupuesto/);
    const comida = await s.concepto(enero, { nombre: "Comida" });
    await s.mover({ monto: "620", servicio: { servicioId: internet, ocurrencia: "2027-01-25" } });
    expect([(await s.de(c.id)).real, (await s.de(comida)).real]).toEqual(["620.0000", "0.0000"]);
    expect((await s.generar(enero, HOY, c.id)).anotados).toBe(0);

    const otra = await s.abrir("Otra", "0");
    await s.mover({ tipo: "Transferencia", destinoId: otra, monto: "1000", categoriaId: s.cat.otro });
    await s.mover({ tipo: "Ajuste", sentido: "baja", monto: "150", notas: "cuadre" });
    await s.mover({ monto: "1000", porCobrar: [{ contraparte: { nombre: "Primo" }, monto: "300" }] });
    const [debe] = (await sql<{ id: string }[]>`SELECT id FROM cuenta_por_cobrar WHERE perfil_id = ${s.perfilId}`);
    await s.como((db) => registrarCobro(db, s.perfilId, debe!.id, { monto: "300", productoId: s.cuenta, fecha: HOY }, HOY));
    const v = await s.ver();
    // Lo que debe el primo no es gasto del hogar, ni su pago un ingreso (CP-14).
    expect([v.cuentas.Ingreso.real, v.cuentas.Gasto.real]).toEqual(["0.0000", "1320.0000"]);
  });

  it("disponible y la parte de cada quien, con el reparto de siempre", async () => {
    const s = await nuevo();
    const enero = await s.crear();
    await s.concepto(enero, { tipo: "IngresoEsperado", nombre: "Sueldo", monto: "20000", categoriaId: s.cat.nomina });
    await s.concepto(enero, { nombre: "Comida", monto: "5000", deQuien: COMPARTIDO });
    await s.concepto(enero, { tipo: "AhorroProgramado", nombre: "Colchón", monto: "1000", deQuien: COMPARTIDO, destinoId: await s.abrir("Ahorro", "0") });
    await s.mover({ monto: "1000", deQuien: COMPARTIDO });
    expect((await s.ver()).disponible).toEqual({ esperado: "14000.0000", real: "-1000.0000" });
    const b = await s.ver("2027-01", HOY, s.b);
    expect(b.cuentas).toMatchObject({ Ingreso: { esperado: "0.0000" }, Gasto: { esperado: "2000.0000", real: "400.0000" }, Ahorro: { esperado: "400.0000" } });
    expect(b.conceptos.map((c) => c.nombre)).toEqual(["Colchón", "Comida"]);
    expect((await s.ver("2027-01", HOY, s.a)).disponible.esperado).toBe("16400.0000");
  });

  it("los dólares se suman al tipo de cambio de su día; sin ninguno, se avisa", async () => {
    const s = await nuevo();
    const usd = await s.abrir("Dólares", "500", "USD");
    await s.crear();
    await s.mover({ productoId: usd, monto: "10" });
    expect(await s.ver()).toMatchObject({ sinCambio: 1, cuentas: { Gasto: { real: "0.0000" } } });
    await s.como((db) => guardarTipoCambio(db, s.perfilId, "2027-01-15", "17.5", HOY));
    expect(await s.ver()).toMatchObject({ sinCambio: 0, cuentas: { Gasto: { real: "175.0000" } } });
  });

  it("un movimiento se liga solo a un renglón de su tipo, y el listado los encuentra", async () => {
    const s = await nuevo();
    const enero = await s.crear();
    const sueldo = await s.concepto(enero, { tipo: "IngresoEsperado", nombre: "Sueldo", categoriaId: s.cat.nomina });
    expect(await falla(s.mover({ concepto: { conceptoId: sueldo } }))).toMatch(/no corresponde/);
    await s.mover({ tipo: "Ingreso", categoriaId: s.cat.otro, concepto: { conceptoId: sueldo } });
    expect((await s.de(sueldo)).real).toBe("100.0000");
    expect((await s.como((db) => listarMovimientos(db, s.perfilId, { vinculo: "presupuesto" }))).total).toBe(1);
  });
});

describe("EP-9 HU-01 y HU-02 · metas y deudas en el presupuesto", () => {
  const programada = (aportacion: string): Partial<DatosMeta> => ({ estrategia: "Programada", aportacion, periodicidad: "Mensual", inicio: "2027-01-25" });

  it("CP-74: la aportación entra sola, una vez, y se pausa con la meta", async () => {
    const s = await nuevo();
    const datos = { nombre: "Viaje", deQuien: COMPARTIDO, objetivo: "20000", prioridad: "Alta", estrategia: "Programada", periodicidad: "Mensual", inicio: "2027-01-25", destinoId: await s.abrir("Viaje", "0"), origenId: s.cuenta };
    const viaje = await s.meta({ ...datos, aportacion: "1000" }, "2027-01-05");
    const enero = await s.crear("2027-01", false, "2027-01-06");
    const [c] = (await s.ver()).conceptos;
    expect(c).toMatchObject({ nombre: "Viaje", tipo: "AhorroProgramado", esperado: "1000.0000", metaId: viaje });
    await s.como((db) => editarMeta(db, s.perfilId, viaje, { ...datos, aportacion: "1200" }, HOY));
    expect((await s.ver()).conceptos).toMatchObject([{ id: c!.id, esperado: "1200.0000" }]);
    expect(await falla(s.como((db) => quitarConcepto(db, s.perfilId, c!.id, false)))).toMatch(/viene de una meta/);
    // Se anota, se confirma y suma a la meta y al presupuesto, una sola vez.
    expect((await s.generar(enero, HOY)).anotados).toBe(1);
    const [t] = await s.planeadas(c!.id);
    await s.como((db) => confirmarPlaneado(db, s.perfilId, t!.id, { tipo: "", productoId: s.cuenta, destinoId: datos.destinoId, monto: "1200", fecha: HOY, categoriaId: s.cat.ahorro }, HOY));
    expect((await s.verMeta(viaje)).acumulado).toBe("1200.0000");
    expect((await s.ver()).cuentas.Ahorro).toEqual({ esperado: "1200.0000", real: "1200.0000", fuera: "0.0000" });
    await s.crear("2027-02", true);
    expect((await s.ver("2027-02")).conceptos).toMatchObject([{ nombre: "Viaje", esperado: "1200.0000" }]);
    await s.como((db) => cambiarEstadoMeta(db, s.perfilId, viaje, "Pausada", HOY));
    expect((await s.ver("2027-02")).conceptos).toMatchObject([{ activo: false }]);
    await s.crear("2027-03", true);
    expect((await s.ver("2027-03")).conceptos).toHaveLength(0);
    await s.como((db) => cambiarEstadoMeta(db, s.perfilId, viaje, "Activa", HOY));
    expect((await s.ver("2027-03")).conceptos).toMatchObject([{ activo: true }]);
    await s.cuadra();
  });

  it("HU-04 y retiros: pasar a Libre cancela el renglón; un retiro resta del ahorro del mes", async () => {
    const s = await nuevo();
    const viaje = await s.meta(programada("1000"));
    await s.crear();
    await s.mover({ tipo: "Ingreso", monto: "900", categoriaId: s.cat.nomina, meta: { metaId: viaje } });
    await s.mover({ tipo: "Transferencia", destinoId: await s.abrir("Otra", "0"), monto: "300", categoriaId: s.cat.ahorro, meta: { metaId: viaje, sentido: "Retiro" } });
    expect((await s.ver()).cuentas).toMatchObject({ Ahorro: { real: "600.0000", fuera: "0.0000" }, Ingreso: { real: "900.0000" } });
    await s.como((db) => editarMeta(db, s.perfilId, viaje, { nombre: "Viaje", deQuien: COMPARTIDO, objetivo: "20000", prioridad: "Alta", estrategia: "Libre", sugerido: "500" }, HOY));
    expect((await s.ver()).conceptos).toMatchObject([{ activo: false }]);
  });

  const tarjeta = (s: Awaited<ReturnType<typeof nuevo>>, c: Partial<NuevaDeuda> = {}) =>
    s.como((db) => crearDeuda(db, s.perfilId, { nombre: "Tarjeta B", tipo: "TarjetaCredito", moneda: "MXN", titulares: { [s.a]: "100" }, contraparte: { nombre: "Banco" }, limiteCredito: "20000", diaCorte: "10", diaLimite: "28", saldoInicial: "4500", fechaSaldo: "2027-01-01", ...c } as NuevaDeuda, "2027-01-15"));

  it("CP-73: al copiar, Pago Objetivo conserva su monto y Liquidación toma el saldo; después se ofrece actualizar", async () => {
    const s = await nuevo();
    const [b, auto] = [await tarjeta(s), await tarjeta(s, { nombre: "Préstamo auto", tipo: "CreditoPersonal", limiteCredito: "", diaCorte: "", diaLimite: "", saldoInicial: "90000", montoOriginal: "90000" } as Partial<NuevaDeuda>)];
    const febrero = await s.crear("2027-02", false, "2027-02-02");
    await s.concepto(febrero, { tipo: "Deuda", nombre: "", monto: "3000", deudaId: auto, modalidad: "PagoObjetivo" });
    const liquidar = await s.concepto(febrero, { tipo: "Deuda", nombre: "", monto: "", deudaId: b, modalidad: "Liquidacion" });
    expect(await s.de(liquidar, "2027-02", "2027-02-02")).toMatchObject({ nombre: "Tarjeta B", esperado: "4500.0000", montoHoy: null });
    expect(await falla(s.concepto(febrero, { tipo: "Deuda", deudaId: auto, modalidad: "PagoMinimo" }))).toMatch(/Solo una tarjeta/);
    await s.mover({ productoId: b, monto: "700", fecha: "2027-02-20" }, "2027-02-20");
    const marzo = await s.crear("2027-03", true, "2027-03-01");
    const v = await s.ver("2027-03", "2027-03-01");
    expect(v.conceptos.map((c) => [c.nombre, c.esperado])).toEqual([["Préstamo auto", "3000.0000"], ["Tarjeta B", "5200.0000"]]);
    const id = v.conceptos[1]!.id;
    await s.como((db) => cerrarPresupuesto(db, s.perfilId, "2027-02", {}, "2027-03-01"));
    await s.como((db) => editarConcepto(db, s.perfilId, id, { tipo: "", deQuien: s.a, modalidad: "Liquidacion", productoId: s.cuenta, fecha: "2027-03-28" }));
    await s.generar(marzo, "2027-03-01", id);
    await s.mover({ productoId: b, monto: "300", fecha: "2027-03-10" }, "2027-03-10");
    expect(await s.de(id, "2027-03", "2027-03-10")).toMatchObject({ esperado: "5200.0000", montoHoy: "5500.0000" });
    await s.como((db) => ponerAlCorriente(db, s.perfilId, id, "2027-03-10"));
    expect(await s.de(id, "2027-03", "2027-03-10")).toMatchObject({ esperado: "5500.0000", montoHoy: null });
    expect((await s.planeadas(id))[0]!.monto).toBe("5500.0000");
    // Pagarla no cambia el plan, y el mes cerrado quedó como estaba.
    await s.mover({ tipo: "Transferencia", destinoId: b, monto: "5500", categoriaId: s.cat.deuda, fecha: "2027-03-12" }, "2027-03-12");
    expect(await s.de(id, "2027-03", "2027-03-12")).toMatchObject({ real: "5500.0000", montoHoy: null });
    expect((await s.de(liquidar, "2027-02", "2027-03-12")).esperado).toBe("4500.0000");
  });

  it("PM-07: Pago Mínimo toma el del estado de cuenta; un reembolso y el pago de otro mes no cuentan", async () => {
    const s = await nuevo();
    const t = await tarjeta(s, { saldoInicial: "12000" } as Partial<NuevaDeuda>);
    const febrero = await s.crear("2027-02", false, "2027-02-11");
    const c = await s.concepto(febrero, { tipo: "Deuda", nombre: "", monto: "", deudaId: t, modalidad: "PagoMinimo" });
    const [estado] = await s.como((db) => estadosDeCuenta(db, s.perfilId, t, "2027-02-11"));
    expect((await s.de(c, "2027-02", "2027-02-11")).esperado).toBe(estado!.minimo);
    await s.como((db) => confirmarEstadoCuenta(db, s.perfilId, estado!.id, { minimo: "1322.78" }));
    expect((await s.de(c, "2027-02", "2027-02-11")).montoHoy).toBe("1322.7800");
    const pagar = (monto: string, fecha: string) => s.mover({ tipo: "Transferencia", destinoId: t, monto, categoriaId: s.cat.deuda, fecha }, fecha);
    await pagar("1000", "2027-02-15");
    await s.mover({ tipo: "Ingreso", productoId: t, monto: "500", categoriaId: await s.categoria("Reembolsos"), fecha: "2027-02-20" }, "2027-02-20");
    await pagar("400", "2027-02-26");
    await pagar("50", "2027-03-01");
    expect((await s.de(c, "2027-02", "2027-03-02")).real).toBe("1400.0000");
  });
});

describe("EP-9 HU-07 y HU-08 · cerrar y reabrir", () => {
  it("CP-55: lo pendiente se anula o se pasa; cerrado no cambia; solo se reabre el más reciente", async () => {
    const s = await nuevo();
    const enero = await s.crear();
    const [gas, luz] = [await s.concepto(enero, { fecha: "2027-01-25" }), await s.concepto(enero, { nombre: "Luz", monto: "300", fecha: "2027-01-28", categoriaId: s.cat.otro })];
    await s.generar(enero, HOY);
    const DESPUES = "2027-02-02";
    const cerrar = (periodo: string, d: Record<string, string>, hoy = DESPUES) => s.como((db) => cerrarPresupuesto(db, s.perfilId, periodo, d, hoy));
    expect(await falla(cerrar("2027-01", {}, HOY))).toMatch(/todavía no termina/);
    const { pendientes } = (await s.como((db) => pendientesDelMes(db, s.perfilId, "2027-01")))!;
    expect(pendientes.map((x) => x.nombre)).toEqual(["Gasolina", "Luz"]);
    expect(await falla(cerrar("2027-01", { [pendientes[0]!.id]: "anular" }))).toMatch(/Elige qué pasa/);
    await rechaza(sql`UPDATE presupuesto SET estado = 'Cerrado' WHERE id = ${enero}`, "SIFV2");
    await cerrar("2027-01", { [pendientes[0]!.id]: "anular", [pendientes[1]!.id]: "mover" });
    // Febrero no existía: se creó copiando enero, y espera además lo que se le pasó.
    const febrero = await s.ver("2027-02", DESPUES);
    const suLuz = febrero.conceptos.find((c) => c.nombre === "Luz")!;
    expect(suLuz).toMatchObject({ esperado: "600.0000", planeados: 1 });
    expect(await s.planeadas(suLuz.id)).toMatchObject([{ id: pendientes[1]!.id, fecha: DESPUES }]);
    expect((await s.generar(febrero.id, DESPUES, suLuz.id)).anotados).toBe(1);

    expect(await falla(s.concepto(enero))).toMatch(/cerrado/);
    expect(await falla(s.como((db) => quitarConcepto(db, s.perfilId, gas, false)))).toMatch(/cerrado/);
    expect(await falla(s.mover({ concepto: { conceptoId: luz }, fecha: HOY }, DESPUES))).toMatch(/cerrado/);
    await rechaza(sql`UPDATE concepto_presupuestal SET monto_esperado = 1 WHERE id = ${luz}`, "SIFV1");

    await s.como((db) => reabrirPresupuesto(db, s.perfilId, enero));
    await cerrar("2027-01", {});
    const marzo = "2027-03-02";
    const quedan = (await s.como((db) => pendientesDelMes(db, s.perfilId, "2027-02")))!.pendientes;
    await cerrar("2027-02", Object.fromEntries(quedan.map((x) => [x.id, "anular"])), marzo);
    expect(await falla(s.como((db) => reabrirPresupuesto(db, s.perfilId, enero)))).toMatch(/último mes que cerraste/);
    const [b] = await sql`SELECT count(*)::int AS n FROM bitacora_cambio WHERE entidad = 'presupuesto' AND registro_id = ${enero} AND valor_nuevo ->> 'estado' = 'Abierto'`;
    expect(b!.n).toBeGreaterThanOrEqual(2);
  });

  it("lo que se pasa a un mes sin su renglón lo crea, sin volver a tocar; y no se copia al siguiente", async () => {
    const s = await nuevo();
    const enero = await s.crear();
    await s.concepto(enero, { nombre: "Regalo", fecha: "2027-01-28", soloEsteMes: true });
    await s.generar(enero, HOY);
    const [x] = (await s.como((db) => pendientesDelMes(db, s.perfilId, "2027-01")))!.pendientes;
    await s.como((db) => cerrarPresupuesto(db, s.perfilId, "2027-01", { [x!.id]: "mover" }, "2027-02-01"));
    expect((await s.ver("2027-02", "2027-02-01")).conceptos).toMatchObject([{ nombre: "Regalo", veces: 0, esperado: "500.0000" }]);
    await s.crear("2027-03", true, "2027-02-01");
    expect((await s.ver("2027-03", "2027-02-01")).conceptos).toHaveLength(0);
  });

  it("HU-01: uno por mes, y copiar necesita de dónde", async () => {
    const s = await nuevo();
    expect(await falla(s.crear("2027-01", true))).toMatch(/No hay un mes anterior/);
    await s.crear();
    expect(await falla(s.crear())).toMatch(/Ya hay un presupuesto/);
    expect(await falla(s.crear("2029-01"))).toMatch(/muy lejos/);
    expect(await s.como((db) => verConcepto(db, s.perfilId, randomUUID(), HOY))).toBeNull();
  });
});
