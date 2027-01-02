/**
 * Deudas, estados de cuenta de tarjeta e inversiones en la base (0017).
 * Saldos esperados de SIF_Escenarios_Prueba_v0.9: CP-44 a CP-50, CP-57, CP-68 a CP-72, CP-83, PM-01 a PM-08.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { conectar, crearCuenta, crearInversion, crearPerfil, diferencias, insertarTx, rechaza, saldo, type Perfil, type Sql } from "./ayudantes";

let sql: Sql;
beforeAll(() => {
  sql = conectar();
});
afterAll(async () => {
  await sql.end();
});

interface Opciones {
  tipo?: string;
  original?: string;
  corte?: number | null;
  limite?: number | null;
  credito?: string | null;
}

/** Un perfil con una cuenta de 100,000 y atajos para mover una deuda. */
async function nuevo() {
  const p: Perfil = await crearPerfil(sql);
  const cuenta = await crearCuenta(sql, p);
  await insertarTx(sql, p, { tipo: "Ajuste", destino: cuenta, monto: "100000", fecha: "2026-01-01" });
  const [k] = await sql<{ id: string }[]>`INSERT INTO contraparte (perfil_id, nombre, tipo) VALUES (${p.perfilId}, 'Banco', 'Persona') RETURNING id`;
  const cat = { deuda: await p.categoria("Deuda"), intereses: await p.categoria("Intereses"), comisiones: await p.categoria("Comisiones"), otro: await p.categoria("Otro") };
  const deuda = async (o: Opciones = {}) => {
    const id = randomUUID();
    await sql.begin(async (tx) => {
      await tx`INSERT INTO producto (id, perfil_id, tipo_producto, moneda, titularidad) VALUES (${id}, ${p.perfilId}, 'Deuda', 'MXN', 'Individual')`;
      await tx`INSERT INTO deuda (id, perfil_id, contraparte_id, nombre, tipo, monto_original, dia_corte, dia_limite_pago, limite_credito)
               VALUES (${id}, ${p.perfilId}, ${k!.id}, ${`Deuda ${id}`}, ${o.tipo ?? "Familiar"}, ${o.original ?? "0"}, ${o.corte ?? null}, ${o.limite ?? null}, ${o.credito ?? null})`;
      await tx`INSERT INTO producto_titular (producto_id, miembro_id, perfil_id, porcentaje) VALUES (${id}, ${p.a}, ${p.perfilId}, 100)`;
    });
    return id;
  };
  return {
    p, cuenta, cat, deuda,
    tarjeta: (o: Opciones = {}) => deuda({ tipo: "TarjetaCredito", corte: 10, limite: 28, credito: "30000", ...o }),
    inicial: (d: string, monto: string, fecha: string) => insertarTx(sql, p, { tipo: "Ajuste", destino: d, monto, fecha }),
    gasto: (d: string, monto: string, fecha: string, categoriaId = cat.otro, extra = {}) => insertarTx(sql, p, { tipo: "Gasto", origen: d, monto, fecha, categoriaId, extra }),
    pago: (d: string, monto: string, fecha: string) => insertarTx(sql, p, { tipo: "Transferencia", origen: cuenta, destino: d, monto, fecha, categoriaId: cat.deuda }),
    generar: (hoy: string) => sql`SELECT sif.generar_estados_cuenta(${p.perfilId}, ${hoy})`,
    avisar: (hoy: string) => sql`SELECT sif.generar_avisos_estado_cuenta(${p.perfilId}, ${hoy})`,
    avisos: async () => (await sql<{ t: string; f: string }[]>`SELECT tipo_aviso::text AS t, falta_minimo::text AS f FROM aviso_estado_cuenta WHERE perfil_id = ${p.perfilId} ORDER BY tipo_aviso`).map((x) => [x.t, x.f]),
    estados: async (d: string) =>
      (await sql<Record<"i" | "c" | "l" | "s" | "n" | "m", string>[]>`
        SELECT fecha_inicio_periodo::text AS i, fecha_corte::text AS c, fecha_limite_pago::text AS l, saldo_al_corte::text AS s,
               intereses_periodo::text AS n, pago_minimo::text AS m
          FROM estado_cuenta_tarjeta WHERE deuda_id = ${d} ORDER BY fecha_corte`).map((e) => [e.i, e.c, e.l, e.s, e.n, e.m]),
    costo: async (d: string) => (await sql<{ c: string }[]>`SELECT costo::text AS c FROM vw_deuda_costo WHERE deuda_id = ${d}`)[0]!.c,
    estado: async (d: string) => (await sql<{ e: string }[]>`SELECT estado::text AS e FROM producto WHERE id = ${d}`)[0]!.e,
    situacion: async (d: string, hoy: string) =>
      (await sql<{ s: string }[]>`
        SELECT sif.situacion_estado_cuenta(e.pago_minimo, e.pago_no_generar_intereses, sif.pagado_en_periodo(e.perfil_id, e.deuda_id, e.fecha_corte, e.fecha_limite_pago), e.fecha_limite_pago, ${hoy}) AS s
          FROM estado_cuenta_tarjeta e WHERE e.deuda_id = ${d} ORDER BY e.fecha_corte DESC LIMIT 1`)[0]!.s,
    cuadra: async () => expect(await diferencias(sql, p)).toEqual([]),
  };
}

