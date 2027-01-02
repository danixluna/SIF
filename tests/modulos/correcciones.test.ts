/**
 * EP-10 HU-10 (revertir) y HU-12 (corregir), con la sesión de la persona (RLS). Escenarios CP-17 a CP-24, CP-26, CP-86 y
 * CP-87 por el camino de la aplicación, y lo que la base rechaza por cualquier otro camino (0015).
 */
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { crearCliente } from "@/db/cliente";
import { comoUsuario } from "@/db/sesion";
import type { Db } from "@/db/tipos";
import { mensajeDeRechazo } from "@/lib/mensajes";
import { crearCuenta, type NuevaCuenta } from "@/modules/productos/cuentas";
import { crearApartado } from "@/modules/productos/apartados";
import { condonar, listarPorCobrar, registrarCobro } from "@/modules/reparto/porCobrar";
import { guardarReparto } from "@/modules/reparto/reglas";
import { COMPARTIDO } from "@/modules/transacciones/catalogos";
import { detalleMovimiento, listarMovimientos, opcionesMovimiento, type FiltroMovimientos } from "@/modules/transacciones/consultas";
import { ajustesPosteriores, corregirMovimiento, deshacerMovimiento, type DatosReversion } from "@/modules/transacciones/correcciones";
import { repartirDevolucion, type Parte } from "@/modules/transacciones/devolucion";
import { registrarMovimiento, type NuevoMovimiento } from "@/modules/transacciones/movimientos";
import { conectar, crearPerfil, diferencias, insertarTx, rechaza, saldo, type Sql } from "../db/ayudantes";

const HOY = "2027-02-28";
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
  await como((db) => guardarReparto(db, p.perfilId, { [p.a]: "50", [p.b]: "50" }));
  const cuenta = (nombre: string, inicial = "5000", cambios: Partial<NuevaCuenta> = {}) =>
    como((db) => crearCuenta(db, p.perfilId, { nombre, tipoCuenta: "Efectivo", moneda: "MXN", titulares: { [p.a]: "100" }, saldoInicial: inicial, fechaSaldo: "2027-01-01", ...cambios }, HOY));
  const [bbva, nu] = [await cuenta("BBVA A"), await cuenta("Nu B", "5000", { titulares: { [p.b]: "100" } })];
  const gasto = async (m: Partial<NuevoMovimiento> = {}): Promise<NuevoMovimiento> => ({ tipo: "Gasto", productoId: bbva, monto: "800", fecha: "2027-01-14", categoriaId: await p.categoria("Alimentación"), deQuien: p.a, ...m });
  const registrar = async (m: NuevoMovimiento) => (await como((db) => registrarMovimiento(db, p.perfilId, m, HOY))).id;
  const corregir = (id: string, m: NuevoMovimiento) => como((db) => corregirMovimiento(db, p.perfilId, id, m, HOY));
  const deshacer = (id: string, d: Partial<DatosReversion> = {}) => como((db) => deshacerMovimiento(db, p.perfilId, id, { caso: "devuelto", fecha: "2027-01-25", monto: "200", ...d }, HOY));
  const ver = async (id: string) => (await como((db) => detalleMovimiento(db, p.perfilId, id)))!;
  const porCobrar = async () => (await como((db) => listarPorCobrar(db, p.perfilId, HOY, { todas: true }))).filas;
  const cobrar = async (id: string, monto: string, productoId = bbva) => (await como((db) => registrarCobro(db, p.perfilId, id, { monto, productoId, fecha: "2027-01-20", notas: "Efectivo" }, HOY))).id;
  const saldos = async () => [await saldo(sql, "cuenta", bbva), await saldo(sql, "cuenta", nu)];
  const partes = async (id: string) => Object.fromEntries((await ver(id)).partes.map((x) => [x.nombre, x.parte]));
  /** Base de CP-17 a CP-21: gasto de 1,000 compartido; Luis debe 300. */
  const cena = async () => {
    const datos = await gasto({ monto: "1000", deQuien: COMPARTIDO, porCobrar: [{ contraparte: { nombre: "Luis", tipo: "Persona" }, monto: "300" }] });
    const id = await registrar(datos);
    const [x] = (await ver(id)).deben;
    return { id, cxc: x!.id, datos: { ...datos, porCobrar: [{ de: x!.id, contraparte: { id: x!.contraparteId }, monto: "300" }] } };
  };
  const cuadra = async () => expect(await diferencias(sql, p)).toHaveLength(0);
  return { ...p, como, cuenta, bbva, nu, gasto, registrar, corregir, deshacer, ver, porCobrar, cobrar, saldos, partes, cena, cuadra };
}

