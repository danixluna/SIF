/**
 * EP-10 HU-01, 05, 07, 08, 09 y 11, y EP-12 HU-03 a 06, con la sesión de la persona (RLS).
 * Escenarios CP-03, 04, 07, 08, 09, 10, 12 a 16, 78 y 79, y de CP-17 a CP-19 lo que calcula la vista.
 * Las deudas llegan en el Sprint 3: donde el escenario paga con tarjeta de crédito, aquí paga una cuenta.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { crearCliente } from "@/db/cliente";
import { comoUsuario } from "@/db/sesion";
import type { Db } from "@/db/tipos";
import { restarMontos } from "@/lib/dinero";
import { mensajeDeRechazo } from "@/lib/mensajes";
import { normalizar } from "@/lib/texto";
import { cambiarEstadoContraparte, crearContraparte, listarContrapartes } from "@/modules/contrapartes/contrapartes";
import { crearApartado } from "@/modules/productos/apartados";
import { crearCuenta, type NuevaCuenta } from "@/modules/productos/cuentas";
import { guardarReparto } from "@/modules/reparto/reglas";
import { condonar, listarPorCobrar, registrarCobro } from "@/modules/reparto/porCobrar";
import { registrarTarjeta } from "@/modules/tarjetas/tarjetas";
import { COMPARTIDO } from "@/modules/transacciones/catalogos";
import { detalleMovimiento, listarMovimientos, opcionesMovimiento, type FiltroMovimientos } from "@/modules/transacciones/consultas";
import { clasificarMovimiento, registrarMovimiento, type NuevoMovimiento } from "@/modules/transacciones/movimientos";
import { conectar, crearPerfil, diferencias, insertarTx, rechaza, saldo, type Perfil, type Sql } from "../db/ayudantes";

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

async function nuevo() {
  const p: Perfil = await crearPerfil(sql);
  const como = <T>(fn: (db: Db) => Promise<T>) => comoUsuario(cliente.db, p.usuarioId, fn);
  await como((db) => guardarReparto(db, p.perfilId, { [p.a]: "50", [p.b]: "50" }));
  const cuenta = (nombre: string, inicial = "0", cambios: Partial<NuevaCuenta> = {}) =>
    como((db) => crearCuenta(db, p.perfilId, { nombre, tipoCuenta: "Efectivo", moneda: "MXN", titulares: { [p.a]: "100" }, saldoInicial: inicial, fechaSaldo: "2027-01-01", ...cambios }, HOY));
  const registrar = async (m: Partial<NuevoMovimiento> & { productoId: string; monto: string }) => {
    const tipo = m.tipo ?? "Gasto";
    const categoriaId = await p.categoria(tipo === "Transferencia" ? "Otro" : tipo === "Ingreso" ? "Nómina" : "Alimentación");
    return como((db) => registrarMovimiento(db, p.perfilId, { tipo, fecha: "2027-01-14", categoriaId, deQuien: p.a, ...m }, HOY));
  };
  /** Partes por miembro: [A, B], a 4 decimales; null si no tiene. */
  const partes = async (id: string) => {
    const filas = (await como(async (db) => [...((await db.execute(`SELECT miembro_id, parte::text FROM vw_transaccion_parte_miembro WHERE transaccion_id = '${id}'`)) as unknown as object[])])) as { miembro_id: string; parte: string }[];
    return [p.a, p.b].map((m) => filas.find((f) => f.miembro_id === m)?.parte ?? null);
  };
  const listar = async (f: FiltroMovimientos = {}) => como((db) => listarMovimientos(db, p.perfilId, f));
  const porCobrar = (f: Parameters<typeof listarPorCobrar>[3] = {}) => como((db) => listarPorCobrar(db, p.perfilId, HOY, f));
  const cobrar = (id: string, monto: string, productoId: string) => como((db) => registrarCobro(db, p.perfilId, id, { monto, productoId, fecha: "2027-01-20" }, HOY));
  /** CP-13: cena de 1,000 compartida; Luis debe 300. */
  const cena = async (origen: string, debe = "300", extra: Partial<NuevoMovimiento> = {}) => {
    const { id } = await registrar({ productoId: origen, monto: "1000", deQuien: COMPARTIDO, porCobrar: [{ contraparte: { nombre: "Luis", tipo: "Persona" }, monto: debe }], ...extra });
    return { gasto: id, cxc: (await porCobrar()).filas.find((f) => f.gastoId === id)!.id };
  };
  return { ...p, como, cuenta, registrar, partes, listar, porCobrar, cobrar, cena };
}
type S = Awaited<ReturnType<typeof nuevo>>;