/** PM-01: 12,000 al corte del 10-feb, de los que 348 son intereses. */
async function pm01() {
  const s = await nuevo();
  const d = await s.tarjeta();
  await s.inicial(d, "11652", "2026-01-15");
  const interes = await s.gasto(d, "348", "2026-02-09", s.cat.intereses);
  await s.generar("2026-02-12");
  return { ...s, d, interes };
}

describe("Costo y saldo de una deuda", () => {
  it("CP-44 y CP-45: el costo es lo pagado sobre lo recibido; un cargo ya incluido no mueve el saldo", async () => {
    const s = await nuevo();
    const d = await s.deuda({ original: "920" });
    await s.inicial(d, "1000", "2026-01-10");
    await s.gasto(d, "50", "2026-01-10", s.cat.comisiones, { solo_referencia: true });
    await s.gasto(d, "30", "2026-01-10", s.cat.intereses, { solo_referencia: true });
    expect(await saldo(sql, "deuda", d)).toBe("1000.0000");
    await s.pago(d, "1000", "2026-02-10");
    expect(await s.costo(d)).toBe("80.0000");
    expect(await s.estado(d)).toBe("Liquidada");
    const e = await s.deuda({ original: "1000" });
    await s.inicial(e, "1080", "2026-01-10");
    await s.pago(e, "1080", "2026-02-10");
    expect(await s.costo(e)).toBe("80.0000");
    await s.cuadra();
  });

  it("CP-46: intereses que se cargan después", async () => {
    const s = await nuevo();
    const d = await s.deuda({ original: "10000" });
    await s.inicial(d, "10000", "2026-01-10");
    for (const mes of ["02", "03", "04"]) {
      await s.gasto(d, "150", `2026-${mes}-10`, s.cat.intereses);
      await s.pago(d, "2000", `2026-${mes}-11`);
    }
    expect(await saldo(sql, "deuda", d)).toBe("4450.0000");
    expect(await s.costo(d)).toBe("450.0000");
  });

  it("CP-47: pagar de más deja saldo a favor; un cargo la reactiva", async () => {
    const s = await nuevo();
    const d = await s.deuda({ original: "1000" });
    await s.inicial(d, "1000", "2026-01-10");
    await s.pago(d, "1050", "2026-02-10");
    expect([await saldo(sql, "deuda", d), await s.estado(d)]).toEqual(["-50.0000", "Liquidada"]);
    await s.gasto(d, "80", "2026-02-11");
    expect([await saldo(sql, "deuda", d), await s.estado(d)]).toEqual(["30.0000", "Activo"]);
    await s.cuadra();
  });

  it("RT-02: el Ajuste sube en destino y baja en origen; deshacer una compra va del mismo lado", async () => {
    const s = await nuevo();
    const d = await s.tarjeta();
    const ini = await s.inicial(d, "1000", "2026-01-10");
    const compra = await s.gasto(d, "300", "2026-01-11");
    await rechaza(insertarTx(sql, s.p, { tipo: "Ajuste", destino: d, monto: "300", fecha: "2026-01-12", revierte: compra }), "SIFR4");
    await insertarTx(sql, s.p, { tipo: "Ajuste", origen: d, monto: "100", fecha: "2026-01-12", revierte: compra });
    expect(await saldo(sql, "deuda", d)).toBe("1200.0000");
    await rechaza(insertarTx(sql, s.p, { tipo: "Ajuste", destino: d, monto: "1000", fecha: "2026-01-12", revierte: ini }), "SIFR4");
    await insertarTx(sql, s.p, { tipo: "Ajuste", origen: d, monto: "1000", fecha: "2026-01-12", revierte: ini });
    expect(await saldo(sql, "deuda", d)).toBe("200.0000");
    await s.cuadra();
  });
});