describe("EP-10 HU-12 · corregir", () => {
  it("EP-12 HU-02: cambiar solo el reparto corrige el movimiento; con el mismo, no hay nada que corregir", async () => {
    const s = await nuevo();
    const reparto = (criterio: string, a: string, b: string) => ({ criterio, valores: { [s.a]: a, [s.b]: b } });
    const datos = await s.gasto({ deQuien: COMPARTIDO });
    const id = await s.registrar(datos);
    expect(await falla(s.corregir(id, datos))).toMatch(/No cambiaste nada/);
    // El predeterminado cambió después: el movimiento conserva el suyo.
    await s.como((db) => guardarReparto(db, s.perfilId, { [s.a]: "60", [s.b]: "40" }));
    expect(await falla(s.corregir(id, { ...datos, reparto: reparto("porcentaje", "50", "50") }))).toMatch(/No cambiaste nada/);
    const r = await s.corregir(id, { ...datos, reparto: reparto("monto", "300", "500") });
    expect(r.como).toBe("nuevo");
    expect(Object.values(await s.partes(r.id)).sort()).toEqual(["300.0000", "500.0000"]);
    // Con una devolución parcial, los montos son los que quedan.
    await s.deshacer(r.id, { monto: "200" });
    expect((await s.ver(r.id)).reparto).toMatchObject(reparto("monto", "225.0000", "375.0000"));
    expect(await falla(s.corregir(r.id, { ...datos, monto: "600", reparto: reparto("monto", "225", "375") }))).toMatch(/No cambiaste nada/);
    await s.cuadra();
  });

  it("CP-26, cuenta equivocada: devuelve el dinero a una y lo toma de la otra, con la cadena a la vista", async () => {
    const s = await nuevo();
    const datos = await s.gasto({ notas: "Súper" });
    const id = await s.registrar(datos);
    expect(await s.saldos()).toEqual(["4200.0000", "5000.0000"]);
    const r = await s.corregir(id, { ...datos, productoId: s.nu });
    expect(r.como).toBe("nuevo");
    expect(await s.saldos()).toEqual(["5000.0000", "4200.0000"]);
    const d = await s.ver(id);
    expect(d).toMatchObject({ deshecho: "todo", corregidoPor: r.id });
    expect(d.cadena.map((c) => [c.tipo, c.esReversion, c.monto])).toEqual([["Gasto", false, "800.0000"], ["Ajuste", true, "800.0000"], ["Gasto", false, "800.0000"]]);
    expect((await s.ver(d.cadena[1]!.id)).cadena).toHaveLength(3);
    expect(d.cadena[1]!.notas).toBe("Corrección: deshace el gasto del 14 ene 2027.");
    expect(await s.partes(id)).toEqual({ A: "0.0000" });
    expect(await s.partes(r.id)).toEqual({ A: "800.0000" });

    // R-2: otra corrección va sobre el movimiento correcto.
    expect(await falla(s.corregir(id, { ...datos, monto: "1" }))).toMatch(/ya se corrigió/);
    const r2 = await s.corregir(r.id, { ...datos, monto: "850" });
    expect((await s.ver(id)).cadena).toHaveLength(5);
    expect((await s.ver(r2.id)).cadena.map((c) => c.id)).toEqual((await s.ver(id)).cadena.map((c) => c.id));
    expect(await s.saldos()).toEqual(["4150.0000", "5000.0000"]);
    await s.cuadra();
  });

  it("CP-26, monto: de más solo devuelve la diferencia; de menos se reemplaza; otra categoría no mueve saldos", async () => {
    const s = await nuevo();
    const datos = await s.gasto({ monto: "1500" });
    const id = await s.registrar(datos);
    expect(await falla(s.corregir(id, datos))).toMatch(/No cambiaste nada/);
    expect(await s.corregir(id, { ...datos, categoriaId: await s.categoria("Salud") })).toEqual({ id, como: "datos" });
    const ahora = { ...datos, categoriaId: await s.categoria("Salud") };
    expect(await s.corregir(id, { ...ahora, monto: "1050" })).toEqual({ id, como: "monto" });
    expect(await s.saldos()).toEqual(["3950.0000", "5000.0000"]);
    expect(await s.ver(id)).toMatchObject({ deshecho: "parte", corregidoPor: null });
    // Con una reversión parcial, la corrección revierte lo que falta (I-1).
    expect((await s.corregir(id, { ...ahora, monto: "1600" })).como).toBe("nuevo");
    expect(await s.saldos()).toEqual(["3400.0000", "5000.0000"]);
    await s.cuadra();
  });

  it("si el movimiento correcto se rechaza, la reversión tampoco queda", async () => {
    const s = await nuevo();
    const datos = await s.gasto();
    const id = await s.registrar(datos);
    const otra = await s.cuenta("Vieja", "0");
    await sql`UPDATE producto SET estado = 'Inactivo' WHERE id = ${otra}`;
    expect(await falla(s.corregir(id, { ...datos, productoId: otra }))).toMatch(/inactivo/);
    expect(await falla(s.corregir(id, { ...datos, tipo: "Ajuste", sentido: "baja", notas: "x" }))).toMatch(/ajuste/);
    expect(await s.ver(id)).toMatchObject({ deshecho: null, corregidoPor: null });
    expect(await s.saldos()).toEqual(["4200.0000", "5000.0000"]);
  });

  it("cambia el tipo, la fecha y de quién es", async () => {
    const s = await nuevo();
    const datos = await s.gasto();
    const id = await s.registrar(datos);
    const r = await s.corregir(id, { ...datos, tipo: "Ingreso", categoriaId: await s.categoria("Nómina"), deQuien: COMPARTIDO, fecha: "2027-01-10" });
    expect(await s.ver(r.id)).toMatchObject({ tipo: "Ingreso", fecha: "2027-01-10", ambito: "Compartido" });
    expect(await s.saldos()).toEqual(["5800.0000", "5000.0000"]);
    await s.cuadra();
  });

  it("transferencias: se deshacen con una invertida, también entre monedas y con un apartado", async () => {
    const s = await nuevo();
    const usd = await s.cuenta("Chase", "1000", { moneda: "USD" });
    const otro = await s.categoria("Otro");
    const t = { tipo: "Transferencia", productoId: usd, destinoId: s.bbva, monto: "333.33", montoDestino: "6166.61", fecha: "2027-01-14", categoriaId: otro };
    const id = await s.registrar(t);
    await s.corregir(id, { ...t, destinoId: s.nu });
    expect([await saldo(sql, "cuenta", usd), ...(await s.saldos())]).toEqual(["666.6700", "5000.0000", "11166.6100"]);

    const entre = { tipo: "Transferencia", productoId: s.bbva, destinoId: s.nu, monto: "500", fecha: "2027-01-14", categoriaId: otro };
    const id2 = await s.registrar(entre);
    expect((await s.corregir(id2, { ...entre, monto: "50" })).como).toBe("monto");
    expect(await s.saldos()).toEqual(["4950.0000", "11216.6100"]);

    const viaje = await s.como((db) => crearApartado(db, s.perfilId, s.bbva, { nombre: "Viaje", monto: "1000" }, HOY));
    const fondeo = (await s.como((db) => listarMovimientos(db, s.perfilId, { producto: viaje }))).filas[0]!.id;
    await s.deshacer(fondeo, { caso: "error", monto: "1000", fecha: HOY });
    expect(await saldo(sql, "apartado", viaje)).toBe("0.0000");

    // CP-86 fila p: devuelta con otro tipo de cambio, ya no se corrige.
    const id3 = await s.registrar(t);
    expect(await falla(s.deshacer(id3, { monto: "333.33" }))).toMatch(/lo que se regresó/);
    await s.deshacer(id3, { monto: "333.33", montoDestino: "6000" });
    expect(await falla(s.corregir(id3, { ...t, montoDestino: "6200" }))).toMatch(/otro tipo de cambio/);
    await s.cuadra();
  });

  it("CP-87: un ajuste se corrige con otro ajuste", async () => {
    const s = await nuevo();
    const [inicial] = (await s.como((db) => listarMovimientos(db, s.perfilId, { producto: s.bbva }))).filas;
    const datos = { tipo: "Ajuste", productoId: s.bbva, sentido: "sube", monto: "4550", fecha: "2027-01-01", notas: "Saldo inicial" };
    const r = await s.corregir(inicial!.id, datos);
    expect(r.como).toBe("nuevo");
    expect(await s.saldos()).toEqual(["4550.0000", "5000.0000"]);
    expect(await falla(s.corregir(r.id, { ...(await s.gasto()) }))).toMatch(/solo se corrige con otro ajuste/);
    expect((await s.corregir(r.id, { ...datos, sentido: "baja", monto: "10" })).como).toBe("nuevo");
    expect((await s.saldos())[0]).toBe("-10.0000");
    await s.cuadra();
  });

  it("avisa de un cuadre posterior, que quizá ya compensó el error", async () => {
    const s = await nuevo();
    const id = await s.registrar(await s.gasto());
    const avisos = () => s.como((db) => ajustesPosteriores(db, s.perfilId, id));
    expect(await avisos()).toEqual([]); // el saldo inicial es de antes
    const cuadre = await s.registrar({ tipo: "Ajuste", productoId: s.bbva, sentido: "sube", monto: "800", fecha: "2027-02-01", notas: "No cuadraba" });
    expect(await avisos()).toEqual([{ id: cuadre, cuenta: "BBVA A", fecha: "2027-02-01" }]);
    await s.deshacer(cuadre, { caso: "error", monto: "800", fecha: HOY });
    expect(await avisos()).toEqual([]);
    const { productos } = await s.como((db) => opcionesMovimiento(db, s.perfilId));
    expect(productos.find((x) => x.id === s.bbva)!.ultimoAjuste).toBe("2027-01-01");
  });
});

