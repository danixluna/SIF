/**
 * EP-1 (usuario, perfil, miembros y categorías) y EP-12 HU-01 (regla de reparto), con la sesión de la persona (RLS).
 * Escenarios CP-10, CP-66, CP-67 y CP-78 en lo que toca a la regla; las partes de cada gasto llegan con EP-12 HU-02.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { crearCliente } from "@/db/cliente";
import { comoUsuario } from "@/db/sesion";
import type { Db } from "@/db/tipos";
import { arbolCategorias, crearCategoria, desactivarCategoria, reactivarCategoria, renombrarCategoria } from "@/modules/perfil-miembros/categorias";
import { mensajeDeError } from "@/modules/perfil-miembros/errores";
import { agregarMiembro, desactivarMiembro, editarMiembro, listarMiembros, MIEMBRO_NUEVO, reactivarMiembro, titularidadesActivas } from "@/modules/perfil-miembros/miembros";
import { crearPerfil, obtenerPerfil, type NuevoPerfil } from "@/modules/perfil-miembros/perfil";
import { guardarRegla, historialReglas, vigenteEn } from "@/modules/reparto/reglas";
import { editarNombreParaMostrar, obtenerUsuario } from "@/modules/usuario/usuario";
import { conectar, crearCuenta, crearInversion, insertarTx, rechaza, type Perfil, type Sql } from "../db/ayudantes";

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

interface Sesion {
  usuarioId: string;
  perfilId: string;
  como: <T>(fn: (db: Db) => Promise<T>) => Promise<T>;
  /** Id de un miembro por nombre. */
  id: (nombre: string) => Promise<string>;
  /** Regla vigente en una fecha, como { A: "50.00", B: "50.00" }. */
  regla: (fecha: string) => Promise<Record<string, string> | null>;
}

async function crearUsuario(): Promise<string> {
  const id = randomUUID();
  await sql`INSERT INTO auth.users (id, email) VALUES (${id}, ${`${id}@prueba.local`})`;
  return id;
}

async function nuevo(otros: NuevoPerfil["otros"] = [{ nombre: "B", rol: "Pareja" }], hoy = "2027-01-01"): Promise<Sesion> {
  const usuarioId = await crearUsuario();
  const como: Sesion["como"] = (fn) => comoUsuario(cliente.db, usuarioId, fn);
  const perfilId = await como((db) => crearPerfil(db, usuarioId, { nombreUsuario: `u-${usuarioId}`, nombrePropio: "A", nombrePerfil: "Hogar", otros }, hoy));
  return {
    usuarioId,
    perfilId,
    como,
    id: async (nombre) => (await como((db) => listarMiembros(db, perfilId))).find((m) => m.nombre === nombre)!.id,
    regla: async (fecha) => {
      const r = vigenteEn(await como((db) => historialReglas(db, perfilId)), fecha);
      return r && Object.fromEntries(r.partes.map((p) => [p.nombre, p.porcentaje]));
    },
  };
}

const falla = async (promesa: Promise<unknown>) => {
  const error = await promesa.then(() => null, (e: unknown) => e);
  expect(error, "se esperaba un rechazo").not.toBeNull();
  return mensajeDeError(error);
};

