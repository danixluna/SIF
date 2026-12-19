/**
 * Reversiones y correcciones (ModeloRelacional_v0.14: trg_transaccion_reversion y trg_transaccion_correccion).
 * Casos tomados de SIF_Escenarios_Prueba_v0.8: CP-86 (filas n, o, p y sus controles, caso 3 y caso 4),
 * CP-85/V-1 (ocurrencia reembolsada) y CP-87 (corrección de un Ajuste; condiciones 6 y 7).
 *
 * Estas pruebas miden las reglas de vínculo; los saldos que resultan se prueban en saldos.test.ts.
 */
import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { conectar, crearCuenta, crearInversion, crearPerfil, insertarTx, rechaza, type Perfil, type Sql } from "./ayudantes";

let sql: Sql;
let p: Perfil;
let bbva: string;
let usd: string;
let gasolina: string;
let alimentacion: string;

beforeAll(async () => {
  sql = conectar();
  p = await crearPerfil(sql);
  bbva = await crearCuenta(sql, p, { nombre: "BBVA A" });
  usd = await crearCuenta(sql, p, { nombre: "Cuenta USD A", moneda: "USD" });
  alimentacion = await p.categoria("Alimentación");
  const [g] = await sql<{ id: string }[]>`
    INSERT INTO categoria (perfil_id, nombre, categoria_padre_id, aplica_gasto)
    VALUES (${p.perfilId}, 'Gasolina', ${await p.categoria("Transporte")}, true) RETURNING id`;
  gasolina = g!.id;
});
afterAll(() => sql.end());

const gasto = (monto: string, extra: Record<string, unknown> = {}) =>
  insertarTx(sql, p, { tipo: "Gasto", origen: bbva, monto, categoriaId: gasolina, extra });
// Reversión por error de captura: Ajuste por el monto, en el producto que pagó (Domain_v0.22, Reversión).
const revertirConAjuste = (original: string, monto: string) =>
  insertarTx(sql, p, { tipo: "Ajuste", destino: bbva, monto, revierte: original });

