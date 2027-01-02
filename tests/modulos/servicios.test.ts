/**
 * EP-5 completa y EP-10 HU-02, 03, 04, 06, 10, 12 y 13, con la sesión de la persona (RLS).
 * Escenarios CP-05, CP-52, CP-76, CP-77, CP-82 y CP-84.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { crearCliente } from "@/db/cliente";
import { comoUsuario } from "@/db/sesion";
import type { Db } from "@/db/tipos";
import { mensajeDeRechazo } from "@/lib/mensajes";
import { guardarAdjunto, prepararAdjunto, quitarAdjunto, rutaDe } from "@/modules/adjuntos/adjuntos";
import { opcionesEtiqueta } from "@/modules/etiquetas/etiquetas";
import { crearCuenta } from "@/modules/productos/cuentas";
import { guardarTipoCambio } from "@/modules/productos/tipoCambio";
import { guardarReparto } from "@/modules/reparto/reglas";
import { actualizarPlaneados, crearServicio, darDeBaja, detalleServicio, editarServicio, listarServicios, posiblesPagos, reactivarServicio, type DatosServicio, type FiltroServicios } from "@/modules/servicios/servicios";
import { opcionesServicio } from "@/modules/servicios/vinculo";
import { COMPARTIDO } from "@/modules/transacciones/catalogos";
import { detalleMovimiento, listarMovimientos } from "@/modules/transacciones/consultas";
import { corregirMovimiento, deshacerMovimiento } from "@/modules/transacciones/correcciones";
import { clasificarMovimiento, registrarMovimiento, type NuevoMovimiento } from "@/modules/transacciones/movimientos";
import { anularPlaneado, borrarPlaneado, cambiarPlaneado, confirmarPlaneado } from "@/modules/transacciones/planeadas";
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
  await como((db) => guardarReparto(db, p.perfilId, { [p.a]: "50", [p.b]: "50" }));
  const cuenta = await como((db) => crearCuenta(db, p.perfilId, { nombre: "Nómina", tipoCuenta: "Efectivo", moneda: "MXN", titulares: { [p.a]: "100" }, saldoInicial: "10000", fechaSaldo: "2027-01-01" }, HOY));
  const categoriaId = await p.categoria("Alimentación");
  const datosServicio = (c: Partial<DatosServicio> = {}): DatosServicio => ({
    nombre: "Internet", proveedor: { nombre: "Telmex" }, tipo: "Internet", importe: "549", moneda: "MXN", fechaPago: "2027-01-31", periodicidad: "Mensual", productoId: cuenta, categoriaId, deQuien: p.a, necesidad: "Importante", ...c,
  });
  const servicio = (c: Partial<DatosServicio> = {}) => como((db) => crearServicio(db, p.perfilId, datosServicio(c), HOY));
  const datos = (c: Partial<NuevoMovimiento> = {}): NuevoMovimiento => ({ tipo: "Gasto", productoId: cuenta, monto: "549", fecha: HOY, categoriaId, deQuien: p.a, ...c });
  const mover = async (c: Partial<NuevoMovimiento> = {}) => (await como((db) => registrarMovimiento(db, p.perfilId, datos(c), HOY))).id;
  const planear = (c: Partial<NuevoMovimiento> = {}) => mover({ planeado: true, fecha: "2027-02-15", ...c });
  const ver = async (id: string) => (await como((db) => detalleMovimiento(db, p.perfilId, id)))!;
  const verServicio = async (id: string, hoy = HOY) => (await como((db) => detalleServicio(db, p.perfilId, id, hoy)))!;
  const proximos = async (id: string, hoy = HOY) => (await como((db) => opcionesServicio(db, p.perfilId, hoy))).find((s) => s.id === id)!.proximos;
  const listar = (f: FiltroServicios = {}) => como((db) => listarServicios(db, p.perfilId, HOY, f));
  const enCuenta = () => saldo(sql, "cuenta", cuenta);
  const confirmar = (id: string, c: Partial<NuevoMovimiento> = {}) => como((db) => confirmarPlaneado(db, p.perfilId, id, datos(c), HOY));
  const cuadra = async () => expect(await diferencias(sql, p)).toHaveLength(0);
  return { ...p, como, cuenta, categoriaId, datosServicio, servicio, datos, mover, planear, ver, verServicio, proximos, listar, enCuenta, confirmar, cuadra };
}

const falla = async (promesa: Promise<unknown>) => {
  const error = await promesa.then(() => null, (e: unknown) => e);
  expect(error, "se esperaba un rechazo").not.toBeNull();
  const mensaje = mensajeDeRechazo(error);
  expect(mensaje, String((error as { cause?: unknown }).cause ?? error)).not.toBeNull();
  return mensaje;
};

describe("EP-10 HU-02, HU-03, HU-04 y HU-10 · movimientos planeados", () => {
  it("anotar no mueve el saldo; confirmar usa lo que de verdad pasó y conserva lo esperado", async () => {
    const s = await nuevo();
    const id = await s.planear({ monto: "800", notas: "Gas" });
    expect(await s.enCuenta()).toBe("10000.0000");
    expect(await s.ver(id)).toMatchObject({ estado: "Planeada", fecha: "2027-02-15", monto: "800.0000" });
    await s.como((db) => cambiarPlaneado(db, s.perfilId, id, s.datos({ monto: "820", fecha: "2027-02-16" }), HOY));
    expect(await s.enCuenta()).toBe("10000.0000");
    await s.confirmar(id, { monto: "815.50", fecha: "2027-01-19" });
    expect(await s.enCuenta()).toBe("9184.5000");
    expect(await s.ver(id)).toMatchObject({ estado: "Confirmada", fecha: "2027-01-19", monto: "815.5000", fila: { fuePlaneada: true, montoEsperado: "820.0000", fechaEsperada: "2027-02-16" } });
    expect(await falla(s.confirmar(id))).toBe("Ese movimiento ya se confirmó.");
    await s.cuadra();
  });

  it("confirmar admite reparto, y una transferencia mueve las dos cuentas", async () => {
    const s = await nuevo();
    const id = await s.planear({ monto: "100", deQuien: COMPARTIDO });
    await s.confirmar(id, { monto: "100", deQuien: COMPARTIDO, reparto: { criterio: "porcentaje", valores: { [s.a]: "70", [s.b]: "30" } } });
    expect((await s.ver(id)).partes.map((x) => x.parte).sort()).toEqual(["30.0000", "70.0000"]);
    const otra = await s.como((db) => crearCuenta(db, s.perfilId, { nombre: "Ahorro", tipoCuenta: "Efectivo", moneda: "MXN", titulares: { [s.a]: "100" }, saldoInicial: "0", fechaSaldo: "2027-01-01" }, HOY));
    const t = { tipo: "Transferencia", destinoId: otra, monto: "500", categoriaId: await s.categoria("Ahorro") };
    await s.confirmar(await s.planear(t), t);
    expect([await s.enCuenta(), await saldo(sql, "cuenta", otra)]).toEqual(["9400.0000", "500.0000"]);
    await s.cuadra();
  });

  it("valida la fecha y que no sea un ajuste", async () => {
    const s = await nuevo();
    await falla(s.planear({ fecha: "2027-01-19" }));
    await falla(s.planear({ tipo: "Ajuste", sentido: "sube", notas: "x" }));
    await falla(s.mover({ fecha: "2027-01-21" }));
  });

  it("anular la deja a la vista sin mover saldos; borrar solo quita planeadas", async () => {
    const s = await nuevo();
    const [a, b] = [await s.planear(), await s.planear({ deQuien: COMPARTIDO, etiquetas: ["Casa"] })];
    await s.como((db) => anularPlaneado(db, s.perfilId, a));
    expect(await falla(s.confirmar(a))).toBe("Ese movimiento ya se anuló.");
    await s.como((db) => borrarPlaneado(db, s.perfilId, b));
    const todos = await s.como((db) => listarMovimientos(db, s.perfilId, {}));
    expect(todos.filas.filter((f) => f.tipo === "Gasto").map((f) => [f.id, f.estado])).toEqual([[a, "Anulada"]]);
    const gasto = await s.mover();
    expect(await falla(s.como((db) => borrarPlaneado(db, s.perfilId, gasto)))).toBe("Ese movimiento ya se confirmó.");
    // Ni por fuera de la aplicación.
    await rechaza(sql`DELETE FROM transaccion WHERE id = ${gasto}`, "SIFI6");
    await rechaza(sql`DELETE FROM transaccion WHERE id = ${a}`, "SIFI6");
    expect(await s.enCuenta()).toBe("9451.0000");
  });

  it("otra persona no confirma, cambia ni borra lo ajeno (X-02)", async () => {
    const [s, otro] = [await nuevo(), await nuevo()];
    const id = await s.planear();
    for (const fn of [
      (db: Db) => confirmarPlaneado(db, otro.perfilId, id, otro.datos(), HOY),
      (db: Db) => borrarPlaneado(db, otro.perfilId, id),
      (db: Db) => anularPlaneado(db, s.perfilId, id),
    ])
      expect(await falla(otro.como<unknown>(fn))).toBe("Ese movimiento no existe en tu perfil.");
  });
});

describe("EP-5 · servicios", () => {
  it("HU-01 y HU-04: crea con su proveedor y dice cuándo toca", async () => {
    const s = await nuevo();
    const id = await s.servicio();
    expect(await s.verServicio(id)).toMatchObject({ proveedor: "Telmex", importe: "549.0000", moneda: "MXN", mensual: "549.00", proxima: "2027-01-31", planeadoId: null, producto: "Nómina" });
    expect(await falla(s.servicio({ nombre: " internet " }))).toMatch(/Ya hay un servicio activo con ese nombre/);
    expect(await falla(s.servicio({ nombre: "Luz", importe: "0" }))).toMatch(/mayor que 0/);
    expect(await falla(s.servicio({ nombre: "Luz", proveedor: {} }))).toBe("Escribe a quién se le paga.");
    expect(await falla(s.servicio({ nombre: "Luz", fechaContratacion: "2027-02-01", fechaFinContrato: "2027-01-01" }))).toMatch(/antes de empezar/);
  });

  it("CP-77: desde el día 31, cada pago se cuenta desde el primero", async () => {
    const s = await nuevo();
    const id = await s.servicio();
    expect((await s.proximos(id)).slice(0, 4)).toEqual(["2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30"]);
    await s.planear({ fecha: "2027-01-31", servicio: { servicioId: id, ocurrencia: "2027-01-31" } });
    await s.planear({ fecha: "2027-02-28", servicio: { servicioId: id, ocurrencia: "2027-02-28" } });
    expect((await s.proximos(id))[0]).toBe("2027-03-31");
    expect(await s.verServicio(id)).toMatchObject({ proxima: "2027-01-31", sinAnotar: ["2027-03-31"] });
  });

  it("un servicio con una fecha vieja no propone pagos de antes de SIF", async () => {
    const s = await nuevo();
    expect((await s.proximos(await s.servicio({ fechaPago: "2024-05-25" })))[0]).toBe("2027-01-25");
  });

  it("CP-52 y HU-06: un pago se anota una vez; anulado, se puede volver a anotar; un cargo extra no cuenta", async () => {
    const s = await nuevo();
    const id = await s.servicio();
    const servicio = { servicioId: id, ocurrencia: "2027-01-31" };
    const a = await s.planear({ fecha: "2027-01-31", servicio });
    expect(await s.ver(a)).toMatchObject({ servicio: { id, nombre: "Internet" }, fila: { necesidadPercibida: "Importante", origenOcurrencia: "Servicio" } });
    expect(await falla(s.mover({ servicio }))).toBe("Ese pago ya se generó para esa fecha.");
    await s.mover({ servicio: { servicioId: id }, monto: "50" });
    await s.mover({ servicio: { servicioId: id }, monto: "60" });
    await s.como((db) => anularPlaneado(db, s.perfilId, a));
    const b = await s.mover({ servicio });
    // V-1: reembolsado por completo tampoco se genera otra vez.
    await s.como((db) => deshacerMovimiento(db, s.perfilId, b, { caso: "devuelto", fecha: HOY, monto: "549" }, HOY));
    expect(await falla(s.mover({ servicio }))).toBe("Ese pago ya se generó para esa fecha.");
  });

  it("CP-76: dos a la vez dejan uno", async () => {
    const s = await nuevo();
    const servicio = { servicioId: await s.servicio(), ocurrencia: "2027-01-31" };
    const r = await Promise.allSettled([s.mover({ servicio }), s.mover({ servicio })]);
    expect(r.map((x) => x.status).sort()).toEqual(["fulfilled", "rejected"]);
  });

  it("HU-02: cambiar el importe no toca lo planeado, pero ofrece actualizarlo", async () => {
    const s = await nuevo();
    const id = await s.servicio();
    const pagado = await s.mover({ servicio: { servicioId: id, ocurrencia: "2027-01-31" } });
    const planeado = await s.planear({ fecha: "2027-02-28", servicio: { servicioId: id, ocurrencia: "2027-02-28" } });
    await s.como((db) => editarServicio(db, s.perfilId, id, s.datosServicio({ importe: "599" }), HOY));
    expect(await s.verServicio(id)).toMatchObject({ importe: "599.0000", desactualizados: 1 });
    expect((await s.ver(planeado)).monto).toBe("549.0000");
    expect(await s.como((db) => actualizarPlaneados(db, s.perfilId, id, HOY))).toBe(1);
    expect([(await s.ver(planeado)).monto, (await s.ver(pagado)).monto]).toEqual(["599.0000", "549.0000"]);
    expect((await s.verServicio(id)).desactualizados).toBe(0);
  });

  it("HU-03 y HU-07: la baja conserva el historial; reactivar no regresa lo anulado", async () => {
    const s = await nuevo();
    const id = await s.servicio();
    await s.mover({ servicio: { servicioId: id, ocurrencia: "2027-01-31" } });
    const planeado = await s.planear({ fecha: "2027-02-28", servicio: { servicioId: id, ocurrencia: "2027-02-28" } });
    await s.como((db) => darDeBaja(db, s.perfilId, id, true));
    expect((await s.ver(planeado)).estado).toBe("Anulada");
    expect(await s.verServicio(id)).toMatchObject({ estado: "Inactivo", proxima: null, pagos: [{ monto: "549.0000" }], planeados: [] });
    expect(await s.listar()).toMatchObject({ servicios: [], bajas: 1, totales: [] });
    const otro = await s.servicio();
    expect(await falla(s.como((db) => reactivarServicio(db, s.perfilId, id)))).toMatch(/Ya hay un servicio activo con ese nombre/);
    await s.como((db) => darDeBaja(db, s.perfilId, otro, false));
    await s.como((db) => reactivarServicio(db, s.perfilId, id));
    expect(await s.verServicio(id)).toMatchObject({ estado: "Activo", proxima: "2027-02-28", planeados: [] });
  });

  it("CP-84 y HU-05: equivalente mensual, filtros y total en pesos", async () => {
    const s = await nuevo();
    await s.servicio({ nombre: "Luz", tipo: "Energia", importe: "600", periodicidad: "Bimestral", deQuien: COMPARTIDO });
    await s.servicio({ nombre: "Limpieza", tipo: "Otro", importe: "300", periodicidad: "Semanal", deQuien: s.b });
    expect((await s.listar()).servicios.map((x) => [x.nombre, x.mensual])).toEqual([["Limpieza", "1300.00"], ["Luz", "300.00"]]);
    expect((await s.listar()).totales).toEqual([{ moneda: "MXN", mensual: "1600.0000" }]);
    expect((await s.listar({ tipo: "Energia" })).servicios).toHaveLength(1);
    expect((await s.listar({ deQuien: s.b })).servicios.map((x) => x.nombre)).toEqual(["Limpieza"]);
    expect((await s.listar({ deQuien: COMPARTIDO })).servicios.map((x) => x.nombre)).toEqual(["Luz"]);
    const usd = await s.como((db) => crearCuenta(db, s.perfilId, { nombre: "Dólares", tipoCuenta: "Efectivo", moneda: "USD", titulares: { [s.a]: "100" }, saldoInicial: "0", fechaSaldo: "2027-01-01" }, HOY));
    await s.servicio({ nombre: "Música", tipo: "Entretenimiento", importe: "10", moneda: "USD", productoId: usd });
    expect((await s.listar()).totales).toEqual([{ moneda: "MXN", mensual: "1600.0000" }, { moneda: "USD", mensual: "10.0000" }]);
    await s.como((db) => guardarTipoCambio(db, s.perfilId, HOY, "17.5", HOY));
    expect((await s.listar()).totales).toEqual([{ moneda: "MXN", mensual: "1775.0000" }]);
  });

  it("CP-107 (U-8): cobra en su moneda aunque se pague con una cuenta de otra", async () => {
    const s = await nuevo();
    const usd = await s.como((db) => crearCuenta(db, s.perfilId, { nombre: "Dólares", tipoCuenta: "Efectivo", moneda: "USD", titulares: { [s.a]: "100" }, saldoInicial: "100", fechaSaldo: "2027-01-01" }, HOY));
    const id = await s.servicio({ productoId: usd });
    expect(await s.verServicio(id)).toMatchObject({ importe: "549.0000", moneda: "MXN", mensual: "549.00", producto: "Dólares" });
    expect((await s.listar()).totales).toEqual([{ moneda: "MXN", mensual: "549.0000" }]);
    expect(await falla(s.servicio({ nombre: "Otro", moneda: "EUR" }))).toBe("Elige en qué moneda se cobra.");

    // Lo pagado es lo que salió de la cuenta; el importe del servicio no cambia.
    await s.mover({ productoId: usd, monto: "31.02", servicio: { servicioId: id, ocurrencia: "2027-01-31" } });
    expect(await saldo(sql, "cuenta", usd)).toBe("68.9800");
    expect(await s.verServicio(id)).toMatchObject({ importe: "549.0000", pagos: [{ monto: "31.0200", moneda: "USD" }] });

    // Lo planeado es un estimado: sin tipo de cambio no se compara ni se cambia.
    const enUsd = await s.planear({ productoId: usd, monto: "30", fecha: "2027-02-28", servicio: { servicioId: id, ocurrencia: "2027-02-28" } });
    const enMxn = await s.planear({ monto: "500", fecha: "2027-03-31", servicio: { servicioId: id, ocurrencia: "2027-03-31" } });
    const actualizar = () => s.como((db) => actualizarPlaneados(db, s.perfilId, id, HOY));
    expect(await s.verServicio(id)).toMatchObject({ desactualizados: 1, equivale: null });
    expect(await actualizar()).toBe(1);
    expect([(await s.ver(enUsd)).monto, (await s.ver(enMxn)).monto]).toEqual(["30.0000", "549.0000"]);
    await s.como((db) => guardarTipoCambio(db, s.perfilId, HOY, "17.5", HOY));
    expect(await s.verServicio(id)).toMatchObject({ desactualizados: 1, equivale: { importe: "31.37", moneda: "USD" } });
    expect(await actualizar()).toBe(1);
    expect([(await s.ver(enUsd)).monto, (await s.ver(enMxn)).monto]).toEqual(["31.3700", "549.0000"]);
    expect((await s.verServicio(id)).desactualizados).toBe(0);
    await s.cuadra();
  });

  it("CP-108 (U-9): con la fecha del último pago, el que sigue se cuenta desde ahí y se enlaza el gasto que ya existía", async () => {
    const s = await nuevo();
    const ultimo = { fechaPago: "2027-01-05", ultimoPago: true };
    const telmex = { contraparte: { nombre: "Telmex" } };
    const suyo = await s.mover({ ...telmex, fecha: "2027-01-07", monto: "530", notas: "Recibo" });
    const igual = await s.mover({ fecha: "2027-01-10" });
    const cerca = await s.mover({ fecha: "2027-01-05", monto: "80" });
    const lejos = await s.mover({ fecha: "2027-01-13" });
    await s.planear();
    const proveedorId = (await s.ver(suyo)).fila.contraparteId!;
    const buscar = (x = s) => x.como((db) => posiblesPagos(db, x.perfilId, "2027-01-05", proveedorId, "549"));
    expect((await buscar()).map((p) => p.id)).toEqual([suyo, igual, cerca]);
    expect(await buscar(await nuevo())).toEqual([]);

    const antes = await s.enCuenta();
    const id = await s.servicio({ ...ultimo, pagoId: suyo });
    expect(await s.enCuenta()).toBe(antes);
    expect(await s.verServicio(id)).toMatchObject({ proxima: "2027-02-05", conPagos: true, pagos: [{ id: suyo, monto: "530.0000", fecha: "2027-01-07", ocurrencia: "2027-01-05" }] });
    expect(await s.ver(suyo)).toMatchObject({ monto: "530.0000", notas: "Recibo", fila: { necesidadPercibida: "Importante" } });
    expect((await buscar()).map((p) => p.id)).toEqual([igual, cerca]);

    // Sin enlazar tampoco se propone otra vez el que ya se pagó, aunque después venga más de uno.
    const sin = await s.servicio({ ...ultimo, nombre: "Luz" });
    expect(await s.verServicio(sin)).toMatchObject({ proxima: "2027-02-05", conPagos: false, pagos: [] });
    expect((await s.proximos(sin, "2027-03-20")).slice(0, 2)).toEqual(["2027-02-05", "2027-03-05"]);
    expect((await s.proximos(await s.servicio({ nombre: "Renta", fechaPago: "2026-12-31", ultimoPago: true }))).slice(0, 2)).toEqual(["2027-01-31", "2027-02-28"]);
    // Al editar se puede enlazar después; sin decir cuál es, la fecha sigue siendo la de uno ya pagado.
    const editar = (c: Partial<DatosServicio>) => s.como((db) => editarServicio(db, s.perfilId, sin, s.datosServicio({ nombre: "Luz", fechaPago: "2027-01-05", ...c }), HOY));
    await editar({ importe: "600" });
    expect((await s.proximos(sin))[0]).toBe("2027-02-05");
    await editar({ ...ultimo, pagoId: lejos });
    expect((await s.verServicio(sin)).pagos).toMatchObject([{ id: lejos }]);

    for (const pagoId of [suyo, "no"]) expect(await falla(s.servicio({ ...ultimo, nombre: "Agua", pagoId }))).toMatch(/ya no se puede enlazar/);
    expect(await falla(s.servicio({ nombre: "Agua", fechaPago: "2027-01-21", ultimoPago: true }))).not.toBeNull();
    const otro = await nuevo();
    expect(await falla(otro.servicio({ ...ultimo, pagoId: cerca }))).toMatch(/ya no se puede enlazar/);
    await s.cuadra();
  });

  it("CP-82: corregir el pago de un servicio conserva su vínculo y sus etiquetas", async () => {
    const s = await nuevo();
    const id = await s.servicio();
    const gasto = await s.mover({ servicio: { servicioId: id, ocurrencia: "2027-01-31" }, etiquetas: ["Casa"] });
    const r = await s.como((db) => corregirMovimiento(db, s.perfilId, gasto, s.datos({ monto: "594" }), HOY));
    expect(await s.ver(r.id)).toMatchObject({ servicio: { id }, etiquetas: ["Casa"], fila: { fechaOcurrencia: "2027-01-31", origenOcurrencia: "Servicio" } });
    expect((await s.verServicio(id)).pagos).toMatchObject([{ id: r.id, monto: "594.0000" }]);
    expect((await s.proximos(id))[0]).toBe("2027-02-28");
    await s.cuadra();
  });

  it("EP-10 HU-06: un gasto ya registrado se liga a su servicio; lo ajeno no", async () => {
    const [s, otro] = [await nuevo(), await nuevo()];
    const id = await s.servicio();
    const gasto = await s.mover();
    const ligar = (servicioId: string, ocurrencia = "") => s.como((db) => clasificarMovimiento(db, s.perfilId, gasto, { categoriaId: s.categoriaId, servicio: { servicioId, ocurrencia } }));
    await ligar(id, "2027-01-31");
    expect(await s.ver(gasto)).toMatchObject({ servicio: { id }, fila: { necesidadPercibida: "Importante" } });
    expect(await falla(ligar(await otro.servicio()))).toBe("Ese servicio no existe en tu perfil.");
    await ligar("");
    expect((await s.ver(gasto)).servicio ?? null).toBeNull();
    expect(await otro.como((db) => detalleServicio(db, otro.perfilId, id, HOY))).toBeNull();
  });
});

describe("EP-10 HU-13 · etiquetas y archivos", () => {
  it("las etiquetas se reutilizan, se filtran y se quitan", async () => {
    const s = await nuevo();
    const id = await s.mover({ etiquetas: ["Viaje", "viaje", ""] });
    await s.mover({ etiquetas: ["VIAJE", "Oaxaca"] });
    const todas = await s.como((db) => opcionesEtiqueta(db, s.perfilId));
    expect(todas.map((e) => e.nombre)).toEqual(["Oaxaca", "Viaje"]);
    expect((await s.como((db) => listarMovimientos(db, s.perfilId, { etiqueta: todas[1]!.id }))).total).toBe(2);
    await s.como((db) => clasificarMovimiento(db, s.perfilId, id, { categoriaId: s.categoriaId, etiquetas: [] }));
    expect((await s.ver(id)).etiquetas).toEqual([]);
  });

  it("valida el archivo y lo liga solo a su movimiento", async () => {
    const [s, otro] = [await nuevo(), await nuevo()];
    const id = await s.mover();
    const pdf = { nombre: "Recibo año.pdf", tipo: "application/pdf", bytes: 1000 };
    const preparar = (a = pdf, x = s) => x.como((db) => prepararAdjunto(db, x.perfilId, id, a));
    expect(await falla(preparar({ ...pdf, tipo: "text/html" }))).toMatch(/imágenes/);
    expect(await falla(preparar({ ...pdf, bytes: 10 * 1024 * 1024 + 1 }))).toMatch(/10 MB/);
    expect(await falla(preparar(pdf, otro))).toMatch(/no existe/);
    const ruta = await preparar();
    expect(ruta).toMatch(new RegExp(`^${s.perfilId}/${id}/[0-9a-f-]{36}-Recibo_an_?o\\.pdf$`));
    await s.como((db) => guardarAdjunto(db, s.perfilId, id, ruta, pdf.nombre, pdf));
    const [adjunto] = (await s.ver(id)).adjuntos;
    expect(adjunto).toMatchObject({ nombre: pdf.nombre, bytes: 1000 });
    expect(await otro.como((db) => rutaDe(db, otro.perfilId, adjunto!.id))).toBeNull();
    expect(await falla(s.como((db) => guardarAdjunto(db, s.perfilId, id, `${otro.perfilId}/${id}/${randomUUID()}-x.pdf`, "x.pdf", pdf)))).toMatch(/no es de este movimiento/);
    // Al corregir, el archivo pasa al movimiento correcto.
    const r = await s.como((db) => corregirMovimiento(db, s.perfilId, id, s.datos({ monto: "500" }), HOY));
    expect((await s.ver(r.id)).adjuntos).toHaveLength(1);
    expect(await s.como((db) => quitarAdjunto(db, s.perfilId, adjunto!.id))).toBe(ruta);
  });

  it("la política del almacén solo deja ver y subir a la carpeta del perfil propio (X-02)", async () => {
    const [s, otro] = [await nuevo(), await nuevo()];
    const subir = (x: typeof s, carpeta: string) => x.como((db) => db.execute(`INSERT INTO storage.objects (bucket_id, name) VALUES ('adjuntos', '${carpeta}/a/b.pdf')`));
    await subir(s, s.perfilId);
    const error = await subir(otro, s.perfilId).then(() => null, (e: { cause?: { code?: string } }) => e.cause?.code);
    expect(error).toBe("42501");
    const ve = (x: typeof s) => x.como(async (db) => ((await db.execute(`SELECT name FROM storage.objects WHERE name LIKE '${s.perfilId}/%'`)) as unknown as object[]).length);
    expect([await ve(s), await ve(otro)]).toEqual([1, 0]);
  });
});