describe("EP-1 HU-01 a HU-04 · usuario y perfil", () => {
  it("crea el perfil con dos miembros, categorías y la regla 50/50 desde hoy; la liquidación queda apagada", async () => {
    const s = await nuevo();
    const perfil = await s.como((db) => obtenerPerfil(db, s.usuarioId));
    expect(perfil).toMatchObject({ nombre: "Hogar", liquidacionActiva: false });
    const miembros = await s.como((db) => listarMiembros(db, s.perfilId));
    expect(miembros.map((m) => [m.nombre, m.rol])).toEqual([["A", "Principal"], ["B", "Pareja"]]);
    expect(await s.regla("2027-01-01")).toEqual({ A: "50.00", B: "50.00" });
    expect(await s.regla("2026-12-31")).toBeNull();
    expect(await s.como((db) => arbolCategorias(db, s.perfilId))).toHaveLength(19);
  });

  it("CP-78: con tres miembros, el Principal recibe el residuo", async () => {
    const s = await nuevo([{ nombre: "B", rol: "Pareja" }, { nombre: "C", rol: "Otro" }]);
    expect(await s.regla("2027-01-01")).toEqual({ A: "33.34", B: "33.33", C: "33.33" });
  });

  it("con un solo miembro no hay regla", async () => {
    const s = await nuevo([]);
    expect(await s.como((db) => historialReglas(db, s.perfilId))).toEqual([]);
  });

  it("si algo falla no queda nada a medias, y no hay dos perfiles por usuario", async () => {
    const usuarioId = await crearUsuario();
    const datos = { nombreUsuario: `v-${usuarioId}`, nombrePropio: "A", nombrePerfil: "Hogar", otros: [{ nombre: " a ", rol: "Pareja" as const }] };
    const crear = (d: NuevoPerfil) => comoUsuario(cliente.db, usuarioId, (db) => crearPerfil(db, usuarioId, d, "2027-01-01"));
    expect(await falla(crear(datos))).toMatch(/Ya hay un miembro activo/);
    expect(await comoUsuario(cliente.db, usuarioId, (db) => obtenerPerfil(db, usuarioId))).toBeNull();
    await crear({ ...datos, otros: [] });
    expect(await falla(crear({ ...datos, otros: [] }))).toMatch(/Ya tienes un perfil/);
  });

  it("P-14: el nombre de usuario es único sin distinguir mayúsculas ni espacios, y después no cambia", async () => {
    const s = await nuevo();
    const otro = await crearUsuario();
    const datos = { nombreUsuario: `  U-${s.usuarioId.toUpperCase()} `, nombrePropio: "X", nombrePerfil: "Otro", otros: [] };
    expect(await falla(comoUsuario(cliente.db, otro, (db) => crearPerfil(db, otro, datos, "2027-01-01")))).toMatch(/ya está ocupado/);
    await rechaza(sql`UPDATE usuario SET nombre_usuario = 'cambio' WHERE id = ${s.usuarioId}`, "SIFU1");
    await s.como((db) => editarNombreParaMostrar(db, s.usuarioId, " Luna "));
    expect((await s.como((db) => obtenerUsuario(db, s.usuarioId)))!.nombreParaMostrar).toBe("Luna");
  });

  it("dos correos con el mismo nombre no impiden el alta en Auth", async () => {
    const [a, b] = [randomUUID(), randomUUID()];
    await sql`INSERT INTO auth.users (id, email) VALUES (${a}, 'Repetido@uno.mx'), (${b}, 'repetido@dos.mx')`;
    const filas = await sql`SELECT nombre_usuario FROM usuario WHERE id IN (${a}, ${b}) ORDER BY 1`;
    expect(filas.map((f) => f.nombre_usuario.toLowerCase())).toEqual(["repetido", "repetido2"]);
  });
});