describe("CP-86 · reversión total antes de toda corrección (I-1)", () => {
  it("filas n y o, control y tope: M3 de 300 se corrige solo con 300.0000 revertidos", async () => {
    const m3 = await gasto("300");
    await revertirConAjuste(m3, "100");

    // n: faltan 200
    const n = await rechaza(gasto("280", { transaccion_corregida_id: m3 }), "SIFC2");
    expect(n.message).toContain("faltan 200.0000");
    expect(n.detail).toBe(`transaccion_original=${m3}`);

    // o: acumulado 249.9999, faltan 50.0001 (sin tolerancia)
    await revertirConAjuste(m3, "149.9999");
    const o = await rechaza(gasto("280", { transaccion_corregida_id: m3 }), "SIFC2");
    expect(o.message).toContain("faltan 50.0001");

    // control: acumulado 300.0000 → se acepta
    await revertirConAjuste(m3, "50.0001");
    await gasto("280", { transaccion_corregida_id: m3 });

    // otra reversión de 0.0001 se rechaza por el tope (como CP-23)
    await rechaza(revertirConAjuste(m3, "0.0001"), "SIFR3");
  });

  it("fila k: un gasto sin ninguna reversión no se corrige", async () => {
    const m2 = await gasto("200");
    await rechaza(gasto("180", { transaccion_corregida_id: m2 }), "SIFC2");
    await revertirConAjuste(m2, "200");
    await gasto("180", { transaccion_corregida_id: m2 });
  });

  it("fila p y su control: transferencia entre monedas devuelta con otro tipo de cambio", async () => {
    const otro = await p.categoria("Otro");
    const t = (origen: string, destino: string, monto: string, montoDestino: string, tc: string, extra = {}) =>
      insertarTx(sql, p, {
        tipo: "Transferencia", origen, destino, monto, montoDestino, tipoCambio: tc, categoriaId: otro, extra,
      });

    // T1: 100 USD → 1,700 MXN (17.000000); devuelta invertida con 1,690 MXN → 100 USD (16.900000)
    const t1 = await t(usd, bbva, "100", "1700", "17.000000");
    await t(bbva, usd, "1690", "100", "16.900000", { transaccion_revertida_id: t1 });
    const errorP = await rechaza(t(usd, bbva, "100", "1750", "17.500000", { transaccion_corregida_id: t1 }), "SIFC2");
    expect(errorP.message).toContain("10.0000 de monto destino");

    // T2: misma transferencia, devuelta con sus mismos montos → se corrige
    const t2 = await t(usd, bbva, "100", "1700", "17.000000");
    await t(bbva, usd, "1700", "100", "17.000000", { transaccion_revertida_id: t2 });
    await t(usd, bbva, "100", "1750", "17.500000", { transaccion_corregida_id: t2 });
  });

  it("filas g y h: no se corrige una reversión ni una planeada", async () => {
    const g = await gasto("50");
    const r = await revertirConAjuste(g, "50");
    await rechaza(gasto("40", { transaccion_corregida_id: r }), "SIFC1");
    const planeada = await insertarTx(sql, p, { tipo: "Gasto", origen: bbva, monto: "500", categoriaId: gasolina, estado: "Planeada" });
    await rechaza(gasto("40", { transaccion_corregida_id: planeada }), "SIFC1");
  });

  it("caso 3 y fila j: corrección en cadena; la original ya no admite otro movimiento correcto", async () => {
    const g11 = await gasto("500");
    await revertirConAjuste(g11, "500");
    const c1 = await gasto("520", { transaccion_corregida_id: g11 });
    const j = await rechaza(gasto("530", { transaccion_corregida_id: g11 }), "SIFC5");
    expect(j.detail).toBe(`transaccion_existente=${c1}`);
    await revertirConAjuste(c1, "520");
    const c2 = await gasto("530", { transaccion_corregida_id: c1 });
    const otra = await rechaza(gasto("540", { transaccion_corregida_id: c1 }), "SIFC5");
    expect(otra.detail).toBe(`transaccion_existente=${c2}`);
  });
});

