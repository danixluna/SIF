/**
 * EP-2 (contrapartes) y EP-3 HU-01 a 07 y 10 a 15 (cuentas, apartados y tarjetas), con la sesión de la persona (RLS).
 * Escenarios CP-01, CP-02, CP-04, CP-05, CP-06, CP-60, CP-64 y CP-65 en lo que toca a este sprint.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { crearCliente } from "@/db/cliente";
import { comoUsuario } from "@/db/sesion";
import type { Db } from "@/db/tipos";
import { mensajeDeRechazo } from "@/lib/mensajes";
import { cambiarEstadoContraparte, crearContraparte, editarContraparte, listarContrapartes } from "@/modules/contrapartes/contrapartes";
import { desactivarMiembro } from "@/modules/perfil-miembros/miembros";
import { crearApartado, moverDinero } from "@/modules/productos/apartados";
import { configurarRendimiento, crearCuenta, desactivarProducto, editarCuenta, planeadasPendientes, reactivarProducto, type NuevaCuenta } from "@/modules/productos/cuentas";
import { cuadrarSaldo } from "@/modules/productos/cuadrar";
import { agregarInstitucion, listarInstituciones } from "@/modules/productos/instituciones";
import { detalleCuenta, resumenProductos } from "@/modules/productos/resumen";
import { guardarTipoCambio } from "@/modules/productos/tipoCambio";
import { editarTarjeta, listarTarjetas, productosParaTarjeta, reactivarTarjeta, registrarTarjeta } from "@/modules/tarjetas/tarjetas";
import { conectar, crearPerfil, diferencias, insertarTx, rechaza, type Perfil, type Sql } from "../db/ayudantes";

const HOY = "2027-01-31";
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

type S = Perfil & {
  como: <T>(fn: (db: Db) => Promise<T>) => Promise<T>;
  cuenta: (nombre: string, saldo?: string, cambios?: Partial<NuevaCuenta>) => Promise<string>;
  ver: (id: string) => Promise<[string, string, string]>;
};

async function nuevo(): Promise<S> {
  const p = await crearPerfil(sql);
  const como: S["como"] = (fn) => comoUsuario(cliente.db, p.usuarioId, fn);
  return {
    ...p,
    como,
    cuenta: (nombre, saldo = "0", cambios = {}) =>
      como((db) => crearCuenta(db, p.perfilId, { nombre, tipoCuenta: "Efectivo", moneda: "MXN", titulares: { [p.a]: "100" }, saldoInicial: saldo, fechaSaldo: "2027-01-01", ...cambios }, HOY)),
    /** [saldo, reservado, disponible] */
    ver: async (id) => {
      const d = (await como((db) => detalleCuenta(db, p.perfilId, id)))!;
      return [d.cuenta.saldoActual, d.reservado, d.disponible].map((v) => Number(v).toFixed(2)) as [string, string, string];
    },
  };
}

const falla = async (promesa: Promise<unknown>) => {
  const error = await promesa.then(() => null, (e: unknown) => e);
  expect(error, "se esperaba un rechazo").not.toBeNull();
  const mensaje = mensajeDeRechazo(error);
  expect(mensaje, String((error as { cause?: unknown }).cause ?? error)).not.toBeNull();
  return mensaje;
};

const movimientos = (s: S, producto: string) => sql<{ tipo: string; origen: string | null; destino: string | null; monto: string; fecha: string; categoria: string | null; notas: string | null }[]>`
  SELECT t.tipo::text, t.producto_origen_id AS origen, t.producto_destino_id AS destino, t.monto_real::text AS monto, t.fecha_real::text AS fecha, c.nombre AS categoria, t.notas
    FROM transaccion t LEFT JOIN categoria c ON c.id = t.categoria_id
   WHERE t.perfil_id = ${s.perfilId} AND ${producto} IN (t.producto_origen_id, t.producto_destino_id) ORDER BY t.fecha_registro`;