describe("Cálculos", () => {
  it.each([
    ["Mensual", "24", 12, "1134.72"], ["Quincenal", "24", 24, "564.88"], ["Semanal", "26", 52, "262.64"], ["Semanal", "24", 52, "260.10"],
    ["Catorcenal", "24", 26, "521.25"], ["Bimestral", "24", 6, "2289.14"], ["Trimestral", "24", 4, "3463.10"], ["Semestral", "24", 2, "7100.38"],
    ["Mensual", "0", 12, "1000.00"], ["Mensual", null, 7, "1714.29"],
  ])("CP-50 y CP-83: 12,000 %s al %s %% en %i pagos → %s", async (periodicidad, tasa, n, esperado) => {
    const [x] = await sql<{ v: string }[]>`SELECT sif.pago_sugerido(12000, ${tasa}, ${periodicidad}::periodicidad, ${n})::text AS v`;
    expect(x!.v).toBe(esperado);
  });

  it("CP-48: la próxima fecha de pago, también en meses cortos", async () => {
    const proxima = async (c: number, l: number, hoy: string) => (await sql<{ v: string }[]>`SELECT sif.proxima_fecha_pago(${c}, ${l}, ${hoy})::text AS v`)[0]!.v;
    expect(await proxima(31, 20, "2026-02-15")).toBe("2026-02-20");
    expect(await proxima(10, 30, "2026-02-12")).toBe("2026-02-28");
    expect(await proxima(31, 20, "2026-02-21")).toBe("2026-03-20");
    expect(await proxima(5, 25, "2026-12-26")).toBe("2027-01-25");
  });

  it.each([
    ["12000", "348", "30000", "522.78"], ["2000", "0", "30000", "375.00"], ["300", "0", "30000", "300.00"], ["-50", "0", "30000", "0"],
    ["12000", "348", null, "522.78"], ["2000", "0", null, "30.00"],
  ])("PM-01 a PM-05: saldo %s, intereses %s, límite %s → %s", async (s, i, l, esperado) => {
    const [x] = await sql<{ v: string }[]>`SELECT sif.pago_minimo_sugerido(${s}, ${i}, ${l})::text AS v`;
    expect(x!.v).toBe(esperado);
  });
});