describe("EP-1 HU-05 a HU-07 · miembros", () => {
  it("CP-66 y CP-67: agregar y desactivar cambian la regla desde hoy y conservan las anteriores", async () => {
    const s = await nuevo();
    const [a, b] = [await s.id("A"), await s.id("B")];
    const c = await s.como((db) =>
      agregarMiembro(db, s.perfilId, { nombre: "C", rol: "Otro" }, { [a]: "33.34", [b]: "33.33", [MIEMBRO_NUEVO]: "33.33" }, "2027-03-10"),
    );
    expect(await s.regla("2027-03-09")).toEqual({ A: "50.00", B: "50.00" });
    expect(await s.regla("2027-03-10")).toEqual({ A: "33.34", B: "33.33", C: "33.33" });

    await s.como((db) => desactivarMiembro(db, s.perfilId, c, { [a]: "50", [b]: "50" }, "2027-04-01"));
    expect(await s.regla("2027-03-31")).toEqual({ A: "33.34", B: "33.33", C: "33.33" });
    expect(await s.regla("2027-04-01")).toEqual({ A: "50.00", B: "50.00" });

    await s.como((db) => reactivarMiembro(db, s.perfilId, c, { [a]: "50", [b]: "25", [c]: "25" }, "2027-05-01"));
    expect(await s.regla("2027-05-01")).toEqual({ A: "50.00", B: "25.00", C: "25.00" });
  });

  it("si la regla nueva no suma 100, el miembro tampoco se agrega", async () => {
    const s = await nuevo();
    const [a, b] = [await s.id("A"), await s.id("B")];
    const agregar = (p: string) => s.como((db) => agregarMiembro(db, s.perfilId, { nombre: "C", rol: "Otro" }, { [a]: "50", [b]: "40", [MIEMBRO_NUEVO]: p }, "2027-03-10"));
    expect(await falla(agregar("9.99"))).toBe("Los porcentajes suman 99.99 % y deben sumar 100 %.");
    expect(await falla(agregar("10.001"))).toMatch(/hasta 2 decimales/);
    expect(await s.como((db) => listarMiembros(db, s.perfilId))).toHaveLength(2);
  });

  it("un cambio de miembros quita las reglas programadas, que se hicieron sin la persona", async () => {
    const s = await nuevo();
    const [a, b] = [await s.id("A"), await s.id("B")];
    await s.como((db) => guardarRegla(db, s.perfilId, "2027-06-01", { [a]: "60", [b]: "40" }));
    await s.como((db) => agregarMiembro(db, s.perfilId, { nombre: "C", rol: "Otro" }, { [a]: "40", [b]: "40", [MIEMBRO_NUEVO]: "20" }, "2027-03-10"));
    expect(await s.regla("2027-06-01")).toEqual({ A: "40.00", B: "40.00", C: "20.00" });
  });

  it("no se desactiva al Principal ni a quien es titular de algo activo, y dice de qué", async () => {
    const s = await nuevo();
    const [a, b] = [await s.id("A"), await s.id("B")];
    expect(await falla(s.como((db) => desactivarMiembro(db, s.perfilId, a, { [b]: "100" }, "2027-02-01")))).toMatch(/Principal/);

    const cuenta = await crearCuenta(sql, { perfilId: s.perfilId, a: b } as Perfil, { nombre: "Ahorro de B" });
    await sql`INSERT INTO tarjeta (perfil_id, producto_id, titular_miembro_id, tipo_tarjeta, modalidad, terminacion)
              VALUES (${s.perfilId}, ${cuenta}, ${b}, 'Debito', 'Fisica', '1234')`;
    const desactivar = () => s.como((db) => desactivarMiembro(db, s.perfilId, b, { [a]: "100" }, "2027-02-01"));
    expect(await falla(desactivar())).toContain('Cuenta "Ahorro de B", Tarjeta "•••• 1234"');
    expect(await s.como((db) => titularidadesActivas(db, s.perfilId, b))).toHaveLength(2);

    await sql`UPDATE producto SET estado = 'Inactivo' WHERE id = ${cuenta}`;
    await sql`UPDATE tarjeta SET estado = 'Inactivo' WHERE producto_id = ${cuenta}`;
    await desactivar();
    expect(await s.regla("2027-02-01")).toEqual({ A: "100.00" });
  });

  it("el rol Principal solo cambia al pasarlo a otra persona", async () => {
    const s = await nuevo();
    const [a, b] = [await s.id("A"), await s.id("B")];
    expect(await falla(s.como((db) => editarMiembro(db, s.perfilId, a, { nombre: "A", rol: "Otro" })))).toMatch(/Siempre hay un miembro Principal/);
    await s.como((db) => editarMiembro(db, s.perfilId, b, { nombre: "B", rol: "Principal", rfc: " xaxx010101000 ", ocupacion: " " }));
    const miembros = await s.como((db) => listarMiembros(db, s.perfilId));
    expect(miembros.map((m) => [m.nombre, m.rol, m.rfc, m.ocupacion])).toEqual([["B", "Principal", "XAXX010101000", null], ["A", "Pareja", null, null]]);
    await rechaza(sql`UPDATE miembro SET rol = 'Otro' WHERE id = ${b}`, "SIFM1");
    await rechaza(sql`UPDATE miembro SET estado = 'Inactivo' WHERE id = ${b}`, "SIFM1");
  });
});