const falla = async (promesa: Promise<unknown>) => {
  const error = await promesa.then(() => null, (e: unknown) => e);
  expect(error, "se esperaba un rechazo").not.toBeNull();
  const mensaje = mensajeDeRechazo(error);
  expect(mensaje, String((error as { cause?: unknown }).cause ?? error)).not.toBeNull();
  return mensaje;
};
const cuadra = async (s: S) => expect(await diferencias(sql, s)).toHaveLength(0);

describe("EP-10 HU-01 · registrar", () => {
  it("CP-03 y CP-04: gastar de un apartado no toca el disponible; gastar de más se permite con aviso", async () => {
    const s = await nuevo();
    const bbva = await s.cuenta("BBVA A", "10000");
    const viaje = await s.como((db) => crearApartado(db, s.perfilId, bbva, { nombre: "Viaje", monto: "3000" }, HOY));
    expect((await s.registrar({ productoId: viaje, monto: "500" })).aviso).toBeUndefined();
    expect([await saldo(sql, "apartado", viaje), await saldo(sql, "cuenta", bbva)]).toEqual(["2500.0000", "9500.0000"]);
    expect((await s.registrar({ productoId: bbva, monto: "7,500.00" })).aviso).toBe("Ojo: el disponible de BBVA A quedó en −$500.00 MXN.");
    expect(await saldo(sql, "cuenta", bbva)).toBe("2000.0000");
    const ahorro = await s.categoria("Ahorro");
    expect(await falla(s.registrar({ tipo: "Transferencia", productoId: bbva, destinoId: viaje, monto: "100", categoriaId: ahorro }))).toMatch(/en negativo el disponible/);
    expect(await falla(s.registrar({ productoId: viaje, monto: "2500.01" }))).toMatch(/apartado no puede quedar con saldo negativo/);
    await cuadra(s);
  });

  it("valida monto, fecha, categoría, tipo y de quién es", async () => {
    const s = await nuevo();
    const c = await s.cuenta("Efectivo", "1000");
    const con = (m: Partial<NuevoMovimiento>) => falla(s.registrar({ productoId: c, monto: "10", ...m }));
    expect(await con({ monto: "0" })).toMatch(/mayor que 0/);
    expect(await con({ monto: "-5" })).toMatch(/negativo/);
    expect(await con({ fecha: "2027-03-01" })).toMatch(/posterior a hoy/);
    expect(await con({ categoriaId: "" })).toBe("Elige la categoría.");
    expect(await con({ categoriaId: await s.categoria("Nómina") })).toMatch(/no aplica/);
    expect(await con({ tipo: "Otro" })).toMatch(/tipo/);
    expect(await con({ productoId: randomUUID() })).toBe("Elige la cuenta.");
    expect(await con({ deQuien: "" })).toBe("Elige de quién es.");
    expect(await con({ motivo: "toString" })).toMatch(/lista/);
    expect((await s.listar()).total).toBe(1); // solo el saldo inicial
  });

  it("la tarjeta es la que carga a ese producto, y está activa", async () => {
    const s = await nuevo();
    const [c, otra] = [await s.cuenta("Nu", "100"), await s.cuenta("BBVA", "100")];
    const t = await s.como((db) => registrarTarjeta(db, s.perfilId, { productoId: c, tipo: "Debito", modalidad: "Fisica", miembroId: s.b, terminacion: "0042" }));
    const { id } = await s.registrar({ productoId: c, monto: "10", tarjetaId: t });
    expect((await s.como((db) => detalleMovimiento(db, s.perfilId, id)))!.tarjeta).toMatchObject({ terminacion: "0042", usa: "B" });
    expect(await falla(s.registrar({ productoId: otra, monto: "10", tarjetaId: t }))).toMatch(/no carga a ese producto/);
    expect((await s.listar({ tarjeta: t })).filas.map((f) => f.id)).toEqual([id]);
    await sql`UPDATE tarjeta SET estado = 'Inactivo' WHERE id = ${t}`;
    expect(await falla(s.registrar({ productoId: c, monto: "10", tarjetaId: t }))).toMatch(/inactiva/);
    expect((await s.como((db) => opcionesMovimiento(db, s.perfilId))).tarjetas).toEqual([]);
  });

  it("un ajuste sube o baja el saldo, lleva nota y no es de nadie", async () => {
    const s = await nuevo();
    const c = await s.cuenta("Efectivo", "100");
    expect(await falla(s.registrar({ tipo: "Ajuste", productoId: c, monto: "5", sentido: "sube" }))).toMatch(/nota/);
    const { id } = await s.registrar({ tipo: "Ajuste", productoId: c, monto: "5", sentido: "baja", notas: "Faltaba", fecha: "2027-02-01" });
    expect(await saldo(sql, "cuenta", c)).toBe("95.0000");
    expect(await s.partes(id)).toEqual([null, null]);
    expect((await s.como((db) => opcionesMovimiento(db, s.perfilId))).productos[0]).toMatchObject({ nombre: "Efectivo", ultimoAjuste: "2027-02-01", titulares: [s.a] });
  });

  it("EP-2 HU-06: crea la contraparte con el movimiento, usa la que ya existe y reactiva la inactiva", async () => {
    const s = await nuevo();
    const c = await s.cuenta("Efectivo", "100");
    const oxxo = { nombre: "Oxxo", tipo: "Empresa" };
    await s.registrar({ productoId: c, monto: "10", contraparte: oxxo });
    await s.registrar({ productoId: c, monto: "10", contraparte: { ...oxxo, nombre: " OXXO " } });
    const todas = async () => (await s.como((db) => listarContrapartes(db, s.perfilId))).filas;
    expect((await todas()).map((f) => f.nombre)).toEqual(["Oxxo"]);
    const id = (await todas())[0]!.id;
    await s.como((db) => cambiarEstadoContraparte(db, s.perfilId, id, "Inactivo"));
    await s.registrar({ productoId: c, monto: "10", contraparte: { id } });
    expect(await todas()).toHaveLength(1);
    // Si el movimiento se rechaza, la contraparte tampoco queda.
    expect(await falla(s.registrar({ productoId: c, monto: "10", contraparte: { nombre: "Nadie", tipo: "Persona" }, tarjetaId: "x" }))).toMatch(/tarjeta/);
    expect(await falla(s.registrar({ productoId: c, monto: "10", porCobrar: [{ contraparte: { nombre: "Nadie" }, monto: "11" }] }))).toMatch(/más que el gasto/);
    expect(await todas()).toHaveLength(1);
    expect(normalizar(" JOSÉ Muñoz ")).toBe("jose muñoz");
  });

  it("basta con el nombre: se agrega como Otro, y la misma persona puede cobrar y deber", async () => {
    const s = await nuevo();
    const c = await s.cuenta("Efectivo", "1000");
    const todas = async () => (await s.como((db) => listarContrapartes(db, s.perfilId))).filas.map((f) => [f.nombre, f.tipo]);
    await s.registrar({ productoId: c, monto: "10", contraparte: { nombre: "Don Beto" } });
    await s.registrar({ productoId: c, monto: "100", contraparte: { nombre: "Luis", tipo: "Negocio" }, porCobrar: [{ contraparte: { nombre: "luis", tipo: "Negocio" }, monto: "50" }] });
    expect(await todas()).toEqual([["Don Beto", "Otro"], ["luis", "Negocio"]]);
    const beto = (await s.como((db) => listarContrapartes(db, s.perfilId))).filas[0]!.id;
    await s.como((db) => cambiarEstadoContraparte(db, s.perfilId, beto, "Inactivo"));
    await s.registrar({ productoId: c, monto: "10", contraparte: { nombre: "don beto" } });
    expect(await todas()).toHaveLength(2);
    expect(await falla(s.registrar({ productoId: c, monto: "10", contraparte: { nombre: "B" } }))).toMatch(/ya es miembro/);
  });
});