describe("Estados de cuenta", () => {
  it("PM-01, PM-07: se crea solo y su situación sigue a los pagos", async () => {
    const s = await pm01();
    expect(await s.estados(s.d)).toEqual([["2026-01-11", "2026-02-10", "2026-02-28", "12000.0000", "348.0000", "522.7800"]]);
    expect(await s.situacion(s.d, "2026-02-28")).toBe("Pendiente");
    expect(await s.situacion(s.d, "2026-03-01")).toBe("MinimoNoCubierto");
    await s.pago(s.d, "522.78", "2026-02-20");
    expect(await s.situacion(s.d, "2026-03-01")).toBe("MinimoCubierto");
    await s.pago(s.d, "11477.22", "2026-02-28");
    expect(await s.situacion(s.d, "2026-03-01")).toBe("MinimoCubierto"); // sin ese dato del banco no se puede saber
    await sql`UPDATE estado_cuenta_tarjeta SET estado = 'Confirmado', fecha_confirmacion = now(), pago_no_generar_intereses = 12000 WHERE deuda_id = ${s.d}`;
    expect(await s.situacion(s.d, "2026-03-01")).toBe("SinIntereses");
  });

  it("CP-68: el primero cubre el periodo completo del primer movimiento", async () => {
    const s = await nuevo();
    const d = await s.tarjeta({ corte: 5, limite: 25 });
    await s.inicial(d, "8000", "2026-03-20");
    await s.gasto(d, "2000", "2026-03-25");
    await s.generar("2026-04-04");
    expect(await s.estados(d)).toEqual([]);
    await s.generar("2026-04-05");
    expect(await s.estados(d)).toEqual([["2026-03-06", "2026-04-05", "2026-04-25", "10000.0000", "0.0000", "375.0000"]]);
  });

  it("CP-69: un corte nuevo aplica desde el siguiente, sin huecos", async () => {
    const s = await nuevo();
    const d = await s.tarjeta();
    await s.inicial(d, "1000", "2026-01-15");
    await s.generar("2026-02-15");
    await sql`UPDATE deuda SET dia_corte = 20 WHERE id = ${d}`;
    await s.generar("2026-03-25");
    expect((await s.estados(d)).map((e) => e.slice(0, 2))).toEqual([["2026-01-11", "2026-02-10"], ["2026-02-11", "2026-02-20"], ["2026-02-21", "2026-03-20"]]);
  });

  it("CP-72 y PM-04: sin duplicados aunque se pida a la vez; sin movimientos ni saldo no se crea", async () => {
    const s = await nuevo();
    const d = await s.tarjeta();
    await s.inicial(d, "1000", "2026-01-15");
    await s.pago(d, "1050", "2026-02-15");
    await Promise.all([1, 2, 3, 4].map(() => s.generar("2026-05-15")));
    const estados = await s.estados(d);
    expect(estados.map((e) => [e[1], e[3], e[5]])).toEqual([["2026-02-10", "1000.0000", "375.0000"], ["2026-03-10", "-50.0000", "0.0000"]]);
    await s.gasto(d, "100", "2026-05-20");
    await s.generar("2026-06-10");
    expect((await s.estados(d)).at(-1)!.slice(0, 4)).toEqual(["2026-05-11", "2026-06-10", "2026-06-28", "50.0000"]);
  });

  it("PM-08: un gasto tardío cambia el Estimado, y el Confirmado sin tocar lo del banco (U-2); también cambiar la categoría o deshacer el interés", async () => {
    const s = await pm01();
    await s.gasto(s.d, "1000", "2026-02-05");
    expect((await s.estados(s.d))[0]!.slice(3)).toEqual(["13000.0000", "348.0000", "537.7800"]);
    await sql`UPDATE transaccion SET categoria_id = ${s.cat.otro} WHERE id = ${s.interes}`;
    expect((await s.estados(s.d))[0]!.slice(4)).toEqual(["0.0000", "375.0000"]);
    await sql`UPDATE transaccion SET categoria_id = ${s.cat.intereses} WHERE id = ${s.interes}`;
    await insertarTx(sql, s.p, { tipo: "Ajuste", origen: s.d, monto: "348", fecha: "2026-02-10", revierte: s.interes });
    expect((await s.estados(s.d))[0]!.slice(3)).toEqual(["12652.0000", "0.0000", "375.0000"]);
    await sql`UPDATE estado_cuenta_tarjeta SET estado = 'Confirmado', fecha_confirmacion = now(), pago_minimo = 900 WHERE deuda_id = ${s.d}`;
    await s.gasto(s.d, "10", "2026-02-06");
    expect((await s.estados(s.d))[0]!.slice(3)).toEqual(["12662.0000", "0.0000", "900.0000"]);
  });

  it("U-2: un Estimado que se queda sin movimientos se quita, y uno anterior al primero se crea", async () => {
    const s = await nuevo();
    const d = await s.tarjeta();
    const mal = await s.inicial(d, "1000", "2026-01-15");
    await s.generar("2026-02-12");
    expect(await s.estados(d)).toHaveLength(1);
    await sql.begin(async (tx) => {
      await insertarTx(tx as unknown as Sql, s.p, { tipo: "Ajuste", origen: d, monto: "1000", fecha: "2026-02-20", revierte: mal });
      await insertarTx(tx as unknown as Sql, s.p, { tipo: "Ajuste", destino: d, monto: "700", fecha: "2026-02-15", corrige: mal });
    });
    expect(await s.estados(d)).toEqual([]);
    await s.generar("2026-03-12");
    expect((await s.estados(d)).map((e) => [e[0], e[1], e[3]])).toEqual([["2026-02-11", "2026-03-10", "700.0000"]]);
    await s.gasto(d, "50", "2026-01-05");
    await s.generar("2026-03-12");
    expect((await s.estados(d)).map((e) => [e[0], e[1], e[3]])).toEqual([["2025-12-11", "2026-01-10", "50.0000"], ["2026-01-11", "2026-02-10", "50.0000"], ["2026-02-11", "2026-03-10", "750.0000"]]);
  });

  it("U-3: con otras fechas de corte se rehacen; el Confirmado conserva lo del banco y las mensualidades se acomodan desde la compra", async () => {
    const s = await nuevo();
    const d = await s.tarjeta();
    await s.inicial(d, "1000", "2025-12-15");
    const compra = await s.gasto(d, "300", "2026-01-12");
    await sql`SELECT sif.registrar_compra_meses(${s.p.perfilId}, ${d}, ${compra}, NULL, 300, 3, 0, '2026-01-12')`;
    await s.generar("2026-03-12");
    expect((await s.estados(d)).map((e) => e[1])).toEqual(["2026-01-10", "2026-02-10", "2026-03-10"]);
    await sql`UPDATE estado_cuenta_tarjeta SET estado = 'Confirmado', fecha_confirmacion = now(), pago_minimo = 900 WHERE deuda_id = ${d} AND fecha_corte < '2026-03-01'`;
    const cambiar = (dia: number, hoy: string) =>
      sql.begin(async (tx) => {
        await tx`SELECT set_config('sif.rehacer_cortes', ${d}, true)`;
        await tx`UPDATE deuda SET dia_corte = ${dia}, limite_credito = 99000 WHERE id = ${d}`;
        await tx`SELECT sif.rehacer_estados_cuenta(${s.p.perfilId}, ${d}, ${hoy})`;
      });
    const meses = async () => (await sql<{ c: string }[]>`SELECT fecha_corte::text AS c FROM compra_meses_mensualidad WHERE perfil_id = ${s.p.perfilId} ORDER BY numero`).map((x) => x.c);
    await cambiar(20, "2026-03-12");
    const limites = sql`SELECT DISTINCT limite_credito_al_corte::text AS l FROM estado_cuenta_tarjeta WHERE deuda_id = ${d}`;
    expect((await s.estados(d)).map((e) => [e[0], e[1], e[2], e[3], e[5]])).toEqual([
      ["2025-11-21", "2025-12-20", "2025-12-28", "1000.0000", "375.0000"],
      ["2025-12-21", "2026-01-20", "2026-01-28", "1300.0000", "900.0000"],
      ["2026-01-21", "2026-02-20", "2026-02-28", "1300.0000", "900.0000"],
    ]);
    expect((await limites).map((x) => x.l)).toEqual(["30000.0000"]);
    expect(await meses()).toEqual(["2026-01-20", "2026-02-20", "2026-03-20"]);
    // De regreso: todo queda como al principio.
    await cambiar(10, "2026-03-12");
    expect((await s.estados(d)).map((e) => [e[0], e[1], e[5]])).toEqual([["2025-12-11", "2026-01-10", "900.0000"], ["2026-01-11", "2026-02-10", "900.0000"], ["2026-02-11", "2026-03-10", "475.0000"]]);
    expect(await meses()).toEqual(["2026-02-10", "2026-03-10", "2026-04-10"]);
  });

  it("U-3: si el banco cambia el corte por unos días, no hay un estado de cuenta de dos días", async () => {
    const s = await nuevo();
    const d = await s.tarjeta();
    await s.inicial(d, "1000", "2026-01-15");
    await s.generar("2026-02-11");
    await sql`UPDATE deuda SET dia_corte = 12 WHERE id = ${d}`;
    await s.generar("2026-03-13");
    expect((await s.estados(d)).map((e) => e.slice(0, 2))).toEqual([["2026-01-11", "2026-02-10"], ["2026-02-11", "2026-03-12"]]);
  });
});