describe("EP-12 HU-01 · regla de reparto", () => {
  it("CP-10: una regla nueva rige desde su fecha y no cambia lo anterior; la misma fecha se reemplaza", async () => {
    const s = await nuevo();
    const [a, b] = [await s.id("A"), await s.id("B")];
    const guardar = (fecha: string, pa: string, pb: string) => s.como((db) => guardarRegla(db, s.perfilId, fecha, { [a]: pa, [b]: pb }));
    await guardar("2027-02-01", "60", "40");
    expect(await s.regla("2027-01-31")).toEqual({ A: "50.00", B: "50.00" });
    expect(await s.regla("2027-02-01")).toEqual({ A: "60.00", B: "40.00" });
    await guardar("2027-02-01", "70", "30");
    expect(await s.regla("2027-02-01")).toEqual({ A: "70.00", B: "30.00" });
    expect(await s.como((db) => historialReglas(db, s.perfilId))).toHaveLength(2);
    expect(await falla(guardar("2027-02-30", "70", "30"))).toMatch(/fecha/);
  });

  it("no acepta a un miembro de otro perfil, y otra persona no ve ni cambia mi regla", async () => {
    const [s, ajeno] = [await nuevo(), await nuevo()];
    const [a, b] = [await s.id("A"), await s.id("B")];
    const deOtro = await ajeno.id("B");
    expect(await falla(s.como((db) => guardarRegla(db, s.perfilId, "2027-02-01", { [a]: "50", [deOtro]: "50" })))).toMatch(/miembros activos del perfil/);
    expect(await ajeno.como((db) => historialReglas(db, s.perfilId))).toEqual([]);
    await falla(ajeno.como((db) => guardarRegla(db, s.perfilId, "2027-02-01", { [a]: "0", [b]: "100" })));
    expect(await s.regla("2027-02-01")).toEqual({ A: "50.00", B: "50.00" });
  });
});

describe("EP-1 HU-08 a HU-10 · categorías", () => {
  it("crea subcategorías con las reglas de niveles, 'aplica a' y nombre", async () => {
    const s = await nuevo();
    const arbol = () => s.como((db) => arbolCategorias(db, s.perfilId));
    const transporte = (await arbol()).find((c) => c.nombre === "Transporte")!;
    const crear = (nombre: string, padreId?: string, tipos = { ingreso: false, gasto: true, transferencia: false }) =>
      s.como((db) => crearCategoria(db, s.perfilId, { nombre, padreId, ...tipos }));
    await crear("Gasolina", transporte.id);
    const gasolina = (await arbol()).find((c) => c.nombre === "Transporte")!.hijas[0]!;
    expect(await falla(crear(" gasolína ", transporte.id))).toMatch(/Ya hay una categoría/);
    expect(await falla(crear("Magna", gasolina.id))).toMatch(/dos niveles/);
    expect(await falla(crear("Reembolso", transporte.id, { ingreso: true, gasto: false, transferencia: false }))).toMatch(/categoría padre/);
    expect(await falla(crear("Nada", undefined, { ingreso: false, gasto: false, transferencia: false }))).toMatch(/al menos un tipo/);

    await s.como((db) => desactivarCategoria(db, s.perfilId, transporte.id));
    const inactiva = (await arbol()).find((c) => c.nombre === "Transporte")!;
    expect([inactiva.estado, inactiva.hijas[0]!.estado]).toEqual(["Inactivo", "Inactivo"]);
    expect((await arbol()).filter((c) => c.estado === "Activo")).toHaveLength(18);
    expect(await falla(s.como((db) => reactivarCategoria(db, s.perfilId, gasolina.id)))).toBe("Primero reactiva la categoría Transporte.");
    await s.como((db) => reactivarCategoria(db, s.perfilId, transporte.id));
    await s.como((db) => reactivarCategoria(db, s.perfilId, gasolina.id));
  });

  it("renombrar Comisiones no rompe la regla de gastos desde una inversión (P0-04)", async () => {
    const s = await nuevo();
    const p = { perfilId: s.perfilId, a: await s.id("A") } as Perfil;
    const categorias = await s.como((db) => arbolCategorias(db, s.perfilId));
    const [comisiones, salud] = ["Comisiones", "Salud"].map((n) => categorias.find((c) => c.nombre === n)!);
    await s.como((db) => renombrarCategoria(db, s.perfilId, comisiones!.id, "Cargos del banco"));
    await s.como((db) => renombrarCategoria(db, s.perfilId, salud!.id, "Comisiones"));
    const inversion = await crearInversion(sql, p);
    await insertarTx(sql, p, { tipo: "Gasto", origen: inversion, monto: "10", categoriaId: comisiones!.id });
    await rechaza(insertarTx(sql, p, { tipo: "Gasto", origen: inversion, monto: "10", categoriaId: salud!.id }), "SIFT4");
    await rechaza(sql`UPDATE categoria SET clave_base = 'comisiones' WHERE id = ${salud!.id}`, "SIFK3");
  });
});