describe("EP-2 · contrapartes", () => {
  it("CP-60: un nombre activo no se repite; se busca sin acentos por nombre o alias", async () => {
    const s = await nuevo();
    const crear = (nombre: string, tipo = "Persona", alias = "") => s.como((db) => crearContraparte(db, s.perfilId, { nombre, tipo, alias }));
    const listar = async (f: Parameters<typeof listarContrapartes>[2]) => (await s.como((db) => listarContrapartes(db, s.perfilId, f))).filas.map((c) => c.nombre);
    const jose = await crear("José Pérez");
    await crear("Telmex", "Empresa", "Teléfono de casa");
    expect(await falla(crear(" jose perez "))).toMatch(/Ya hay una contraparte activa/);
    expect(await falla(crear("X", "Banco"))).toMatch(/tipo/);
    expect(await listar({ buscar: "Jose" })).toEqual(["José Pérez"]);
    expect(await listar({ buscar: "telefono" })).toEqual(["Telmex"]);
    expect(await listar({ buscar: "%" })).toEqual([]);
    expect(await listar({ tipo: "Empresa" })).toEqual(["Telmex"]);

    await s.como((db) => cambiarEstadoContraparte(db, s.perfilId, jose, "Inactivo"));
    expect(await listar({ buscar: "jose" })).toEqual([]);
    expect(await listar({ buscar: "jose", inactivas: true })).toEqual(["José Pérez"]);
    await crear("Jose Perez");
    expect(await falla(s.como((db) => cambiarEstadoContraparte(db, s.perfilId, jose, "Activo")))).toMatch(/Ya hay una/);
    await s.como((db) => editarContraparte(db, s.perfilId, jose, { nombre: "José Pérez Gómez", tipo: "Persona" }));
    await s.como((db) => cambiarEstadoContraparte(db, s.perfilId, jose, "Activo"));
  });

  it("un miembro no se registra como contraparte, y otra persona no ve las mías", async () => {
    const [s, ajeno] = [await nuevo(), await nuevo()];
    expect(await falla(s.como((db) => crearContraparte(db, s.perfilId, { nombre: " b ", tipo: "Persona" })))).toMatch(/ya es miembro/);
    const id = await s.como((db) => crearContraparte(db, s.perfilId, { nombre: "B", tipo: "Empresa" }));
    expect((await ajeno.como((db) => listarContrapartes(db, s.perfilId))).total).toBe(0);
    expect(await falla(ajeno.como((db) => cambiarEstadoContraparte(db, s.perfilId, id, "Inactivo")))).toMatch(/no existe/);
  });

  it("muestra lo que falta cobrar: solo gastos confirmados, menos cobros, y nada si se condonó", async () => {
    const s = await nuevo();
    const cuenta = await s.cuenta("Efectivo", "5000");
    const luis = await s.como((db) => crearContraparte(db, s.perfilId, { nombre: "Luis", tipo: "Persona" }));
    const gasto = async (estado: "Confirmada" | "Planeada") => {
      const cxc = randomUUID();
      await sql.begin(async (tx) => {
        const g = randomUUID();
        await tx`SELECT sif.permitir_hijas(${g})`;
        await insertarTx(tx as unknown as Sql, s, { tipo: "Gasto", origen: cuenta, monto: "1000", categoriaId: await s.categoria("Otro"), estado, extra: { id: g } });
        await tx`INSERT INTO cuenta_por_cobrar (id, perfil_id, transaccion_id, contraparte_id, monto) VALUES (${cxc}, ${s.perfilId}, ${g}, ${luis}, 300)`;
      });
      return cxc;
    };
    const debe = async () => (await s.como((db) => listarContrapartes(db, s.perfilId))).filas[0]!.porCobrar;
    await gasto("Planeada");
    expect(await debe()).toEqual([]);
    const cxc = await gasto("Confirmada");
    expect(await debe()).toEqual([{ moneda: "MXN", saldo: "300.0000" }]);
    await insertarTx(sql, s, { tipo: "Ingreso", destino: cuenta, monto: "120", categoriaId: await s.categoria("Reembolsos"), extra: { cuenta_por_cobrar_id: cxc } });
    expect(await debe()).toEqual([{ moneda: "MXN", saldo: "180.0000" }]);
    await sql`UPDATE cuenta_por_cobrar SET estado = 'Condonada', fecha_condonacion = '2027-01-20', monto_condonado = 180 WHERE id = ${cxc}`;
    expect(await debe()).toEqual([]);
  });
});