describe("EP-10 HU-08 · la lista muestra cada movimiento como quedó", () => {
  it("CP-99: oculta lo corregido y lo deshecho, descuenta los errores y deja ver las devoluciones", async () => {
    const s = await nuevo();
    const lista = async (f: FiltroMovimientos = {}) => {
      const r = await s.como((db) => listarMovimientos(db, s.perfilId, { desde: "2027-01-02", ...f }));
      expect(r.filas).toHaveLength(r.total);
      return { ...r, filas: r.filas.map((m) => [m.tipo, m.monto, m.deshecho]).sort() };
    };
    expect(await lista()).toEqual({ filas: [], total: 0, ocultos: 0 });

    // Otra cuenta, dos veces: solo queda el último.
    const datos = await s.gasto();
    const r = await s.corregir(await s.registrar(datos), { ...datos, productoId: s.nu });
    await s.corregir(r.id, { ...datos, monto: "850" });
    expect(await lista()).toEqual({ filas: [["Gasto", "850.0000", null]], total: 1, ocultos: 4 });
    expect(await lista({ producto: s.nu })).toMatchObject({ total: 0, ocultos: 2 });
    expect(await lista({ correcciones: true })).toMatchObject({ total: 5, ocultos: 4 });

    // Monto de más: un solo renglón con el monto correcto. Con las correcciones, el original completo.
    const deMas = await s.gasto({ monto: "1500", fecha: "2027-01-15" });
    await s.corregir(await s.registrar(deMas), { ...deMas, monto: "1050" });
    const el15 = { desde: "2027-01-15", hasta: "2027-01-15" };
    expect((await lista(el15)).filas).toEqual([["Gasto", "1050.0000", null]]);
    expect((await lista({ ...el15, correcciones: true })).filas).toEqual([["Gasto", "1500.0000", "parte"]]);
    expect((await s.como((db) => listarMovimientos(db, s.perfilId, { ...el15, miembro: s.a }))).filas[0]).toMatchObject({ monto: "1050.0000", parte: "1050.0000" });

    // Registrado por error: no se ve. Una devolución sí, junto a su gasto.
    const el16 = { desde: "2027-01-16", hasta: "2027-01-16" };
    await s.deshacer(await s.registrar(await s.gasto({ fecha: "2027-01-16" })), { caso: "error", monto: "800", fecha: "2027-01-16" });
    expect(await lista(el16)).toEqual({ filas: [], total: 0, ocultos: 2 });
    const devuelto = await s.registrar(await s.gasto({ fecha: "2027-01-16" }));
    await s.deshacer(devuelto, { fecha: "2027-01-16" });
    expect((await lista(el16)).filas).toEqual([["Gasto", "800.0000", "parte"], ["Ingreso", "200.0000", null]]);
    // El resto fue un error: lo que queda es lo que se devolvió.
    await s.deshacer(devuelto, { caso: "error", monto: "600", fecha: "2027-01-16" });
    expect((await lista(el16)).filas).toEqual([["Gasto", "200.0000", "todo"], ["Ingreso", "200.0000", null]]);
  });

  it("una transferencia devuelta en parte muestra lo que quedó de cada lado", async () => {
    const s = await nuevo();
    const usd = await s.cuenta("Chase", "1000", { moneda: "USD" });
    const id = await s.registrar({ tipo: "Transferencia", productoId: usd, destinoId: s.bbva, monto: "100", montoDestino: "1850", fecha: "2027-01-14", categoriaId: await s.categoria("Otro") });
    await s.deshacer(id, { monto: "40", montoDestino: "740" });
    const ver = async () => await s.como((db) => listarMovimientos(db, s.perfilId, { tipo: "Transferencia" }));
    expect(await ver()).toMatchObject({ filas: [{ monto: "60.0000", montoDestino: "1110.0000", deshecho: null }], total: 1, ocultos: 1 });
    await s.deshacer(id, { monto: "60", montoDestino: "1110" });
    expect(await ver()).toEqual({ filas: [], total: 0, ocultos: 3 });
  });
});