describe("EP-10 HU-07 · transferencias", () => {
  it("CP-07 y CP-08: entre monedas guarda los dos montos y el tipo de cambio que resulta", async () => {
    const s = await nuevo();
    const chase = await s.cuenta("Chase", "1000", { moneda: "USD" });
    const [bbva, nu] = [await s.cuenta("BBVA", "5000"), await s.cuenta("Nu")];
    const pasar = (productoId: string, destinoId: string, monto: string, montoDestino?: string) => s.registrar({ tipo: "Transferencia", productoId, destinoId, monto, montoDestino });
    const fila = async (id: string) => (await sql`SELECT moneda::text, monto_destino::text AS destino, tipo_cambio_aplicado::text AS tc, ambito FROM transaccion WHERE id = ${id}`)[0];
    expect(await fila((await pasar(chase, bbva, "100", "1850")).id)).toEqual({ moneda: "USD", destino: "1850.0000", tc: "18.500000", ambito: null });
    expect(await fila((await pasar(bbva, chase, "1850", "100")).id)).toEqual({ moneda: "MXN", destino: "100.0000", tc: "18.500000", ambito: null });
    // El redondeo del tipo de cambio a 6 decimales mueve el resultado más de 0.0001; los montos capturados mandan.
    expect(await fila((await pasar(chase, bbva, "333.33", "6166.61")).id)).toMatchObject({ destino: "6166.6100", tc: "18.500015" });
    expect(await fila((await pasar(bbva, nu, "10")).id)).toMatchObject({ destino: null, tc: null });
    expect(await falla(pasar(chase, bbva, "100"))).toMatch(/monto que llegó/);
    expect(await falla(pasar(bbva, bbva, "100"))).toMatch(/distintas/);
    expect([await saldo(sql, "cuenta", chase), await saldo(sql, "cuenta", bbva)]).toEqual(["666.6700", "11156.6100"]);
    // Un tipo de cambio que no corresponde se sigue rechazando.
    await rechaza(insertarTx(sql, s, { tipo: "Transferencia", origen: chase, destino: bbva, monto: "100", montoDestino: "1850", tipoCambio: "18.6", categoriaId: await s.categoria("Otro") }), "SIFT2");
    await cuadra(s);
  });
});