describe("EP-3 HU-01, HU-02, HU-04 y HU-10 · cuentas", () => {
  it("CP-01: el saldo inicial es un Ajuste; con 0 no se registra nada, y puede empezar en negativo", async () => {
    const s = await nuevo();
    const bbva = await s.cuenta("BBVA A", "$10,000.00");
    expect(await s.ver(bbva)).toEqual(["10000.00", "0.00", "10000.00"]);
    expect(await movimientos(s, bbva)).toEqual([
      { tipo: "Ajuste", origen: null, destino: bbva, monto: "10000.0000", fecha: "2027-01-01", categoria: null, notas: "Saldo inicial" },
    ]);
    expect(await movimientos(s, await s.cuenta("Vacía"))).toEqual([]);
    expect(await s.ver(await s.cuenta("Sobregirada", "-250.5"))).toEqual(["-250.50", "0.00", "-250.50"]);
    expect(await diferencias(sql, s)).toEqual([]);
  });

  it("rechaza lo que no es válido sin dejar nada a medias", async () => {
    const s = await nuevo();
    await s.cuenta("Nómina");
    expect(await falla(s.cuenta(" nomina "))).toMatch(/Ya hay uno activo/);
    expect(await falla(s.cuenta("B1", "0", { tipoCuenta: "Bancaria" }))).toMatch(/institución/);
    expect(await falla(s.cuenta("B2", "1234,50"))).toMatch(/solo números/);
    expect(await falla(s.cuenta("B3", "1.23456"))).toMatch(/4 decimales/);
    expect(await falla(s.cuenta("B4", "10", { fechaSaldo: "2027-02-01" }))).toMatch(/posterior a hoy/);
    expect(await falla(s.cuenta("B5", "0", { titulares: { [s.a]: "60", [s.b]: "30" } }))).toBe("Los porcentajes suman 90.00 % y deben sumar 100 %.");
    const ajeno = await nuevo();
    expect(await falla(s.cuenta("B6", "0", { titulares: { [ajeno.a]: "100" } }))).toMatch(/miembros activos/);
    expect((await s.como((db) => resumenProductos(db, s.perfilId, HOY))).productos).toHaveLength(1);
  });

  it("CP-65: corregir titulares alcanza a los apartados y deja el valor anterior en la bitácora", async () => {
    const s = await nuevo();
    const ahorro = await s.cuenta("Ahorro", "100", { titulares: { [s.b]: "100" } });
    await s.como((db) => crearApartado(db, s.perfilId, ahorro, { nombre: "Viaje", monto: "40" }, HOY));
    await s.como((db) => editarCuenta(db, s.perfilId, ahorro, { nombre: "Ahorro A", titulares: { [s.a]: "60", [s.b]: "40" } }));
    const d = (await s.como((db) => detalleCuenta(db, s.perfilId, ahorro)))!;
    expect([d.cuenta.nombre, d.titularidad, d.titulares.map((t) => t.porcentaje)]).toEqual(["Ahorro A", "Mancomunada", ["60.00", "40.00"]]);
    const [ap] = await sql`SELECT titularidad FROM producto WHERE id = ${d.apartados[0]!.id}`;
    expect(ap!.titularidad).toBe("Mancomunada");
    const bitacora = async () => (await sql`SELECT valor_anterior FROM bitacora_cambio WHERE perfil_id = ${s.perfilId} AND entidad = 'producto_titular'`);
    const antes = await bitacora();
    expect(JSON.stringify(antes)).toContain(s.b);
    await s.como((db) => editarCuenta(db, s.perfilId, ahorro, { nombre: "Ahorro A", titulares: { [s.b]: "40", [s.a]: "60.0" } }));
    expect(await bitacora()).toHaveLength(antes.length); // sin cambio de titulares no se escribe nada
  });

  it("el rendimiento guarda sus cuatro condiciones, o ninguna", async () => {
    const s = await nuevo();
    const id = await s.cuenta("Nu");
    const guardar = (r: Parameters<typeof configurarRendimiento>[3]) => s.como((db) => configurarRendimiento(db, s.perfilId, id, r));
    const datos = { genera: true, tasa: "13.25", modelo: "SaldoTotalCuenta", periodicidad: "Diaria", base: "SaldoActual" };
    await guardar(datos);
    const ver = async () => (await s.como((db) => detalleCuenta(db, s.perfilId, id)))!.cuenta;
    expect(await ver()).toMatchObject({ generaRendimiento: true, tasa: "13.250000", modeloGeneracionRendimiento: "SaldoTotalCuenta", periodicidadPagoRendimiento: "Diaria" });
    expect(await falla(guardar({ ...datos, tasa: "0" }))).toMatch(/tasa/);
    expect(await falla(guardar({ ...datos, tasa: "1000" }))).toMatch(/tasa/);
    expect(await falla(guardar({ ...datos, base: "" }))).toMatch(/Elige/);
    await guardar({ genera: false });
    expect(await ver()).toMatchObject({ generaRendimiento: false, tasa: null, modeloGeneracionRendimiento: "NoAplica", baseCalculoRendimiento: null });
  });

  it("HU-10: se agrega la institución que falta, sin repetirla y sin poder cambiar el catálogo", async () => {
    const s = await nuevo();
    const nombre = `Caja Común ${randomUUID()}`;
    const id = await s.como((db) => agregarInstitucion(db, nombre, "Otro"));
    expect(await s.como((db) => agregarInstitucion(db, ` ${nombre.replace("ú", "u").toUpperCase()} `, "Banco"))).toBe(id);
    expect((await s.como(listarInstituciones)).filter((i) => i.id === id)).toMatchObject([{ nombre, tipo: "Otro" }]);
    expect(await falla(s.como((db) => agregarInstitucion(db, " ", "Otro")))).toMatch(/Falta el nombre/);
    await s.cuenta("En la caja", "0", { tipoCuenta: "Bancaria", institucionId: id });
    await rechaza(
      sql.begin(async (tx) => {
        await tx`SET LOCAL ROLE authenticated`;
        await tx`INSERT INTO institucion_financiera (nombre, tipo) VALUES ('Directo', 'Otro')`;
      }),
      "42501",
    );
  });
});

