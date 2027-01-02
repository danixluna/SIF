/**
 * confirmarTransaccion (D2): saldos de cuentas, apartados, inversiones, deudas y metas, y el recálculo que los audita.
 * Saldos esperados de SIF_Escenarios_Prueba_v0.8: CP-86 (control de M3) y CP-87 (casos 1, 2 y 3).
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  conectar, crearCuenta, crearInversion, crearPerfil, diferencias, insertarTx, rechaza, saldo, type Perfil, type Sql,
} from "./ayudantes";

let sql: Sql;
let p: Perfil;
let otro: string;

beforeAll(async () => {
  sql = conectar();
  p = await crearPerfil(sql);
  otro = await p.categoria("Otro");
});
afterAll(async () => {
  expect(await diferencias(sql, p)).toEqual([]); // al final todo cuadra con el recálculo
  await sql.end();
});

const ajuste = (producto: string, monto: string, sube = true, extra: Record<string, unknown> = {}, fecha?: string) =>
  insertarTx(sql, p, { tipo: "Ajuste", [sube ? "destino" : "origen"]: producto, monto, fecha, extra } as never);

async function crearApartado(cuenta: string, nombre = "Viaje") {
  const id = randomUUID();
  await sql.begin(async (tx) => {
    await tx`INSERT INTO producto (id, perfil_id, tipo_producto, moneda, titularidad) VALUES (${id}, ${p.perfilId}, 'Apartado', 'MXN', 'Individual')`;
    await tx`INSERT INTO apartado (id, perfil_id, cuenta_padre_id, nombre) VALUES (${id}, ${p.perfilId}, ${cuenta}, ${nombre})`;
  });
  return id;
}

describe("Saldos por tipo de transacción", () => {
  it("Ingreso, Gasto, Transferencia y Ajuste mueven la cuenta; una Planeada no", async () => {
    const a = await crearCuenta(sql, p, { nombre: "BBVA A" });
    const b = await crearCuenta(sql, p, { nombre: "Efectivo A" });
    await ajuste(a, "1000");
    await insertarTx(sql, p, { tipo: "Ingreso", destino: a, monto: "500", categoriaId: otro });
    await insertarTx(sql, p, { tipo: "Gasto", origen: a, monto: "200", categoriaId: otro });
    await insertarTx(sql, p, { tipo: "Transferencia", origen: a, destino: b, monto: "300", categoriaId: otro });
    const planeada = await insertarTx(sql, p, { tipo: "Gasto", origen: a, monto: "100", categoriaId: otro, estado: "Planeada" });
    expect(await saldo(sql, "cuenta", a)).toBe("1000.0000");
    expect(await saldo(sql, "cuenta", b)).toBe("300.0000");

    await sql`SELECT sif.confirmar_planeada(${p.perfilId}, ${planeada}, '2027-01-20', 120)`;
    expect(await saldo(sql, "cuenta", a)).toBe("880.0000");
    await rechaza(sql`SELECT sif.confirmar_planeada(${p.perfilId}, ${planeada}, '2027-01-20', 120)`, "SIFA3");
  });

  it("SoloReferencia no mueve saldo (P-03)", async () => {
    const a = await crearCuenta(sql, p);
    await insertarTx(sql, p, { tipo: "Gasto", origen: a, monto: "75", categoriaId: otro, extra: { solo_referencia: true } });
    expect(await saldo(sql, "cuenta", a)).toBe("0.0000");
  });

  it("apartados (D3): la transferencia a un apartado propio no cambia la cuenta; P-10 cuida el disponible", async () => {
    const c = await crearCuenta(sql, p, { nombre: "Nu A" });
    await ajuste(c, "1000");
    const ap = await crearApartado(c);
    await insertarTx(sql, p, { tipo: "Transferencia", origen: c, destino: ap, monto: "300", categoriaId: otro });
    expect(await saldo(sql, "cuenta", c)).toBe("1000.0000");
    expect(await saldo(sql, "apartado", ap)).toBe("300.0000");
    const [v] = await sql<{ d: string }[]>`SELECT saldo_disponible::text AS d FROM vw_cuenta_saldo_disponible WHERE cuenta_id = ${c}`;
    expect(v!.d).toBe("700.0000");

    await insertarTx(sql, p, { tipo: "Gasto", origen: ap, monto: "100", categoriaId: otro });
    expect(await saldo(sql, "apartado", ap)).toBe("200.0000");
    expect(await saldo(sql, "cuenta", c)).toBe("900.0000");

    await rechaza(insertarTx(sql, p, { tipo: "Transferencia", origen: c, destino: ap, monto: "800", categoriaId: otro }), "SIFA1");
  });

  it("deuda: el saldo inicial la activa y el pago total la liquida (P-04)", async () => {
    const c = await crearCuenta(sql, p);
    await ajuste(c, "6000");
    const [k] = await sql<{ id: string }[]>`INSERT INTO contraparte (perfil_id, nombre, tipo) VALUES (${p.perfilId}, 'Tío', 'Persona') RETURNING id`;
    const d = randomUUID();
    await sql.begin(async (tx) => {
      await tx`INSERT INTO producto (id, perfil_id, tipo_producto, moneda, titularidad) VALUES (${d}, ${p.perfilId}, 'Deuda', 'MXN', 'Individual')`;
      await tx`INSERT INTO deuda (id, perfil_id, contraparte_id, nombre, tipo, monto_original) VALUES (${d}, ${p.perfilId}, ${k!.id}, 'Préstamo', 'Familiar', 5000)`;
      await tx`INSERT INTO producto_titular (producto_id, miembro_id, perfil_id, porcentaje) VALUES (${d}, ${p.a}, ${p.perfilId}, 100)`;
    });
    await ajuste(d, "5000"); // el saldo inicial de una deuda: Ajuste con la deuda como destino (RT-02)
    expect(await saldo(sql, "deuda", d)).toBe("5000.0000");
    await insertarTx(sql, p, { tipo: "Transferencia", origen: c, destino: d, monto: "5000", categoriaId: await p.categoria("Deuda") });
    expect(await saldo(sql, "deuda", d)).toBe("0.0000");
    const [e] = await sql<{ estado: string }[]>`SELECT estado::text FROM producto WHERE id = ${d}`;
    expect(e!.estado).toBe("Liquidada");
    await rechaza(sql`UPDATE producto SET estado = 'Activo' WHERE id = ${d}`, "SIFA0");
  });

  it("inversión (P1-13): una compra suma capital y una venta lo resta en proporción", async () => {
    const c = await crearCuenta(sql, p);
    await ajuste(c, "100000");
    const inv = await crearInversion(sql, p); // capital 48,000; valor 50,000
    await insertarTx(sql, p, { tipo: "Transferencia", origen: c, destino: inv, monto: "10000", categoriaId: await p.categoria("Inversión") });
    await insertarTx(sql, p, { tipo: "Transferencia", origen: inv, destino: c, monto: "30000", categoriaId: await p.categoria("Inversión") });
    const [i] = await sql<{ capital: string; valor: string }[]>`
      SELECT capital_invertido::text AS capital, valor_actual::text AS valor FROM inversion WHERE id = ${inv}`;
    expect(i).toEqual({ capital: "29000.0000", valor: "30000.0000" }); // 58,000 − 58,000 × 30,000 ÷ 60,000
  });

  it("metas (A-4): aportación suma, un retiro no deja el acumulado negativo, la reversión resta", async () => {
    const c = await crearCuenta(sql, p);
    await ajuste(c, "5000");
    const ap = await crearApartado(c, "Fondo");
    const [m] = await sql<{ id: string }[]>`
      INSERT INTO meta_financiera (perfil_id, nombre, monto_objetivo, destino_producto_id, estrategia_aportacion)
      VALUES (${p.perfilId}, 'Emergencias', 10000, ${ap}, 'Libre') RETURNING id`;
    const meta = { meta_financiera_id: m!.id, sentido_meta: "Aportacion" };
    // El apartado ya tenía 1,000 sin ligar a la meta: el acumulado no depende del saldo del destino.
    await insertarTx(sql, p, { tipo: "Transferencia", origen: c, destino: ap, monto: "1000", categoriaId: await p.categoria("Ahorro") });
    const aporte = await insertarTx(sql, p, { tipo: "Transferencia", origen: c, destino: ap, monto: "1000", categoriaId: await p.categoria("Ahorro"), extra: meta });
    expect(await saldo(sql, "meta_financiera", m!.id)).toBe("1000.0000");
    await rechaza(
      insertarTx(sql, p, { tipo: "Transferencia", origen: ap, destino: c, monto: "1500", categoriaId: await p.categoria("Ahorro"),
        extra: { meta_financiera_id: m!.id, sentido_meta: "Retiro" } }),
      "SIFA2",
    );
    await insertarTx(sql, p, { tipo: "Transferencia", origen: ap, destino: c, monto: "1000", categoriaId: await p.categoria("Ahorro"),
      extra: { ...meta, transaccion_revertida_id: aporte } });
    expect(await saldo(sql, "meta_financiera", m!.id)).toBe("0.0000");
  });
});

describe("Saldos de los escenarios", () => {
  it("CP-86 control de M3: BBVA queda 280 abajo, no 480", async () => {
    const bbva = await crearCuenta(sql, p, { nombre: "BBVA M3" });
    await ajuste(bbva, "1000");
    const m3 = await insertarTx(sql, p, { tipo: "Gasto", origen: bbva, monto: "300", categoriaId: otro });
    for (const parte of ["100", "149.9999", "50.0001"]) {
      await insertarTx(sql, p, { tipo: "Ajuste", destino: bbva, monto: parte, revierte: m3 });
    }
    await insertarTx(sql, p, { tipo: "Gasto", origen: bbva, monto: "280", categoriaId: otro, corrige: m3 });
    expect(await saldo(sql, "cuenta", bbva)).toBe("720.0000");
  });

  it("CP-87 caso 1: saldo inicial corregido, 12,050", async () => {
    const santander = await crearCuenta(sql, p, { nombre: "Santander A" });
    const aj1 = await ajuste(santander, "12500", true, {}, "2027-01-02");
    await insertarTx(sql, p, { tipo: "Ajuste", origen: santander, monto: "12500", revierte: aj1 });
    await insertarTx(sql, p, { tipo: "Ajuste", destino: santander, monto: "12050", corrige: aj1, fecha: "2027-01-02" });
    expect(await saldo(sql, "cuenta", santander)).toBe("12050.0000");
  });

  it("CP-87 caso 2: valor 50,800, capital 48,000 y fecha de valuación del Ajuste correcto", async () => {
    const cetes = await crearInversion(sql, p);
    const aj2 = await ajuste(cetes, "1200", true, {}, "2027-01-31");
    await insertarTx(sql, p, { tipo: "Ajuste", origen: cetes, monto: "1200", revierte: aj2, fecha: "2027-02-03" });
    await insertarTx(sql, p, { tipo: "Ajuste", destino: cetes, monto: "800", corrige: aj2, fecha: "2027-01-31" });
    const [i] = await sql<{ valor: string; capital: string; fecha: string }[]>`
      SELECT valor_actual::text AS valor, capital_invertido::text AS capital, fecha_valuacion::text AS fecha
        FROM inversion WHERE id = ${cetes}`;
    expect(i).toEqual({ valor: "50800.0000", capital: "48000.0000", fecha: "2027-01-31" });
  });

  it("CP-87 caso 3: cuadre corregido en cadena, BBVA queda 35 abajo", async () => {
    const bbva = await crearCuenta(sql, p, { nombre: "BBVA AJ3" });
    await ajuste(bbva, "2000");
    const aj3 = await ajuste(bbva, "350", false);
    await ajuste(bbva, "350", true, { transaccion_revertida_id: aj3 });
    const aj3b = await ajuste(bbva, "53", false, { transaccion_corregida_id: aj3 });
    await ajuste(bbva, "53", true, { transaccion_revertida_id: aj3b });
    await ajuste(bbva, "35", false, { transaccion_corregida_id: aj3b });
    expect(await saldo(sql, "cuenta", bbva)).toBe("1965.0000");
  });
});

describe("Solo confirmarTransaccion escribe saldos (D2)", () => {
  it("un UPDATE directo o un alta con saldo se rechazan", async () => {
    const c = await crearCuenta(sql, p);
    await rechaza(sql`UPDATE cuenta SET saldo_actual = 999 WHERE id = ${c}`, "SIFA0");
    const id = randomUUID();
    await rechaza(
      sql.begin(async (tx) => {
        await tx`INSERT INTO producto (id, perfil_id, tipo_producto, moneda, titularidad) VALUES (${id}, ${p.perfilId}, 'Cuenta', 'MXN', 'Individual')`;
        await tx`INSERT INTO cuenta (id, perfil_id, nombre, tipo_cuenta, saldo_actual) VALUES (${id}, ${p.perfilId}, 'X', 'Efectivo', 500)`;
      }),
      "SIFA0",
    );
  });

  it("el recálculo reporta una diferencia si alguien se salta la regla", async () => {
    const q = await crearPerfil(sql);
    const c = await crearCuenta(sql, q);
    await sql.begin(async (tx) => {
      await tx`SELECT set_config('sif.aplicando_saldos', 'si', true)`;
      await tx`UPDATE cuenta SET saldo_actual = 10 WHERE id = ${c}`;
    });
    const filas = await sql<{ tabla: string; diferencia: string }[]>`
      SELECT tabla, diferencia::text FROM sif.recalcular_saldos(${q.perfilId})`;
    expect(filas).toEqual([{ tabla: "cuenta", diferencia: "10.0000" }]);
  });
});

describe("Cuentas por cobrar (A-2, D6)", () => {
  it("los cobros cambian el estado; las filas de una Confirmada no cambian después", async () => {
    const c = await crearCuenta(sql, p);
    await ajuste(c, "2000");
    const [k] = await sql<{ id: string }[]>`INSERT INTO contraparte (perfil_id, nombre, tipo) VALUES (${p.perfilId}, 'Amiga', 'Persona') RETURNING id`;
    const gasto = randomUUID();
    const cxc = randomUUID();
    await sql.begin(async (tx) => {
      await tx`INSERT INTO transaccion ${tx({
        id: gasto, perfil_id: p.perfilId, estado_transaccion: "Confirmada", tipo: "Gasto", producto_origen_id: c,
        monto_real: "1000", fecha_real: "2027-01-10", categoria_id: otro, ambito: "Individual",
        responsable_miembro_id: p.a, moneda: "MXN",
      })}`;
      await tx`SELECT sif.permitir_hijas(${gasto})`;
      await tx`INSERT INTO cuenta_por_cobrar (id, perfil_id, transaccion_id, contraparte_id, monto)
               VALUES (${cxc}, ${p.perfilId}, ${gasto}, ${k!.id}, 300)`;
    });
    await rechaza(sql`UPDATE cuenta_por_cobrar SET monto = 250 WHERE id = ${cxc}`, "SIFI5");

    const cobro = (monto: string) =>
      insertarTx(sql, p, { tipo: "Ingreso", destino: c, monto, categoriaId: otro, extra: { cuenta_por_cobrar_id: cxc } });
    const estado = async () => (await sql<{ e: string }[]>`SELECT estado::text AS e FROM cuenta_por_cobrar WHERE id = ${cxc}`)[0]!.e;
    await cobro("100");
    expect(await estado()).toBe("Parcial");
    const segundo = await cobro("200");
    expect(await estado()).toBe("Cobrada");
    await insertarTx(sql, p, { tipo: "Gasto", origen: c, monto: "200", categoriaId: otro,
      extra: { cuenta_por_cobrar_id: cxc, transaccion_revertida_id: segundo } });
    expect(await estado()).toBe("Parcial");
  });
});
