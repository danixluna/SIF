/**
 * CP-80 · Aislamiento en todas las FK compuestas (SIF_Escenarios_Prueba_v0.8, sección 12) [X-02, X-04, OBS-03].
 * Prueba general sobre el catálogo de la base de datos, sin filtrar antes por las tablas con perfil_id.
 * Las excepciones son una lista cerrada: una tabla nueva sin perfil_id, o una FK simple nueva,
 * hace fallar la prueba hasta que alguien la revise y la agregue aquí.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { conectar, crearCuenta, crearPerfil, insertarTx, rechaza, type Perfil, type Sql } from "./ayudantes";

const TABLAS_SIN_PERFIL = ["institucion_financiera", "perfil_financiero", "usuario"];

// FK simples permitidas desde una tabla con perfil_id (tabla.columna → tabla destino).
const FK_SIMPLES_PERMITIDAS = new Set([
  "*.perfil_id→perfil_financiero",
  "cuenta.institucion_financiera_id→institucion_financiera",
  "inversion.institucion_financiera_id→institucion_financiera",
  "bitacora_cambio.usuario_id→usuario",
]);

let sql: Sql;
beforeAll(() => {
  sql = conectar();
});
afterAll(() => sql.end());

interface Fk {
  nombre: string;
  tabla: string;
  destino: string;
  columnas: string[];
  columnas_destino: string[];
}

async function tablasConPerfil(): Promise<Set<string>> {
  const filas = await sql<{ tabla: string }[]>`
    SELECT c.table_name AS tabla FROM information_schema.columns c
     WHERE c.table_schema = 'public' AND c.column_name = 'perfil_id'`;
  return new Set(filas.map((f) => f.tabla));
}

describe("CP-80 · prueba general sobre el catálogo", () => {
  it("1. toda tabla tiene perfil_id, salvo la lista cerrada", async () => {
    const tablas = await sql<{ tabla: string }[]>`
      SELECT table_name AS tabla FROM information_schema.tables
       WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY 1`;
    const conPerfil = await tablasConPerfil();
    const sinPerfil = tablas.map((t) => t.tabla).filter((t) => !conPerfil.has(t));
    expect(sinPerfil.sort()).toEqual(TABLAS_SIN_PERFIL);
  });

  it("2 y 3. toda FK entre tablas con perfil_id es compuesta con perfil_id en ambos lados", async () => {
    const fks = await sql<Fk[]>`
      SELECT con.conname AS nombre,
             src.relname AS tabla,
             dst.relname AS destino,
             array(SELECT a.attname FROM unnest(con.conkey) WITH ORDINALITY k(n, i)
                     JOIN pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = k.n ORDER BY k.i)::text[] AS columnas,
             array(SELECT a.attname FROM unnest(con.confkey) WITH ORDINALITY k(n, i)
                     JOIN pg_attribute a ON a.attrelid = con.confrelid AND a.attnum = k.n ORDER BY k.i)::text[] AS columnas_destino
        FROM pg_constraint con
        JOIN pg_class src ON src.oid = con.conrelid
        JOIN pg_namespace ns ON ns.oid = src.relnamespace
        JOIN pg_class dst ON dst.oid = con.confrelid
        JOIN pg_namespace nd ON nd.oid = dst.relnamespace
       WHERE con.contype = 'f' AND ns.nspname = 'public' AND nd.nspname = 'public'
       ORDER BY 2, 1`;
    expect(fks.length).toBeGreaterThan(100);
    const conPerfil = await tablasConPerfil();
    const problemas: string[] = [];
    for (const fk of fks) {
      const origenTiene = conPerfil.has(fk.tabla);
      const destinoTiene = conPerfil.has(fk.destino);
      // Regla 3: una FK cuyo destino tiene perfil_id sale de una tabla que no lo tiene.
      if (destinoTiene && !origenTiene) {
        problemas.push(`${fk.nombre}: ${fk.tabla} no tiene perfil_id y apunta a ${fk.destino}`);
        continue;
      }
      if (!origenTiene) continue;
      const compuesta =
        fk.columnas.length > 1 &&
        fk.columnas.indexOf("perfil_id") >= 0 &&
        fk.columnas.indexOf("perfil_id") === fk.columnas_destino.indexOf("perfil_id");
      if (compuesta) continue;
      // Regla 2: FK simple desde una tabla con perfil_id: solo las de la lista cerrada.
      const clave =
        fk.columnas[0] === "perfil_id" && fk.destino === "perfil_financiero"
          ? "*.perfil_id→perfil_financiero"
          : `${fk.tabla}.${fk.columnas.join(",")}→${fk.destino}`;
      if (!FK_SIMPLES_PERMITIDAS.has(clave)) problemas.push(`${fk.nombre}: FK simple no permitida ${clave}`);
    }
    expect(problemas).toEqual([]);
  });

  it("toda tabla con perfil_id tiene seguridad por fila y bitácora", async () => {
    const filas = await sql<{ tabla: string; rls: boolean; politicas: number; bitacora: boolean }[]>`
      SELECT c.relname AS tabla, c.relrowsecurity AS rls,
             (SELECT count(*)::int FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = c.relname) AS politicas,
             EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = c.oid AND t.tgname = 'trg_bitacora') AS bitacora
        FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relkind = 'r'
         AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'perfil_id')`;
    const sinRls = filas.filter((f) => !f.rls || f.politicas === 0).map((f) => f.tabla);
    const sinBitacora = filas.filter((f) => !f.bitacora && f.tabla !== "bitacora_cambio").map((f) => f.tabla);
    expect(sinRls).toEqual([]);
    expect(sinBitacora).toEqual([]);
  });
});

describe("CP-80 · pruebas por FK (muestra de la tabla del escenario)", () => {
  let p1: Perfil;
  let p2: Perfil;
  let cuentaP1: string;
  let cuentaP2: string;

  beforeAll(async () => {
    p1 = await crearPerfil(sql);
    p2 = await crearPerfil(sql);
    cuentaP1 = await crearCuenta(sql, p1);
    cuentaP2 = await crearCuenta(sql, p2);
  });

  it("Transaccion → Producto de otro perfil se rechaza", async () => {
    await rechaza(
      insertarTx(sql, p1, { tipo: "Gasto", origen: cuentaP2, monto: "100", categoriaId: await p1.categoria("Alimentación") }),
      "23503",
    );
  });

  it("Transaccion → Categoria de otro perfil se rechaza", async () => {
    await rechaza(
      insertarTx(sql, p1, { tipo: "Gasto", origen: cuentaP1, monto: "100", categoriaId: await p2.categoria("Alimentación") }),
      "23503",
    );
  });

  it("Deuda sobre un producto de tipo Cuenta se rechaza (FK con el tipo)", async () => {
    const contraparte = randomUUID();
    await sql`INSERT INTO contraparte (id, perfil_id, nombre, tipo) VALUES (${contraparte}, ${p1.perfilId}, 'Banco', 'Empresa')`;
    await rechaza(
      sql`INSERT INTO deuda (id, perfil_id, tipo_producto, contraparte_id, nombre, tipo, monto_original)
          VALUES (${cuentaP1}, ${p1.perfilId}, 'Deuda', ${contraparte}, 'X', 'CreditoPersonal', 1000)`,
      "23503",
    );
  });

  it("Apartado con cuenta padre de otro perfil se rechaza", async () => {
    const id = randomUUID();
    await rechaza(
      sql.begin(async (tx) => {
        await tx`INSERT INTO producto (id, perfil_id, tipo_producto, moneda, titularidad)
                 VALUES (${id}, ${p1.perfilId}, 'Apartado', 'MXN', 'Individual')`;
        await tx`INSERT INTO apartado (id, perfil_id, cuenta_padre_id, nombre) VALUES (${id}, ${p1.perfilId}, ${cuentaP2}, 'Viaje')`;
      }),
      "23503",
    );
  });

  it("Categoria con categoría padre de otro perfil se rechaza", async () => {
    await rechaza(
      sql`INSERT INTO categoria (perfil_id, nombre, categoria_padre_id, aplica_gasto)
          VALUES (${p1.perfilId}, 'Gasolina', ${await p2.categoria("Transporte")}, true)`,
      "23503",
    );
  });

  it("ProductoTitular con miembro de otro perfil se rechaza", async () => {
    await rechaza(
      sql`INSERT INTO producto_titular (producto_id, miembro_id, perfil_id, porcentaje)
          VALUES (${cuentaP1}, ${p2.b}, ${p1.perfilId}, 100)`,
      "23503",
    );
  });

  it("una consulta de P1 no devuelve nada de P2 (por FK compuesta, sin depender de RLS)", async () => {
    const filas = await sql`
      SELECT 1 FROM producto_titular pt JOIN producto p ON p.perfil_id = pt.perfil_id AND p.id = pt.producto_id
       WHERE pt.perfil_id = ${p1.perfilId} AND p.perfil_id = ${p2.perfilId}`;
    expect(filas.length).toBe(0);
  });
});