describe("Ocurrencias (V-1, CP-85 y CP-86 filas a a e)", () => {
  let concepto: string;
  let despensa: string;
  const ocurrencia = (cp: string, fecha: string) => ({
    concepto_presupuestal_id: cp, origen_ocurrencia: "ConceptoPresupuestal", fecha_ocurrencia: fecha,
  });

  beforeAll(async () => {
    const [pres] = await sql<{ id: string }[]>`
      INSERT INTO presupuesto (perfil_id, periodo) VALUES (${p.perfilId}, '2027-01') RETURNING id`;
    const nuevoConcepto = async (nombre: string) => {
      const [c] = await sql<{ id: string }[]>`
        INSERT INTO concepto_presupuestal (perfil_id, presupuesto_id, nombre, tipo, categoria_id, monto_esperado, periodicidad)
        VALUES (${p.perfilId}, ${pres!.id}, ${nombre}, 'GastoOperativo', ${gasolina}, 500, 'Semanal') RETURNING id`;
      return c!.id;
    };
    concepto = await nuevoConcepto("Gasolina");
    despensa = await nuevoConcepto("Despensa");
  });

  it("G18 reembolsado por completo: no se vuelve a generar y solo un movimiento correcto exacto toma su lugar", async () => {
    const g18 = await gasto("500", ocurrencia(concepto, "2027-01-18"));
    // Vigente: lo rechaza el trigger (con enlace); ux_transaccion_ocurrencia lo respalda.
    const repetida = await rechaza(gasto("500", ocurrencia(concepto, "2027-01-18")), "SIFO1");
    expect(repetida.detail).toBe(`transaccion_existente=${g18}`);
    await revertirConAjuste(g18, "300");
    await revertirConAjuste(g18, "200");
    // confirmarTransaccion la deja no vigente al completar la reversión total (X-01).
    const [estado] = await sql<{ vigente: boolean }[]>`SELECT ocurrencia_vigente AS vigente FROM transaccion WHERE id = ${g18}`;
    expect(estado!.vigente).toBe(false);

    const v1 = await rechaza(gasto("500", ocurrencia(concepto, "2027-01-18")), "SIFO1"); // V-1
    expect(v1.detail).toBe(`transaccion_existente=${g18}`);

    await rechaza(gasto("480", { ...ocurrencia(concepto, "2027-01-25"), transaccion_corregida_id: g18 }), "SIFC3"); // a
    await rechaza(gasto("480", { ...ocurrencia(despensa, "2027-01-18"), transaccion_corregida_id: g18 }), "SIFC3"); // b
    await rechaza(gasto("480", { transaccion_corregida_id: g18 }), "SIFC3"); // d
    await gasto("480", { ...ocurrencia(concepto, "2027-01-18"), transaccion_corregida_id: g18 }); // se acepta
  });

  it("fila e: G25 con reversión parcial sigue vigente y no se corrige", async () => {
    const g25 = await gasto("500", ocurrencia(concepto, "2027-01-25"));
    await revertirConAjuste(g25, "100");
    await rechaza(gasto("480", { ...ocurrencia(concepto, "2027-01-25"), transaccion_corregida_id: g25 }), "SIFC2");
  });

  it("fila f: un gasto manual no se corrige con un movimiento que trae ocurrencia", async () => {
    const m1 = await gasto("300");
    await revertirConAjuste(m1, "300");
    await rechaza(gasto("280", { ...ocurrencia(concepto, "2027-01-11"), transaccion_corregida_id: m1 }), "SIFC4");
  });
});

describe("CP-87 · corrección de un Ajuste (I-2)", () => {
  it("caso 1: saldo inicial corregido con un Ajuste vinculado", async () => {
    const santander = await crearCuenta(sql, p, { nombre: "Santander A" });
    const aj1 = await insertarTx(sql, p, { tipo: "Ajuste", destino: santander, monto: "12500", fecha: "2027-01-02" });
    await insertarTx(sql, p, { tipo: "Ajuste", origen: santander, monto: "12500", revierte: aj1 });
    await insertarTx(sql, p, { tipo: "Ajuste", destino: santander, monto: "12050", corrige: aj1, fecha: "2027-01-02" });
  });

  it("caso 2: valuación de una inversión corregida con un Ajuste", async () => {
    const cetes = await crearInversion(sql, p);
    const aj2 = await insertarTx(sql, p, { tipo: "Ajuste", destino: cetes, monto: "1200", fecha: "2027-01-31" });
    await insertarTx(sql, p, { tipo: "Ajuste", origen: cetes, monto: "1200", revierte: aj2 });
    await insertarTx(sql, p, { tipo: "Ajuste", destino: cetes, monto: "800", corrige: aj2, fecha: "2027-01-31" });
  });

  it("caso 4 fila a y condición 6: un Gasto no corrige a un Ajuste, ni un Ajuste a un Gasto", async () => {
    const hsbc = await crearCuenta(sql, p, { nombre: "HSBC B" });
    const aj4 = await insertarTx(sql, p, { tipo: "Ajuste", destino: hsbc, monto: "5000" });
    await insertarTx(sql, p, { tipo: "Ajuste", origen: hsbc, monto: "5000", revierte: aj4 });
    await rechaza(insertarTx(sql, p, { tipo: "Gasto", origen: hsbc, monto: "4500", categoriaId: alimentacion, corrige: aj4 }), "SIFC6");

    const m1 = await gasto("300");
    await revertirConAjuste(m1, "300");
    await rechaza(insertarTx(sql, p, { tipo: "Ajuste", origen: bbva, monto: "280", corrige: m1 }), "SIFC6");
  });

  it("condición 7: a qué transacción corrige un movimiento no cambia después de registrarlo", async () => {
    const a = await gasto("100");
    await revertirConAjuste(a, "100");
    const b = await gasto("90", { transaccion_corregida_id: a });
    const otro = await gasto("70");
    await revertirConAjuste(otro, "70");
    await rechaza(sql`UPDATE transaccion SET transaccion_corregida_id = ${otro} WHERE id = ${b}`, "SIFC7");
    await rechaza(sql`UPDATE transaccion SET transaccion_corregida_id = NULL WHERE id = ${b}`, "SIFC7");
    const suelto = await gasto("60");
    await rechaza(sql`UPDATE transaccion SET transaccion_corregida_id = ${otro} WHERE id = ${suelto}`, "SIFC7");
  });
});