describe("EP-10 HU-11 · de quién es", () => {
  it("CP-09 y CP-12: compartido usa el predeterminado en cualquier fecha; cambiarlo no mueve lo registrado", async () => {
    const s = await nuevo();
    const c = await s.cuenta("BBVA A", "9000");
    const deB = await s.cuenta("Nu B", "9000", { titulares: { [s.b]: "100" } });
    const gasto = async (productoId: string, monto: string, fecha: string, deQuien = COMPARTIDO) => (await s.registrar({ productoId, monto, fecha, deQuien })).id;
    const viejo = await gasto(c, "1000", "2026-12-31");
    expect(await s.partes(viejo)).toEqual(["500.0000", "500.0000"]);
    expect(await s.partes(await gasto(c, "100.0001", "2027-01-15"))).toEqual(["50.0000", "50.0001"]);
    expect(await s.partes(await gasto(deB, "100.0001", "2027-01-15"))).toEqual(["50.0001", "50.0000"]);
    expect(await s.partes(await gasto(c, "80", "2027-01-15", s.b))).toEqual([null, "80.0000"]); // pagó A, es de B
    await s.como((db) => guardarReparto(db, s.perfilId, { [s.a]: "60", [s.b]: "40" }));
    expect(await s.partes(viejo)).toEqual(["500.0000", "500.0000"]);
    expect(await s.partes(await gasto(c, "1000", "2026-12-31"))).toEqual(["600.0000", "400.0000"]);
  });

  it("EP-12 HU-02: un movimiento lleva su propio reparto, por porcentaje o por monto", async () => {
    const s = await nuevo();
    const c = await s.cuenta("BBVA A", "9000");
    const repartir = (criterio: string, a: string, b: string, extra: Partial<NuevoMovimiento> = {}) =>
      s.registrar({ productoId: c, monto: "1000", deQuien: COMPARTIDO, reparto: { criterio, valores: { [s.a]: a, [s.b]: b } }, ...extra });
    expect(await s.partes((await repartir("porcentaje", "70", "30")).id)).toEqual(["700.0000", "300.0000"]);
    expect(await s.partes((await repartir("porcentaje", "0", "100")).id)).toEqual([null, "1000.0000"]);
    const luis = { porCobrar: [{ contraparte: { nombre: "Luis" }, monto: "300" }] };
    expect(await s.partes((await repartir("monto", "650.50", "49.50", luis)).id)).toEqual(["650.5000", "49.5000"]);
    expect(await s.partes((await repartir("monto", "", "1000", { tipo: "Ingreso" })).id)).toEqual([null, "1000.0000"]);
    expect(await falla(repartir("monto", "650", "350", luis))).toBe("Lo que le toca a cada quien suma $1,000.00 MXN y debe sumar $700.00 MXN.");
    expect(await falla(repartir("porcentaje", "70", "20"))).toMatch(/suman 90.00 %/);
    expect(await falla(repartir("otro", "70", "30"))).toMatch(/porcentaje o por monto/);
    const ajeno = await nuevo();
    expect(await falla(s.registrar({ productoId: c, monto: "10", deQuien: COMPARTIDO, reparto: { criterio: "monto", valores: { [ajeno.b]: "10" } } }))).toMatch(/miembros activos/);
    await cuadra(s);
  });

  it("la base guarda el predeterminado en un Compartido que llega sin reparto", async () => {
    const s = await nuevo();
    const c = await s.cuenta("BBVA A", "9000");
    const datos = { tipo: "Gasto", origen: c, monto: "100", ambito: "Compartido", categoriaId: await s.categoria("Alimentación") } as const;
    const directo = await insertarTx(sql, s, datos);
    const planeada = await insertarTx(sql, s, { ...datos, estado: "Planeada" });
    await s.como((db) => guardarReparto(db, s.perfilId, { [s.a]: "60", [s.b]: "40" }));
    await sql`SELECT sif.confirmar_planeada(${s.perfilId}, ${planeada}, '2027-01-14'::date, 100)`;
    await s.como((db) => guardarReparto(db, s.perfilId, { [s.a]: "10", [s.b]: "90" }));
    expect([await s.partes(directo), await s.partes(planeada)]).toEqual([["50.0000", "50.0000"], ["60.0000", "40.0000"]]);
  });

  it("CP-78: con tres miembros, la suma siempre es exacta", async () => {
    const s = await nuevo();
    const c3 = randomUUID();
    await sql`INSERT INTO miembro (id, perfil_id, nombre, rol) VALUES (${c3}, ${s.perfilId}, 'C', 'Otro')`;
    await s.como((db) => guardarReparto(db, s.perfilId, { [s.a]: "33.34", [s.b]: "33.33", [c3]: "33.33" }));
    const [deA, deC] = [await s.cuenta("De A", "900"), await s.cuenta("De C", "900", { titulares: { [c3]: "100" } })];
    const gasto = async (productoId: string, monto: string) => {
      const { id } = await s.registrar({ productoId, monto, deQuien: COMPARTIDO });
      return (await sql`SELECT m.nombre, v.parte::text FROM vw_transaccion_parte_miembro v JOIN miembro m ON m.id = v.miembro_id WHERE v.transaccion_id = ${id} ORDER BY 1`).map((f) => f.parte);
    };
    expect(await gasto(deC, "100")).toEqual(["33.3400", "33.3300", "33.3300"]);
    expect(await gasto(deA, "250")).toEqual(["83.3500", "83.3250", "83.3250"]);
  });
});