describe("Avisos", () => {
  it("CP-70: tres, cada uno una vez", async () => {
    const s = await pm01();
    await s.avisar("2026-02-24");
    expect(await s.avisos()).toEqual([]);
    for (const dia of ["02-25", "02-26", "02-28", "02-28", "03-01", "03-05"]) await s.avisar(`2026-${dia}`);
    expect(await s.avisos()).toEqual([["PreventivoDiaMenos3", "522.7800"], ["PreventivoDiaLimite", "522.7800"], ["Vencido", "522.7800"]]);
  });

  it("cubierto no avisa; CP-71: deshacer el pago reavisa una vez con lo que falta", async () => {
    const s = await pm01();
    await s.pago(s.d, "200", "2026-02-15");
    const pago = await s.pago(s.d, "400", "2026-02-16");
    await s.avisar("2026-02-26");
    expect(await s.avisos()).toEqual([]);
    const revertir = (monto: string) =>
      insertarTx(sql, s.p, { tipo: "Transferencia", origen: s.d, destino: s.cuenta, monto, fecha: "2026-02-27", revierte: pago, categoriaId: s.cat.deuda });
    await revertir("300");
    await revertir("100");
    expect(await s.avisos()).toEqual([["Reaviso", "222.7800"]]);
  });

  it("corregir el pago en el mismo paso no reavisa", async () => {
    const s = await pm01();
    const pago = await s.pago(s.d, "600", "2026-02-16");
    await sql.begin(async (tx) => {
      const base = { tipo: "Transferencia", fecha: "2026-02-16", categoriaId: s.cat.deuda } as const;
      await insertarTx(tx as unknown as Sql, s.p, { ...base, origen: s.d, destino: s.cuenta, monto: "600", revierte: pago });
      await insertarTx(tx as unknown as Sql, s.p, { ...base, origen: s.cuenta, destino: s.d, monto: "700", corrige: pago });
    });
    expect(await s.avisos()).toEqual([]);
  });
});