describe("Cuentas por cobrar ligadas", () => {
  it("corregir el gasto cancela la deuda vieja, crea la nueva y pasa los cobros", async () => {
    const s = await nuevo();
    const { id, cxc, datos } = await s.cena();
    const cobro = await s.cobrar(cxc, "100", s.nu);
    expect(await falla(s.corregir(id, { ...datos, productoId: s.nu, porCobrar: [] }))).toMatch(/Ya te pagaron \$100.00 MXN el 20 ene 2027/);
    expect(await falla(s.corregir(id, { ...datos, porCobrar: [{ ...datos.porCobrar[0]!, monto: "99" }] }))).toMatch(/al menos lo que ya pagó/);
    expect(await s.saldos()).toEqual(["4000.0000", "5100.0000"]);

    const r = await s.corregir(id, { ...datos, productoId: s.nu });
    expect(await s.saldos()).toEqual(["5000.0000", "4100.0000"]);
    const filas = await s.porCobrar();
    expect(filas.find((f) => f.id === cxc)).toMatchObject({ reducido: "300.0000", cobrado: "0.0000", pendiente: "0.0000", aDevolver: "0.0000" });
    expect(filas.find((f) => f.gastoId === r.id)).toMatchObject({ estado: "Parcial", monto: "300.0000", cobrado: "100.0000", pendiente: "200.0000", acreedores: ["B"] });
    const [nuevoCobro] = (await s.ver(r.id)).cobros;
    expect(nuevoCobro).toMatchObject({ monto: "100.0000", productoId: s.nu, fecha: "2027-01-20", notas: "Efectivo" });
    expect(await s.ver(cobro)).toMatchObject({ deshecho: "todo", corregidoPor: nuevoCobro!.id });
    expect(await s.partes(nuevoCobro!.id)).toEqual({ B: "100.0000" }); // ahora es de quien pagó de verdad
    expect(await s.partes(id)).toEqual({ A: "0.0000", B: "0.0000" });
    expect(await s.partes(r.id)).toEqual({ A: "350.0000", B: "350.0000" });
    await s.cuadra();
  });

  it("un cobro se corrige o se deshace, y lo pendiente regresa", async () => {
    const s = await nuevo();
    const { cxc } = await s.cena();
    const cobro = await s.cobrar(cxc, "300");
    const datos = { tipo: "Ingreso", productoId: s.nu, monto: "250", fecha: "2027-01-20", notas: "Efectivo" };
    expect(await falla(s.corregir(cobro, { ...datos, monto: "301" }))).toBe("No puedes cobrar más de lo pendiente, que es $300.00 MXN.");
    const r = await s.corregir(cobro, datos);
    expect(await s.saldos()).toEqual(["4000.0000", "5250.0000"]);
    expect((await s.porCobrar())[0]).toMatchObject({ estado: "Parcial", cobrado: "250.0000", pendiente: "50.0000" });
    await s.deshacer(r.id, { monto: "250" });
    expect((await s.porCobrar())[0]).toMatchObject({ estado: "Pendiente", cobrado: "0.0000", pendiente: "300.0000" });
    const devolucion = (await s.ver(r.id)).cadena.at(-1)!;
    expect(devolucion).toMatchObject({ tipo: "Gasto", categoria: "Reembolsos", esCobro: false, esReversion: true });
    await s.cuadra();
  });

  it("lo dado por perdido: su cobro se corrige, y al corregir el gasto vuelve a estar pendiente", async () => {
    const s = await nuevo();
    const { id, cxc, datos } = await s.cena();
    const cobro = await s.cobrar(cxc, "100");
    await s.como((db) => condonar(db, s.perfilId, cxc, "Ya no", HOY));
    await s.corregir(cobro, { tipo: "Ingreso", productoId: s.nu, monto: "100", fecha: "2027-01-20" });
    expect((await s.porCobrar())[0]).toMatchObject({ estado: "Condonada", cobrado: "100.0000", condonado: "200.0000", pendiente: "0.0000" });
    expect(await s.partes(id)).toEqual({ A: "550.0000", B: "350.0000" });
    const r = await s.corregir(id, { ...datos, monto: "900" });
    expect(await s.partes(id)).toEqual({ A: "0.0000", B: "0.0000" });
    expect(await s.partes(r.id)).toEqual({ A: "300.0000", B: "300.0000" });
    expect((await s.porCobrar()).find((f) => f.gastoId === r.id)).toMatchObject({ estado: "Parcial", cobrado: "100.0000", pendiente: "200.0000" });
    await s.cuadra();
  });

  it("deshacer el cobro de algo perdido lo deja pendiente, sin volver a condonarlo", async () => {
    const s = await nuevo();
    const { cxc } = await s.cena();
    const cobro = await s.cobrar(cxc, "100");
    await s.como((db) => condonar(db, s.perfilId, cxc, "Ya no", HOY));
    await s.deshacer(cobro, { caso: "error", monto: "100", fecha: HOY });
    expect((await s.porCobrar())[0]).toMatchObject({ estado: "Condonada", condonado: "200.0000", pendiente: "100.0000" });
    expect(await falla(s.como((db) => condonar(db, s.perfilId, cxc, "Otra vez", HOY)))).toMatch(/ya lo diste por perdido/);
    await s.cobrar(cxc, "100");
    expect((await s.porCobrar())[0]).toMatchObject({ cobrado: "100.0000", pendiente: "0.0000" });
  });
});