describe("EP-12 HU-03 a HU-06 · cuentas por cobrar", () => {
  it("CP-13, CP-14 y CP-16: separa lo que debe un tercero y lo cobra en partes", async () => {
    const s = await nuevo();
    const c = await s.cuenta("BBVA A", "5000");
    const dolares = await s.cuenta("Chase", "0", { moneda: "USD" });
    const { gasto, cxc } = await s.cena(c);
    expect(await s.partes(gasto)).toEqual(["350.0000", "350.0000"]);
    expect(await saldo(sql, "cuenta", c)).toBe("4000.0000");
    expect((await s.porCobrar()).filas[0]).toMatchObject({ quien: "Luis", estado: "Pendiente", pendiente: "300.0000", cobrado: "0.0000", acreedores: ["A"], dias: 45 });

    const primero = await s.cobrar(cxc, "100", c);
    expect((await s.porCobrar()).filas[0]).toMatchObject({ estado: "Parcial", pendiente: "200.0000", cobrado: "100.0000" });
    expect(await saldo(sql, "cuenta", c)).toBe("4100.0000");
    expect(await falla(s.cobrar(cxc, "250", c))).toBe("No puedes cobrar más de lo pendiente, que es $200.00 MXN.");
    expect(await falla(s.cobrar(cxc, "10", dolares))).toMatch(/misma moneda/);
    const [v] = await sql`SELECT parte::text, es_cobro_terceros, miembro_id FROM vw_transaccion_parte_miembro WHERE transaccion_id = ${primero.id}`;
    expect(v).toEqual({ parte: "100.0000", es_cobro_terceros: true, miembro_id: s.a });

    await s.cobrar(cxc, "200", c);
    expect(await s.porCobrar()).toMatchObject({ filas: [], totales: [], cerradas: 1 });
    expect((await s.porCobrar({ todas: true })).filas[0]).toMatchObject({ estado: "Cobrada", cobrado: "300.0000", pendiente: "0.0000" });
    expect(await falla(s.cobrar(cxc, "1", c))).toMatch(/pendiente/);

    const dos = ["600", "500"].map((monto, i) => ({ contraparte: { nombre: `Amigo ${i}`, tipo: "Persona" }, monto }));
    expect(await falla(s.registrar({ productoId: c, monto: "1000", porCobrar: dos }))).toBe("Lo que te deben suma $1,100.00 MXN, más que el gasto de $1,000.00 MXN.");
    expect(await falla(s.registrar({ productoId: c, monto: "1000", porCobrar: [{ contraparte: {}, monto: "5" }] }))).toMatch(/quién te debe/);
    const d = (await s.como((db) => detalleMovimiento(db, s.perfilId, gasto)))!;
    expect([d.deben.length, d.cobros.length, d.bitacora.filter((b) => b.entidad === "cuenta_por_cobrar").length]).toEqual([1, 2, 2]);
    await cuadra(s);
  });

  it("la base cuida el tope aunque no pase por la aplicación, también con dos cobros a la vez", async () => {
    const s = await nuevo();
    const c = await s.cuenta("BBVA A", "5000");
    const { gasto, cxc } = await s.cena(c);
    const reembolsos = await s.categoria("Reembolsos");
    const cobro = (monto: string, destino = c) => insertarTx(sql, s, { tipo: "Ingreso", destino, monto, categoriaId: reembolsos, extra: { cuenta_por_cobrar_id: cxc } });
    expect((await rechaza(cobro("300.0001"), "SIFX4")).detail).toBe("300.0000");
    await rechaza(cobro("1", await s.cuenta("Chase", "0", { moneda: "USD" })), "SIFX6");
    const dos = await Promise.allSettled([cobro("200"), cobro("200")]);
    expect(dos.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    const suelto = await insertarTx(sql, s, { tipo: "Ingreso", destino: c, monto: "5", categoriaId: reembolsos });
    await rechaza(sql`UPDATE transaccion SET cuenta_por_cobrar_id = ${cxc} WHERE id = ${suelto}`, "SIFI3");
    const [luis] = await sql`SELECT id FROM contraparte WHERE perfil_id = ${s.perfilId}`;
    const agregar = (tx: string, monto: string) => sql.begin(async (t) => {
      await t`SELECT sif.permitir_hijas(${tx})`;
      await t`INSERT INTO cuenta_por_cobrar (perfil_id, transaccion_id, contraparte_id, monto) VALUES (${s.perfilId}, ${tx}, ${luis!.id}, ${monto})`;
    });
    await rechaza(agregar(gasto, "700.0001"), "SIFX8");
    await rechaza(agregar(suelto, "1"), "SIFX8");
    await cuadra(s);
  });

  it("CP-15: condonar suma lo pendiente a quien pagó, sin mover dinero", async () => {
    const s = await nuevo();
    const c = await s.cuenta("BBVA A", "5000");
    const { gasto, cxc } = await s.cena(c, "300", { porCobrar: [{ contraparte: { nombre: "Luis", tipo: "Persona" }, monto: "300", notas: "Su parte" }] });
    await s.cobrar(cxc, "100", c);
    const antes = (await s.listar()).total;
    expect(await falla(s.como((db) => condonar(db, s.perfilId, cxc, " ", HOY)))).toMatch(/nota/);
    await s.como((db) => condonar(db, s.perfilId, cxc, "Ya no lo cobro", HOY));
    expect((await s.listar()).total).toBe(antes);
    const { bitacora } = (await s.como((db) => detalleMovimiento(db, s.perfilId, gasto)))!;
    expect(bitacora.at(-1)).toMatchObject({ entidad: "cuenta_por_cobrar", quien: "Luis", despues: { estado: "Condonada", monto_condonado: "200.0000" } });
    expect(await s.partes(gasto)).toEqual(["550.0000", "350.0000"]);
    expect((await s.porCobrar({ todas: true })).filas[0]).toMatchObject({ estado: "Condonada", condonado: "200.0000", cobrado: "100.0000", pendiente: "0.0000", notas: "Su parte\nYa no lo cobro" });
    expect(await falla(s.cobrar(cxc, "1", c))).toMatch(/pendiente/);
    await rechaza(sql`UPDATE cuenta_por_cobrar SET estado = 'Parcial', fecha_condonacion = NULL WHERE id = ${cxc}`, "SIFX7");
  });

  it("lo que pagó una cuenta mancomunada se cobra a favor de sus titulares", async () => {
    const s = await nuevo();
    const comun = await s.cuenta("Común", "5000", { titulares: { [s.a]: "60", [s.b]: "40" } });
    const sobre = await s.como((db) => crearApartado(db, s.perfilId, comun, { nombre: "Salidas", monto: "2000" }, HOY));
    const { cxc } = await s.cena(sobre, "300.01");
    const de = async (miembroId: string) => (await s.porCobrar({ miembroId })).totales[0]!.pendiente;
    expect([await de(s.a), await de(s.b)]).toEqual(["180.0060", "120.0040"]);
    const { id } = await s.cobrar(cxc, "100", comun);
    expect(await s.partes(id)).toEqual(["60.0000", "40.0000"]);
  });

  it("CP-17 a CP-19, CP-22 y CP-79 (vista): una devolución baja las partes; pagado de más aparece como a devolver", async () => {
    const s = await nuevo();
    const c = await s.cuenta("BBVA A", "5000");
    const reembolsos = await s.categoria("Reembolsos");
    // Lo que escribirá la reversión del Sprint 4 (A-2): reparto propio y ajustes de la cuenta por cobrar.
    const devolver = async (gasto: string, cxc: string, luis: string, partes: [string, string] | null) => {
      const r = randomUUID();
      await sql.begin(async (t) => {
        const tx = t as unknown as Sql;
        await tx`SELECT sif.permitir_hijas(${r})`;
        await insertarTx(tx, s, { tipo: "Ingreso", destino: c, monto: "200", categoriaId: reembolsos, ambito: "Compartido", revierte: gasto, extra: { id: r } });
        if (luis !== "0") await tx`INSERT INTO cuenta_por_cobrar_ajuste (perfil_id, cuenta_por_cobrar_id, transaccion_reversion_id, monto, fecha) VALUES (${s.perfilId}, ${cxc}, ${r}, ${luis}, '2027-01-25')`;
        if (partes) await tx`INSERT INTO transaccion_reparto (transaccion_id, miembro_id, perfil_id, monto) VALUES (${r}, ${s.a}, ${s.perfilId}, ${partes[0]}), (${r}, ${s.b}, ${s.perfilId}, ${partes[1]})`;
      });
    };
    for (const [luis, partes, queda] of [
      ["60", ["70", "70"], ["280.0000", "280.0000"]],
      ["60", null, ["280.0000", "280.0000"]],
      ["200", null, ["350.0000", "350.0000"]],
      ["0", ["200", "0"], ["150.0000", "350.0000"]],
    ] as [string, [string, string] | null, string[]][]) {
      const { gasto, cxc } = await s.cena(c);
      await devolver(gasto, cxc, luis, partes);
      expect(await s.partes(gasto)).toEqual(queda);
    }
    const { gasto, cxc } = await s.cena(c);
    const pago = await s.cobrar(cxc, "300", c);
    await devolver(gasto, cxc, "60", ["70", "70"]);
    const fila = async () => (await s.porCobrar({ todas: true })).filas.find((f) => f.id === cxc);
    expect(await fila()).toMatchObject({ estado: "Cobrada", reducido: "60.0000", cobrado: "300.0000", pendiente: "0.0000", aDevolver: "60.0000" });
    await insertarTx(sql, s, { tipo: "Gasto", origen: c, monto: "60", categoriaId: await s.categoria("Otro"), revierte: pago.id, extra: { cuenta_por_cobrar_id: cxc } });
    expect(await fila()).toMatchObject({ estado: "Cobrada", cobrado: "240.0000", aDevolver: "0.0000" });
    await cuadra(s);
  });
});

describe("EP-10 HU-05, HU-08 y HU-09 · clasificar, listar y ver", () => {
  it("filtra, ordena del más reciente al más antiguo y muestra la parte de cada quien", async () => {
    const s = await nuevo();
    const bbva = await s.cuenta("BBVA A", "5000");
    const nu = await s.cuenta("Nu B", "0", { titulares: { [s.b]: "100" } });
    const viaje = await s.como((db) => crearApartado(db, s.perfilId, bbva, { nombre: "Viaje", monto: "1000" }, "2027-01-02"));
    const super_ = (await s.registrar({ productoId: bbva, monto: "400", deQuien: COMPARTIDO, fecha: "2027-01-10" })).id;
    const hotel = (await s.registrar({ productoId: viaje, monto: "300", deQuien: s.b, fecha: "2027-01-12" })).id;
    const sueldo = (await s.registrar({ tipo: "Ingreso", productoId: nu, monto: "900", deQuien: s.b, fecha: "2027-01-11" })).id;
    const paso = (await s.registrar({ tipo: "Transferencia", productoId: nu, destinoId: bbva, monto: "50", fecha: "2027-01-11" })).id;
    const ids = async (f: FiltroMovimientos) => (await s.listar(f)).filas.map((m) => m.id);
    const propios = [super_, hotel, sueldo, paso];
    const solo = async (f: FiltroMovimientos) => (await ids(f)).filter((id) => propios.includes(id));
    expect(await solo({})).toEqual([hotel, paso, sueldo, super_]);
    expect(await ids({ desde: "2027-01-11", hasta: "2027-01-11" })).toEqual([paso, sueldo]);
    expect(await ids({ tipo: "Gasto" })).toEqual([hotel, super_]);
    expect(await solo({ producto: bbva })).toEqual([hotel, paso, super_]); // con sus apartados
    expect(await solo({ producto: viaje })).toEqual([hotel]);
    expect(await ids({ ambito: "Compartido" })).toEqual([super_]);
    expect(await ids({ categoria: await s.categoria("Alimentación") })).toEqual([hotel, super_]);
    expect(await ids({ estado: "Planeada" })).toEqual([]);
    expect(await ids({ vinculo: "porCobrar" })).toEqual([]);
    expect(await solo({ miembro: s.a })).toEqual([paso, super_]);
    expect(await solo({ miembro: s.b })).toEqual([hotel, paso, sueldo, super_]);
    expect((await s.listar({ miembro: s.b })).filas.map((m) => m.parte)).toEqual(["300.0000", null, "900.0000", "200.0000"]);
    expect((await s.listar({ producto: viaje })).filas[0]).toMatchObject({ origen: "BBVA A › Viaje", categoria: "Alimentación", responsable: "B" });
    // Otra persona no ve nada, y un filtro mal escrito se ignora.
    const ajeno = await nuevo();
    expect((await ajeno.como((db) => listarMovimientos(db, s.perfilId))).total).toBe(0);
    expect(await ajeno.como((db) => detalleMovimiento(db, s.perfilId, hotel))).toBeNull();
    expect((await s.listar({ producto: "x", tipo: "x", desde: "x" })).total).toBe((await s.listar()).total);
  });

  it("el detalle dice quién pagó, qué saldos cambió y su historia; clasificar no mueve saldos", async () => {
    const s = await nuevo();
    const bbva = await s.cuenta("BBVA A", "5000");
    const viaje = await s.como((db) => crearApartado(db, s.perfilId, bbva, { nombre: "Viaje", monto: "1000" }, HOY));
    const { id } = await s.registrar({ productoId: viaje, monto: "300", deQuien: s.b, motivo: "Salud", notas: "Doctor" });
    const ver = async (cual = id) => (await s.como((db) => detalleMovimiento(db, s.perfilId, cual)))!;
    expect(await ver()).toMatchObject({
      titulares: [{ nombre: "A", porcentaje: "100.00" }],
      partes: [{ nombre: "B", parte: "300.0000" }],
      efectos: [{ nombre: "BBVA A", cambio: "-300.0000" }, { nombre: "BBVA A › Viaje", cambio: "-300.0000" }],
      bitacora: [{ accion: "Alta" }],
    });
    // Apartar dinero no cambia la cuenta (D3).
    expect((await ver((await s.listar({ tipo: "Transferencia" })).filas[0]!.id)).efectos).toMatchObject([{ nombre: "BBVA A › Viaje", cambio: "1000.0000" }]);

    const clasificar = (cual: string, d: Parameters<typeof clasificarMovimiento>[3]) => s.como((db) => clasificarMovimiento(db, s.perfilId, cual, d));
    const salud = await s.categoria("Salud");
    await clasificar(id, { categoriaId: salud, decision: "Reactiva", notas: "Doctor y medicinas" });
    const despues = await ver();
    expect(despues).toMatchObject({ categoria: "Salud", fila: { motivo: null, tipoDecision: "Reactiva", notas: "Doctor y medicinas" } });
    expect(despues.bitacora[1]).toMatchObject({ accion: "Cambio", antes: { notas: "Doctor" }, despues: { notas: "Doctor y medicinas", categoria_id: salud } });
    expect(await falla(clasificar(id, { categoriaId: await s.categoria("Nómina") }))).toMatch(/no aplica/);

    const { cxc } = await s.cena(bbva);
    const cobro = await s.cobrar(cxc, "300", bbva);
    await clasificar(cobro.id, { categoriaId: salud, notas: "En efectivo" });
    expect(await ver(cobro.id)).toMatchObject({ categoria: "Reembolsos", esCobro: true, contraparte: "Luis" });
    await cuadra(s);
  });

  it("restarMontos es exacto", () => {
    expect(restarMontos("1000", ["300", "0.1", "0.2"])).toBe("699.7000");
    expect(restarMontos("100", ["100.0001"])).toBe("-0.0001");
  });
});