describe("EP-3 HU-05 a HU-07 · apartados", () => {
  it("CP-02 y CP-04: reservar y liberar no cambian la cuenta, y no se reserva más que el disponible", async () => {
    const s = await nuevo();
    const bbva = await s.cuenta("BBVA A", "10000");
    const crear = (nombre: string, monto: string) => s.como((db) => crearApartado(db, s.perfilId, bbva, { nombre, monto }, HOY));
    const mover = (origenId: string, destinoId: string, monto: string) => s.como((db) => moverDinero(db, s.perfilId, bbva, { origenId, destinoId, monto, fecha: HOY }, HOY));
    const viaje = await crear("Viaje", "3000");
    expect(await s.ver(bbva)).toEqual(["10000.00", "3000.00", "7000.00"]);
    expect(await movimientos(s, viaje)).toMatchObject([{ tipo: "Transferencia", origen: bbva, destino: viaje, categoria: "Ahorro" }]);
    expect(await falla(mover(bbva, viaje, "8000"))).toBe("No alcanza: la cuenta tiene disponible $7,000.00 MXN.");
    expect(await falla(crear("Otro viaje", "7000.0001"))).toMatch(/disponible \$7,000\.00/);
    expect(await falla(mover(viaje, bbva, "3000.01"))).toBe("No alcanza: el apartado Viaje tiene $3,000.00 MXN.");
    expect(await falla(mover(viaje, viaje, "1"))).toMatch(/distintos/);
    expect(await falla(mover(bbva, await s.cuenta("Otra"), "1"))).toMatch(/sus propios apartados/);

    const fondo = await crear("Fondo", "");
    await mover(viaje, fondo, "1000");
    await mover(viaje, bbva, "500");
    expect(await s.ver(bbva)).toEqual(["10000.00", "2500.00", "7500.00"]);

    // Sobregiro del disponible por un gasto: ya no se puede reservar.
    await insertarTx(sql, s, { tipo: "Gasto", origen: bbva, monto: "8000", categoriaId: await s.categoria("Otro") });
    expect(await s.ver(bbva)).toEqual(["2000.00", "2500.00", "-500.00"]);
    expect(await falla(mover(bbva, viaje, "100"))).toMatch(/disponible −\$500\.00/);
    expect(await diferencias(sql, s)).toEqual([]);
  });

  it("dos reservas al mismo tiempo no se pasan del disponible", async () => {
    const s = await nuevo();
    const c = await s.cuenta("C", "100");
    const ap = await s.como((db) => crearApartado(db, s.perfilId, c, { nombre: "Ap", monto: "" }, HOY));
    const mover = () => s.como((db) => moverDinero(db, s.perfilId, c, { origenId: c, destinoId: ap, monto: "80", fecha: HOY }, HOY));
    const r = await Promise.allSettled([mover(), mover()]);
    expect(r.map((x) => x.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(await s.ver(c)).toEqual(["100.00", "80.00", "20.00"]);
  });
});

describe("EP-3 HU-03 · desactivar y reactivar", () => {
  it("bloquea con saldo o apartados activos; al desactivar se van sus tarjetas", async () => {
    const s = await nuevo();
    const c = await s.cuenta("Vieja", "50");
    const ap = await s.como((db) => crearApartado(db, s.perfilId, c, { nombre: "Ap", monto: "50" }, HOY));
    const tarjeta = await s.como((db) => registrarTarjeta(db, s.perfilId, { productoId: c, miembroId: s.a, tipo: "Debito", modalidad: "Fisica", terminacion: "1234" }));
    const desactivar = (id: string) => s.como((db) => desactivarProducto(db, s.perfilId, id));
    const reactivar = (id: string) => s.como((db) => reactivarProducto(db, s.perfilId, id));
    expect(await falla(desactivar(c))).toBe("Primero desactiva sus apartados: Ap.");
    expect(await falla(desactivar(ap))).toMatch(/quedar en 0/);
    await s.como((db) => moverDinero(db, s.perfilId, c, { origenId: ap, destinoId: c, monto: "50", fecha: HOY }, HOY));
    await desactivar(ap);
    expect(await falla(desactivar(c))).toMatch(/quedar en 0/);
    await s.como((db) => cuadrarSaldo(db, s.perfilId, c, { saldoReal: "0", fecha: HOY, nota: "Se canceló" }, HOY));

    const otro = await s.categoria("Otro");
    const planeada = await insertarTx(sql, s, { tipo: "Gasto", origen: c, monto: "10", categoriaId: otro, estado: "Planeada" });
    expect(await s.como((db) => planeadasPendientes(db, s.perfilId, c))).toMatchObject([{ id: planeada, tipo: "Gasto", monto: "10.0000" }]);
    await desactivar(c);
    expect(await s.como((db) => listarTarjetas(db, s.perfilId))).toMatchObject([{ id: tarjeta, estado: "Inactivo" }]);

    // RT-02, regla 4: nada nuevo sobre un producto inactivo; una Planeada se puede anular pero no confirmar.
    await rechaza(insertarTx(sql, s, { tipo: "Ingreso", destino: c, monto: "10", categoriaId: otro }), "SIFT6");
    await rechaza(sql`SELECT sif.confirmar_planeada(${s.perfilId}, ${planeada}, '2027-01-20', 10)`, "SIFT6");
    await sql`UPDATE transaccion SET estado_transaccion = 'Anulada' WHERE id = ${planeada}`;
    expect(await falla(reactivar(ap))).toMatch(/está inactiva/);
    expect(await falla(s.como((db) => crearApartado(db, s.perfilId, c, { nombre: "Nuevo", monto: "" }, HOY)))).toMatch(/inactiva/);
    expect(await falla(s.como((db) => reactivarTarjeta(db, s.perfilId, tarjeta)))).toMatch(/inactiva/);

    // El nombre quedó libre; al volver choca con quien lo tomó.
    const nueva = await s.cuenta("vieja");
    expect(await falla(reactivar(c))).toMatch(/Ya hay uno activo/);
    await desactivar(nueva);
    await reactivar(c);
    await reactivar(ap);
    await rechaza(insertarTx(sql, s, { tipo: "Gasto", origen: c, monto: "1", categoriaId: otro, extra: { tarjeta_id: tarjeta } }), "SIFT7");
    await s.como((db) => reactivarTarjeta(db, s.perfilId, tarjeta));
    await insertarTx(sql, s, { tipo: "Gasto", origen: c, monto: "1", categoriaId: otro, extra: { tarjeta_id: tarjeta } });
  });

  it("una cuenta no vuelve mientras su titular siga inactivo", async () => {
    const s = await nuevo();
    const c = await s.cuenta("De B", "0", { titulares: { [s.b]: "100" } });
    await s.como((db) => desactivarProducto(db, s.perfilId, c));
    await s.como((db) => desactivarMiembro(db, s.perfilId, s.b, { [s.a]: "100" }, HOY));
    expect(await falla(s.como((db) => reactivarProducto(db, s.perfilId, c)))).toMatch(/reactiva como miembro a B/);
  });

  it("un ingreso y una desactivación al mismo tiempo no dejan una cuenta inactiva con saldo", async () => {
    const s = await nuevo();
    const otro = await s.categoria("Otro");
    for (let i = 0; i < 5; i++) {
      const c = await s.cuenta(`Carrera ${i}`);
      await Promise.allSettled([insertarTx(sql, s, { tipo: "Ingreso", destino: c, monto: "10", categoriaId: otro }), s.como((db) => desactivarProducto(db, s.perfilId, c))]);
      const [f] = await sql`SELECT estado, saldo::text FROM vw_producto_saldo WHERE producto_id = ${c}`;
      expect([["Activo", "10.0000"], ["Inactivo", "0.0000"]]).toContainEqual([f!.estado, f!.saldo]);
    }
  });
});

describe("EP-3 HU-11 · todo en un solo lugar", () => {
  it("CP-05 y CP-06: totales en MXN, del hogar y de cada quien", async () => {
    const s = await nuevo();
    const bbva = await s.cuenta("BBVA A", "12000", { titulares: { [s.a]: "60", [s.b]: "40" } });
    await s.como((db) => crearApartado(db, s.perfilId, bbva, { nombre: "Viaje", monto: "3000" }, HOY));
    await s.cuenta("Chase B", "200", { moneda: "USD", titulares: { [s.b]: "100" } });
    const ver = (m?: string) => s.como((db) => resumenProductos(db, s.perfilId, HOY, m));

    // Sin tipo de cambio no se mezclan monedas.
    expect((await ver()).totales.map((t) => [t.moneda, t.liquidez, t.disponible])).toEqual([["MXN", "12000.0000", "9000.0000"], ["USD", "200.0000", "200.0000"]]);
    await s.como((db) => guardarTipoCambio(db, s.perfilId, "2027-01-10", "18.4", HOY));
    await s.como((db) => guardarTipoCambio(db, s.perfilId, "2027-01-10", "18.500000", HOY));
    const hogar = await ver();
    expect(hogar.totales).toEqual([{ moneda: "MXN", liquidez: "15700.0000", reservado: "3000.0000", disponible: "12700.0000", inversiones: "0.0000", deudas: "0", patrimonio: "15700.0000" }].map((t) => ({ ...t, inversiones: hogar.totales[0]!.inversiones, deudas: hogar.totales[0]!.deudas })));
    expect([hogar.tipoCambio?.fecha, hogar.productos.map((p) => p.nombre)]).toEqual(["2027-01-10", ["BBVA A", "Chase B", "Viaje"]]);
    const [deA, deB] = [await ver(s.a), await ver(s.b)];
    expect(deA.productos.map((p) => [p.nombre, p.saldo])).toEqual([["BBVA A", "7200.0000"], ["Viaje", "1800.0000"]]);
    expect([deA.totales[0]!.patrimonio, deB.totales[0]!.patrimonio]).toEqual(["7200.0000", "8500.0000"]);
  });

  it("las partes siempre suman el saldo, aunque no se divida exacto", async () => {
    const s = await nuevo();
    const c = await s.cuenta("Impar", "0.0001", { titulares: { [s.a]: "50", [s.b]: "50" } });
    const filas = await sql`SELECT miembro_id, parte::text FROM vw_producto_parte WHERE producto_id = ${c}`;
    expect(Object.fromEntries(filas.map((f) => [f.miembro_id, f.parte]))).toEqual({ [s.a]: "0.0000", [s.b]: "0.0001" });
  });

  it("otra persona no ve mis productos ni mis partes", async () => {
    const [s, ajeno] = [await nuevo(), await nuevo()];
    const c = await s.cuenta("Mía", "10");
    expect((await ajeno.como((db) => resumenProductos(db, s.perfilId, HOY, s.a))).productos).toEqual([]);
    expect(await ajeno.como((db) => detalleCuenta(db, s.perfilId, c))).toBeNull();
    expect(await s.como((db) => detalleCuenta(db, s.perfilId, "no-es-un-id"))).toBeNull();
  });
});

describe("EP-3 HU-12 a HU-14 · tarjetas", () => {
  it("débito carga a una cuenta; la usa otra persona; solo cambian quien la usa, los 4 dígitos y el alias", async () => {
    const s = await nuevo();
    const c = await s.cuenta("BBVA A");
    const datos = { productoId: c, miembroId: s.b, tipo: "Debito", modalidad: "Fisica", terminacion: "0042", alias: "La azul" };
    const crear = (cambios: Partial<typeof datos> = {}) => s.como((db) => registrarTarjeta(db, s.perfilId, { ...datos, ...cambios }));
    const id = await crear();
    expect(await falla(crear())).toMatch(/ya está registrada/);
    expect(await falla(crear({ terminacion: "4111111111111111" }))).toMatch(/últimos 4 dígitos/);
    expect(await falla(crear({ tipo: "Credito", terminacion: "0043" }))).toMatch(/deuda de tarjeta de crédito/);
    await crear({ modalidad: "Digital" });
    expect((await s.como((db) => listarTarjetas(db, s.perfilId, { miembroId: s.b })))[0]).toMatchObject({ terminacion: "0042", usa: "B", producto: "BBVA A", titulares: ["A"] });
    expect(await s.como((db) => listarTarjetas(db, s.perfilId, { miembroId: s.a }))).toEqual([]);
    await s.como((db) => editarTarjeta(db, s.perfilId, id, { miembroId: s.a, terminacion: "0099", alias: "" }));
    expect((await s.como((db) => listarTarjetas(db, s.perfilId, { miembroId: s.a })))[0]).toMatchObject({ id, terminacion: "0099", alias: null });
  });

  it("crédito y adicional cargan a una deuda de tarjeta de crédito, aunque esté en ceros", async () => {
    const s = await nuevo();
    const banco = await s.como((db) => crearContraparte(db, s.perfilId, { nombre: "Banco", tipo: "InstitucionFinanciera" }));
    const d = randomUUID();
    await sql.begin(async (tx) => {
      await tx`INSERT INTO producto (id, perfil_id, tipo_producto, moneda, titularidad, estado) VALUES (${d}, ${s.perfilId}, 'Deuda', 'MXN', 'Individual', 'Liquidada')`;
      await tx`INSERT INTO deuda (id, perfil_id, contraparte_id, nombre, tipo, monto_original) VALUES (${d}, ${s.perfilId}, ${banco}, 'TDC', 'TarjetaCredito', 0)`;
      await tx`INSERT INTO producto_titular (producto_id, miembro_id, perfil_id, porcentaje) VALUES (${d}, ${s.a}, ${s.perfilId}, 100)`;
    });
    expect(await s.como((db) => productosParaTarjeta(db, s.perfilId))).toEqual([{ id: d, nombre: "TDC", credito: true }]);
    const crear = (tipo: string) => s.como((db) => registrarTarjeta(db, s.perfilId, { productoId: d, miembroId: s.b, tipo, modalidad: "Digital", terminacion: "1111" }));
    expect(await falla(crear("Debito"))).toMatch(/débito carga a una cuenta/);
    await crear("Adicional");
  });
});

describe("EP-3 HU-15 · cuadrar con el banco", () => {
  it("CP-64: ajusta la diferencia, no repite y pide nota", async () => {
    const s = await nuevo();
    const c = await s.cuenta("BBVA A", "9380");
    const cuadrar = (saldoReal: string, fecha = "2027-01-20", nota = "Según el banco") => s.como((db) => cuadrarSaldo(db, s.perfilId, c, { saldoReal, fecha, nota }, HOY));
    expect(await cuadrar("9250")).toEqual({ diferencia: "-130.0000", moneda: "MXN" });
    expect((await movimientos(s, c))[1]).toMatchObject({ tipo: "Ajuste", origen: c, destino: null, monto: "130.0000", categoria: null, notas: "Según el banco" });
    expect(await cuadrar("9250")).toBeNull();
    expect(await falla(cuadrar("9000", "2027-01-20", " "))).toMatch(/Falta la nota/);
    expect(await falla(cuadrar("9000", "2026-12-31"))).toMatch(/empiezan el 1 de enero de 2027/);
  });

  it("compara con el saldo de esa fecha, no con el de hoy", async () => {
    const s = await nuevo();
    const c = await s.cuenta("BBVA A", "1000");
    await insertarTx(sql, s, { tipo: "Gasto", origen: c, monto: "200", categoriaId: await s.categoria("Otro"), fecha: "2027-01-25" });
    expect(await s.como((db) => cuadrarSaldo(db, s.perfilId, c, { saldoReal: "1050", fecha: "2027-01-20", nota: "x" }, HOY))).toMatchObject({ diferencia: "50.0000" });
    expect(await s.ver(c)).toEqual(["850.00", "0.00", "850.00"]);
  });

  it("cuadrar un apartado también mueve su cuenta (RT-02)", async () => {
    const s = await nuevo();
    const c = await s.cuenta("Nu", "1000");
    const ap = await s.como((db) => crearApartado(db, s.perfilId, c, { nombre: "Fondo", monto: "400" }, HOY));
    await s.como((db) => cuadrarSaldo(db, s.perfilId, ap, { saldoReal: "410.37", fecha: HOY, nota: "Rendimiento" }, HOY));
    expect(await s.ver(c)).toEqual(["1010.37", "410.37", "600.00"]);
    expect(await falla(s.como((db) => cuadrarSaldo(db, s.perfilId, ap, { saldoReal: "-1", fecha: HOY, nota: "x" }, HOY)))).toMatch(/negativo/);
  });
});