describe("Una Confirmada no cambia (P-02, RT-02)", () => {
  it("monto, fecha y productos no cambian; no se anula", async () => {
    const g = await gasto("100");
    await rechaza(sql`UPDATE transaccion SET monto_real = 90 WHERE id = ${g}`, "SIFI3");
    await rechaza(sql`UPDATE transaccion SET estado_transaccion = 'Anulada' WHERE id = ${g}`, "SIFI2");
    await sql`UPDATE transaccion SET notas = 'se puede anotar' WHERE id = ${g}`;
  });

  it("una reversión no se revierte", async () => {
    const g = await gasto("100");
    const r = await revertirConAjuste(g, "40");
    await rechaza(insertarTx(sql, p, { tipo: "Ajuste", origen: bbva, monto: "40", revierte: r }), "SIFR2");
  });
});

describe("CP-86 caso 4 · al mismo tiempo", () => {
  it("dos reversiones de 200 sobre M4 (400 con 200 revertidos): se acepta una", async () => {
    const m4 = await gasto("400");
    await revertirConAjuste(m4, "200");
    const otra = postgres(inject("urlPrueba"), { max: 1, onnotice: () => {} });
    try {
      let liberar!: () => void;
      const espera = new Promise<void>((r) => (liberar = r));
      // Primera reversión: queda abierta con la fila de M4 bloqueada.
      const primera = sql.begin(async (tx) => {
        await tx`INSERT INTO transaccion ${tx({
          id: randomUUID(), perfil_id: p.perfilId, estado_transaccion: "Confirmada", tipo: "Ajuste",
          producto_destino_id: bbva, monto_real: "200", fecha_real: "2027-01-20", transaccion_revertida_id: m4, moneda: "MXN",
        })}`;
        await espera;
      });
      // Segunda reversión, desde otra conexión: espera el bloqueo y después ve la suma completa.
      await new Promise((r) => setTimeout(r, 100));
      const segunda = otra`INSERT INTO transaccion ${otra({
        id: randomUUID(), perfil_id: p.perfilId, estado_transaccion: "Confirmada", tipo: "Ajuste",
        producto_destino_id: bbva, monto_real: "200", fecha_real: "2027-01-20", transaccion_revertida_id: m4, moneda: "MXN",
      })}`;
      await new Promise((r) => setTimeout(r, 200));
      liberar();
      await primera;
      await rechaza(segunda, "SIFR3");
      const [suma] = await sql<{ total: string }[]>`
        SELECT sum(monto_real)::text AS total FROM transaccion WHERE transaccion_revertida_id = ${m4}`;
      expect(suma!.total).toBe("400.0000");
    } finally {
      await otra.end();
    }
  });

  it("M5: la corrección que llega antes que la reversión que falta se rechaza y se puede registrar otra vez", async () => {
    const m5 = await gasto("400");
    await revertirConAjuste(m5, "200");
    await rechaza(gasto("380", { transaccion_corregida_id: m5 }), "SIFC2");
    await revertirConAjuste(m5, "200");
    await gasto("380", { transaccion_corregida_id: m5 });
  });
});
