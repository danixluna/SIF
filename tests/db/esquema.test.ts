/**
 * Pruebas de humo del esquema: catálogos, periodicidades (CP-83), checks de Transaccion,
 * titulares, bitácora (P2-01) y seguridad por fila con la sesión de Supabase (RLS).
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { conectar, crearCuenta, crearInversion, crearPerfil, insertarTx, rechaza, type Perfil, type Sql } from "./ayudantes";

let sql: Sql;
let p: Perfil;
let cuenta: string;

beforeAll(async () => {
  sql = conectar();
  p = await crearPerfil(sql);
  cuenta = await crearCuenta(sql, p);
});
afterAll(() => sql.end());

describe("Usuario desde Supabase Auth (RT-01)", () => {
  it("al crear la cuenta de Auth se crea su usuario con el mismo Id", async () => {
    const id = randomUUID();
    await sql`INSERT INTO auth.users (id, email, raw_user_meta_data)
              VALUES (${id}, 'luna@ejemplo.mx', ${sql.json({ nombre_para_mostrar: "Luna" })})`;
    const [u] = await sql<{ nombre_usuario: string; nombre_para_mostrar: string }[]>`
      SELECT nombre_usuario, nombre_para_mostrar FROM usuario WHERE id = ${id}`;
    expect(u).toEqual({ nombre_usuario: "luna", nombre_para_mostrar: "Luna" });
  });
});

describe("Categorías (D5, P0-01, P1-14)", () => {
  it("al crear el perfil se copian las 20 categorías base con su aplicabilidad", async () => {
    const filas = await sql<{ nombre: string; i: boolean; g: boolean; t: boolean }[]>`
      SELECT nombre, aplica_ingreso AS i, aplica_gasto AS g, aplica_transferencia AS t
        FROM categoria WHERE perfil_id = ${p.perfilId} AND es_base`;
    expect(filas).toHaveLength(20);
    const de = (n: string) => filas.find((f) => f.nombre === n)!;
    expect(de("Ahorro")).toMatchObject({ i: false, g: true, t: true });
    expect(de("Liquidación entre miembros")).toMatchObject({ i: false, g: false, t: true });
    expect(de("Nómina")).toMatchObject({ i: true, g: false, t: false });
    expect(de("Otro")).toMatchObject({ i: true, g: true, t: true });
  });

  it("el nombre es único por perfil y padre, sin importar acentos, mayúsculas ni espacios", async () => {
    await rechaza(
      sql`INSERT INTO categoria (perfil_id, nombre, aplica_gasto) VALUES (${p.perfilId}, '  alimentacion ', true)`,
      "23505",
    );
  });

  it("máximo dos niveles, y la subcategoría solo aplica a lo que aplica su padre", async () => {
    const transporte = await p.categoria("Transporte");
    const [sub] = await sql<{ id: string }[]>`
      INSERT INTO categoria (perfil_id, nombre, categoria_padre_id, aplica_gasto)
      VALUES (${p.perfilId}, 'Uber', ${transporte}, true) RETURNING id`;
    await rechaza(
      sql`INSERT INTO categoria (perfil_id, nombre, categoria_padre_id, aplica_gasto)
          VALUES (${p.perfilId}, 'Uber Eats', ${sub!.id}, true)`,
      "SIFK1",
    );
    await rechaza(
      sql`INSERT INTO categoria (perfil_id, nombre, categoria_padre_id, aplica_ingreso)
          VALUES (${p.perfilId}, 'Reembolso Uber', ${transporte}, true)`,
      "SIFK2",
    );
  });
});

describe("CP-83 · periodicidades (X-2, S-3)", () => {
  const fecha = async (original: string, per: string, n: number) => {
    const [f] = await sql<{ d: string }[]>`SELECT sif.fecha_ocurrencia(${original}::date, ${per}::periodicidad, ${n})::text AS d`;
    return f!.d;
  };

  it("periodos por año de las ocho periodicidades", async () => {
    const filas = await sql<{ p: string; n: number }[]>`
      SELECT p::text, sif.periodos_por_anio(p) AS n FROM unnest(enum_range(NULL::periodicidad)) p`;
    expect(Object.fromEntries(filas.map((f) => [f.p, f.n]))).toEqual({
      Semanal: 52, Catorcenal: 26, Quincenal: 24, Mensual: 12, Bimestral: 6, Trimestral: 4, Semestral: 2, Anual: 1,
    });
  });

  it.each([
    ["2027-01-31", "Mensual", 1, "2027-02-28"],
    ["2027-01-31", "Mensual", 2, "2027-03-31"], // desde la original, no desde la anterior
    ["2028-01-31", "Mensual", 1, "2028-02-29"],
    ["2027-01-31", "Bimestral", 2, "2027-05-31"],
    ["2027-08-31", "Semestral", 1, "2028-02-29"],
    ["2027-01-10", "Semanal", 3, "2027-01-31"],
    ["2027-01-10", "Catorcenal", 2, "2027-02-07"],
    ["2028-02-29", "Anual", 1, "2029-02-28"],
    ["2027-01-10", "Quincenal", 0, "2027-01-15"],
    ["2027-01-10", "Quincenal", 1, "2027-01-31"],
    ["2027-01-10", "Quincenal", 3, "2027-02-28"],
    ["2027-01-20", "Quincenal", 0, "2027-01-31"],
    ["2027-01-20", "Quincenal", 1, "2027-02-15"],
  ])("%s + %s × %i = %s", async (original, per, n, esperado) => {
    expect(await fecha(original, per, n)).toBe(esperado);
  });
});

describe("Transacción · checks y triggers de validación", () => {
  it("un Ajuste lleva un solo producto, sin categoría ni ámbito, y nace Confirmado", async () => {
    await rechaza(insertarTx(sql, p, { tipo: "Ajuste", origen: cuenta, destino: cuenta, monto: "10" }), "23514");
    await rechaza(insertarTx(sql, p, { tipo: "Ajuste", destino: cuenta, monto: "10", categoriaId: await p.categoria("Otro") }), "23514");
    await rechaza(insertarTx(sql, p, { tipo: "Ajuste", destino: cuenta, monto: "10", estado: "Planeada" }), "23514");
  });

  it("la categoría debe aplicar al tipo (P0-01)", async () => {
    await rechaza(
      insertarTx(sql, p, { tipo: "Ingreso", destino: cuenta, monto: "10", categoriaId: await p.categoria("Alimentación") }),
      "SIFT3",
    );
  });

  it("la moneda es la del producto origen, o la del destino (P1-15)", async () => {
    const usd = await crearCuenta(sql, p, { moneda: "USD" });
    const id = await insertarTx(sql, p, { tipo: "Ingreso", destino: usd, monto: "10", categoriaId: await p.categoria("Otro") });
    const [t] = await sql<{ moneda: string }[]>`SELECT moneda FROM transaccion WHERE id = ${id}`;
    expect(t!.moneda).toBe("USD");
  });

  it("transferencia entre monedas: monto destino obligatorio y congruente con el tipo de cambio (P1-02)", async () => {
    const usd = await crearCuenta(sql, p, { moneda: "USD" });
    const otro = await p.categoria("Otro");
    await rechaza(insertarTx(sql, p, { tipo: "Transferencia", origen: usd, destino: cuenta, monto: "100", categoriaId: otro }), "SIFT1");
    await rechaza(
      insertarTx(sql, p, {
        tipo: "Transferencia", origen: usd, destino: cuenta, monto: "100", montoDestino: "1650", tipoCambio: "17", categoriaId: otro,
      }),
      "SIFT2",
    );
    await insertarTx(sql, p, {
      tipo: "Transferencia", origen: cuenta, destino: usd, monto: "1700", montoDestino: "100", tipoCambio: "17", categoriaId: otro,
    });
  });

  it("un gasto desde una inversión solo es de Comisiones (P0-04)", async () => {
    const inv = await crearInversion(sql, p);
    await rechaza(insertarTx(sql, p, { tipo: "Gasto", origen: inv, monto: "10", categoriaId: await p.categoria("Otro") }), "SIFT4");
    await insertarTx(sql, p, { tipo: "Gasto", origen: inv, monto: "10", categoriaId: await p.categoria("Comisiones") });
  });

  it("los montos se guardan con 4 decimales, sin flotantes", async () => {
    const id = await insertarTx(sql, p, { tipo: "Gasto", origen: cuenta, monto: "0.1", categoriaId: await p.categoria("Otro") });
    const [t] = await sql<{ m: string }[]>`SELECT (monto_real + 0.2)::text AS m FROM transaccion WHERE id = ${id}`;
    expect(t!.m).toBe("0.3000");
  });
});

describe("Titulares (D1)", () => {
  it("un producto Mancomunado necesita dos o más titulares que sumen 100", async () => {
    const id = randomUUID();
    const crear = (porcentajes: [string, number][]) =>
      sql.begin(async (tx) => {
        await tx`INSERT INTO producto (id, perfil_id, tipo_producto, moneda, titularidad)
                 VALUES (${id}, ${p.perfilId}, 'Cuenta', 'MXN', 'Mancomunada')`;
        await tx`INSERT INTO cuenta (id, perfil_id, nombre, tipo_cuenta) VALUES (${id}, ${p.perfilId}, 'Conjunta', 'Efectivo')`;
        for (const [miembro, pct] of porcentajes) {
          await tx`INSERT INTO producto_titular (producto_id, miembro_id, perfil_id, porcentaje)
                   VALUES (${id}, ${miembro}, ${p.perfilId}, ${pct})`;
        }
      });
    await rechaza(crear([[p.a, 100]]), "SIFP2");
    await rechaza(crear([[p.a, 50], [p.b, 40]]), "SIFP3");
    await crear([[p.a, 50], [p.b, 50]]);
  });
});

describe("Repartos (D7, S-2, P-02)", () => {
  it("una regla de reparto se guarda si sus porcentajes suman 100, y si no se rechaza", async () => {
    const crear = (desde: string, porcentajes: [string, string][]) =>
      sql.begin(async (tx) => {
        const id = randomUUID();
        await tx`INSERT INTO regla_reparto (id, perfil_id, vigente_desde) VALUES (${id}, ${p.perfilId}, ${desde})`;
        for (const [miembro, pct] of porcentajes) {
          await tx`INSERT INTO regla_reparto_miembro (regla_reparto_id, miembro_id, perfil_id, porcentaje)
                   VALUES (${id}, ${miembro}, ${p.perfilId}, ${pct})`;
        }
        return id;
      });
    await rechaza(crear("2027-01-01", []), "SIFS4");
    await rechaza(crear("2027-01-01", [[p.a, "60"], [p.b, "30"]]), "SIFS4");
    const regla = await crear("2027-01-01", [[p.a, "60"], [p.b, "40"]]);
    await rechaza(sql`UPDATE regla_reparto_miembro SET porcentaje = 50 WHERE regla_reparto_id = ${regla} AND miembro_id = ${p.a}`, "SIFS4");
    await rechaza(sql`DELETE FROM regla_reparto_miembro WHERE regla_reparto_id = ${regla} AND miembro_id = ${p.b}`, "SIFS4");
  });

  it("el reparto de una Planeada se guarda y cambia; el de una Confirmada ya no", async () => {
    const repartir = (tx: Sql, id: string) =>
      tx`INSERT INTO transaccion_reparto (transaccion_id, miembro_id, perfil_id, porcentaje)
         VALUES (${id}, ${p.a}, ${p.perfilId}, 60), (${id}, ${p.b}, ${p.perfilId}, 40)`;
    const gasto = { tipo: "Gasto", origen: cuenta, monto: "100", ambito: "Compartido", categoriaId: await p.categoria("Otro") } as const;

    const planeada = await insertarTx(sql, p, { ...gasto, estado: "Planeada" });
    await repartir(sql, planeada);
    await sql`UPDATE transaccion_reparto SET porcentaje = 50 WHERE transaccion_id = ${planeada}`;
    await sql`SELECT sif.confirmar_planeada(${p.perfilId}, ${planeada}, '2027-01-14'::date, 100)`;
    await rechaza(sql`UPDATE transaccion_reparto SET porcentaje = 50.5 WHERE transaccion_id = ${planeada}`, "SIFI5");
    await rechaza(sql`DELETE FROM transaccion_reparto WHERE transaccion_id = ${planeada}`, "SIFI5");

    const confirmada = await insertarTx(sql, p, gasto);
    await rechaza(repartir(sql, confirmada), "SIFI5");
  });
});

describe("Bitácora (P-11, P2-01)", () => {
  it("cada escritura queda registrada y la bitácora no se modifica", async () => {
    const [c] = await sql<{ id: string }[]>`
      INSERT INTO contraparte (perfil_id, nombre, tipo) VALUES (${p.perfilId}, 'Telmex', 'Empresa') RETURNING id`;
    await sql`UPDATE contraparte SET estado = 'Inactivo' WHERE id = ${c!.id}`;
    const filas = await sql<{ accion: string; usuario_id: string }[]>`
      SELECT accion::text, usuario_id FROM bitacora_cambio
       WHERE entidad = 'contraparte' AND registro_id = ${c!.id} ORDER BY id`;
    expect(filas.map((f) => f.accion)).toEqual(["Alta", "Desactivacion"]);
    expect(filas[0]!.usuario_id).toBe(p.usuarioId);
    await rechaza(sql`UPDATE bitacora_cambio SET accion = 'Cambio' WHERE entidad = 'contraparte'`, "SIFB1");
    await rechaza(sql`DELETE FROM bitacora_cambio WHERE entidad = 'contraparte'`, "SIFB1");
  });
});

describe("Seguridad por fila con la sesión de Supabase (RLS)", () => {
  // Corre como el rol authenticated, con el sub del JWT del usuario, igual que una petición real.
  const comoUsuario = <T>(usuarioId: string, fn: (tx: Sql) => Promise<T>) =>
    sql.begin(async (tx) => {
      await tx`SELECT set_config('request.jwt.claims', ${JSON.stringify({ sub: usuarioId, role: "authenticated" })}, true)`;
      await tx`SET LOCAL ROLE authenticated`;
      return fn(tx as unknown as Sql);
    });

  it("cada usuario ve solo su perfil y no escribe en el de otro", async () => {
    const otro = await crearPerfil(sql);
    await comoUsuario(otro.usuarioId, async (tx) => {
      const perfiles = await tx<{ id: string }[]>`SELECT id FROM perfil_financiero`;
      expect(perfiles.map((f) => f.id)).toEqual([otro.perfilId]);
      const categoriasAjenas = await tx`SELECT 1 FROM categoria WHERE perfil_id = ${p.perfilId}`;
      expect(categoriasAjenas).toHaveLength(0);
      const instituciones = await tx`SELECT 1 FROM institucion_financiera`;
      expect(Array.isArray(instituciones)).toBe(true);
    });
    await rechaza(
      comoUsuario(otro.usuarioId, (tx) =>
        tx`INSERT INTO contraparte (perfil_id, nombre, tipo) VALUES (${p.perfilId}, 'Intruso', 'Otro')`),
      "42501",
    );
  });

  it("dentro de su perfil, la sesión registra transacciones y su bitácora", async () => {
    await comoUsuario(p.usuarioId, async (tx) => {
      const id = await insertarTx(tx, p, { tipo: "Gasto", origen: cuenta, monto: "25", categoriaId: await p.categoria("Otro") });
      const [b] = await tx<{ n: number }[]>`
        SELECT count(*)::int AS n FROM bitacora_cambio WHERE entidad = 'transaccion' AND registro_id = ${id}`;
      expect(b!.n).toBe(1);
    });
  });

  it("sin sesión (anon) no se ve nada", async () => {
    await rechaza(
      sql.begin(async (tx) => {
        await tx`SET LOCAL ROLE anon`;
        await tx`SELECT 1 FROM transaccion`;
      }),
      "42501",
    );
  });
});