describe("Inversiones", () => {
  it("CP-57: valuar no toca el capital; vender lo resta en proporción y deshacer la venta lo devuelve exacto", async () => {
    const s = await nuevo();
    const inv = await crearInversion(sql, s.p); // capital 48,000; valor 50,000
    const ver = async () => (await sql<{ c: string; v: string }[]>`SELECT capital_invertido::text AS c, valor_actual::text AS v FROM inversion WHERE id = ${inv}`)[0];
    const categoriaId = await s.p.categoria("Inversión");
    await insertarTx(sql, s.p, { tipo: "Ajuste", destino: inv, monto: "10000", fecha: "2027-01-10" });
    const venta = await insertarTx(sql, s.p, { tipo: "Transferencia", origen: inv, destino: s.cuenta, monto: "15000", fecha: "2027-01-11", categoriaId });
    expect(await ver()).toEqual({ c: "36000.0000", v: "45000.0000" });
    await insertarTx(sql, s.p, { tipo: "Ajuste", origen: inv, monto: "5000", fecha: "2027-01-12" });
    for (const monto of ["5000", "10000"])
      await insertarTx(sql, s.p, { tipo: "Transferencia", origen: s.cuenta, destino: inv, monto, fecha: "2027-01-13", categoriaId, revierte: venta });
    expect(await ver()).toEqual({ c: "48000.0000", v: "55000.0000" });
    const compra = await insertarTx(sql, s.p, { tipo: "Transferencia", origen: s.cuenta, destino: inv, monto: "1000", fecha: "2027-01-14", categoriaId });
    await insertarTx(sql, s.p, { tipo: "Transferencia", origen: inv, destino: s.cuenta, monto: "1000", fecha: "2027-01-15", categoriaId, revierte: compra });
    expect(await ver()).toEqual({ c: "48000.0000", v: "55000.0000" });
    await s.cuadra();
  });
});