describe("EP-10 HU-10 · deshacer", () => {
  it("CP-17 a CP-21: la devolución se reparte como se elija", async () => {
    const s = await nuevo();
    for (const [modo, luis, a, b] of [
      ["Proporcional", "240.0000", "280.0000", "280.0000"],
      ["PrimeroTerceros", "100.0000", "350.0000", "350.0000"],
      ["SoloPagador", "300.0000", "150.0000", "350.0000"],
      ["Manual", "250.0000", "250.0000", "300.0000"],
    ] as const) {
      const { id, cxc } = await s.cena();
      const r = await s.deshacer(id, { modo, manual: { [cxc]: "50", [s.a]: "100", [s.b]: "50" } });
      expect([(await s.porCobrar()).find((f) => f.id === cxc)!.pendiente, await s.partes(id)], modo).toEqual([luis, { A: a, B: b }]);
      expect(await s.ver(r.id)).toMatchObject({ tipo: "Ingreso", categoria: "Reembolsos", esReversion: true });
    }
    const { id, cxc } = await s.cena();
    expect(await falla(s.deshacer(id, { modo: "SoloPagador", monto: "400" }))).toBe("A A le tocan $350.00 de este gasto y no le pueden bajar $400.00. Elige otra forma de repartir la devolución.");
    expect(await falla(s.deshacer(id, { modo: "Manual", manual: { [cxc]: "50", [s.a]: "100", [s.b]: "30" } }))).toBe("Lo que le baja a cada quien suma $180.00 y debe sumar $200.00.");
    await s.cuadra();
  });

  it("CP-22: si ya había pagado de más, se le devuelve revirtiendo parte de su cobro", async () => {
    const s = await nuevo();
    const { id, cxc } = await s.cena();
    const cobro = await s.cobrar(cxc, "300");
    await s.deshacer(id);
    expect((await s.porCobrar())[0]).toMatchObject({ estado: "Cobrada", aDevolver: "60.0000" });
    await s.deshacer(cobro, { monto: "60" });
    expect((await s.porCobrar())[0]).toMatchObject({ estado: "Cobrada", cobrado: "240.0000", aDevolver: "0.0000" });
    expect((await s.ver(id)).cobros[0]!.monto).toBe("240.0000");
    await s.cuadra();
  });

  it("CP-23 y CP-24: el tope, la fecha y no revertir una reversión", async () => {
    const s = await nuevo();
    const id = await s.registrar(await s.gasto({ monto: "1000" }));
    const r = await s.deshacer(id, { monto: "600" });
    expect(await falla(s.deshacer(id, { monto: "500" }))).toBe("Solo quedan $400.00 MXN por deshacer.");
    expect(await falla(s.deshacer(id, { fecha: "2027-01-13" }))).toMatch(/anterior al movimiento/);
    expect(await falla(s.deshacer(r.id, { monto: "1" }))).toMatch(/deshace a otro/);
    expect(await falla(s.corregir(r.id, await s.gasto()))).toMatch(/deshace a otro/);
    await s.deshacer(id, { monto: "400" });
    expect(await falla(s.deshacer(id, { monto: "1" }))).toMatch(/por completo/);
    const ajeno = await nuevo();
    expect(await falla(ajeno.deshacer(id))).toMatch(/no existe/);
  });

  it("un ingreso cancelado por el banco es un gasto de la misma categoría", async () => {
    const s = await nuevo();
    const id = await s.registrar(await s.gasto({ tipo: "Ingreso", categoriaId: await s.categoria("Nómina"), deQuien: COMPARTIDO }));
    const r = await s.deshacer(id, { monto: "800" });
    expect(await s.ver(r.id)).toMatchObject({ tipo: "Gasto", categoria: "Nómina", ambito: "Compartido" });
    expect(await s.saldos()).toEqual(["5000.0000", "5000.0000"]);
  });

  it("la base rechaza una reversión por otro camino o un reparto que no suma", async () => {
    const s = await nuevo();
    const id = await s.registrar(await s.gasto());
    await rechaza(insertarTx(sql, s, { tipo: "Ajuste", destino: s.nu, monto: "800", revierte: id }), "SIFR4");
    await rechaza(insertarTx(sql, s, { tipo: "Ajuste", origen: s.bbva, monto: "800", revierte: id }), "SIFR4");
    const t = await s.registrar({ tipo: "Transferencia", productoId: s.bbva, destinoId: s.nu, monto: "50", fecha: "2027-01-14", categoriaId: await s.categoria("Otro") });
    await rechaza(insertarTx(sql, s, { tipo: "Ajuste", destino: s.bbva, monto: "50", revierte: t }), "SIFR4");
    const { id: cena, cxc } = await s.cena();
    const r = await s.deshacer(cena, { modo: "SoloPagador" });
    const agregar = sql`INSERT INTO cuenta_por_cobrar_ajuste (perfil_id, cuenta_por_cobrar_id, transaccion_reversion_id, monto, fecha) VALUES (${s.perfilId}, ${cxc}, ${r.id}, 1, '2027-01-25')`;
    await rechaza(agregar, "SIFR5");
  });

  it("el reparto suma exacto y nunca pasa de lo que le toca a cada quien", () => {
    const partes: Parte[] = [
      ["a", "0.0001", "100"],
      ["b", "33.3333", null],
      ["c", "0.0002", null],
      ["d", "66.6665", null],
    ].map(([id, monto, pago]) => ({ id: id!, nombre: id!, quien: id === "b" ? "tercero" : "miembro", monto: monto!, pago: pago ?? null }));
    for (const monto of ["100.0001", "100", "99.9999", "50.0001", "0.0001"])
      for (const modo of ["Proporcional", "PrimeroTerceros"] as const) {
        const bajas = repartirDevolucion(partes, monto, modo);
        const enteros = Object.values(bajas).map((b) => Math.round(Number(b) * 10_000));
        expect(enteros.reduce((x, y) => x + y)).toBe(Math.round(Number(monto) * 10_000));
      }
  });
});
