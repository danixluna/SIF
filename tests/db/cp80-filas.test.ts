/**
 * CP-80 · Pruebas por FK (SIF_Escenarios_Prueba_v0.8, sección 12) [X-02, X-04, OBS-03].
 * "Dado: perfiles P1 y P2, cada uno con un registro de cada tabla." Para cada fila de la tabla del escenario:
 * insertar en P1 un registro que apunte a uno de P2 se rechaza, y una consulta de P1 no devuelve nada de P2.
 *
 * Cada caso lleva su control: la misma fila, apuntando al registro de P1, sí se acepta. Así el rechazo solo
 * puede venir del perfil. Todo corre en transacciones que se deshacen, sobre los mismos dos mundos.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { conectar, rechaza, type Sql } from "./ayudantes";
import { crearMundo, FILAS, filaReversion, insertar, type Fila, type Ids, type Mundo } from "./mundo";

interface Caso {
  tabla: string;
  columna: string;
  destino: string;
  /** Registro al que apunta la columna. */
  ref: keyof Ids;
  /** Otros valores que necesita la fila para que la columna se pueda usar (p. ej. tipo Ingreso con nómina). */
  con?: (m: Ids) => Fila;
  /** SQLSTATE cuando un trigger rechaza antes de llegar a la FK. Sin él, rechaza la FK (23503). */
  trigger?: string;
}

const caso = (tabla: string, columna: string, destino: string, ref: keyof Ids, mas: Pick<Caso, "con" | "trigger"> = {}): Caso => ({
  tabla, columna, destino, ref, ...mas,
});

const ingreso = (m: Ids): Fila => ({ tipo: "Ingreso", producto_origen_id: null, producto_destino_id: m.cuenta, categoria_id: m.catIngreso });
const transferencia = (m: Ids): Fila => ({
  tipo: "Transferencia", producto_destino_id: m.inversion, categoria_id: m.catTransferencia, ambito: null, responsable_miembro_id: null,
});

// Lista cerrada, en el orden de la tabla del escenario. La primera prueba la compara con el catálogo:
// una FK compuesta nueva falla hasta que se agregue su caso aquí (y su fila en el escenario).
const CASOS: Caso[] = [
  caso("cuenta", "id", "producto", "cuentaLibre"),
  caso("apartado", "id", "producto", "apartadoLibre"),
  caso("inversion", "id", "producto", "inversionLibre"),
  caso("deuda", "id", "producto", "deudaLibre"),
  caso("apartado", "cuenta_padre_id", "cuenta", "cuenta"),
  caso("deuda", "contraparte_id", "contraparte", "contraparte"),
  caso("categoria", "categoria_padre_id", "categoria", "catGasto"),
  caso("producto_titular", "producto_id", "producto", "cuenta"),
  caso("producto_titular", "miembro_id", "miembro", "miembroLibre"),
  caso("tarjeta", "producto_id", "producto", "cuenta", { trigger: "SIFP5" }),
  caso("tarjeta", "titular_miembro_id", "miembro", "miembro"),
  caso("estado_cuenta_tarjeta", "deuda_id", "deuda", "deuda", { trigger: "SIFP6" }),
  caso("aviso_estado_cuenta", "estado_cuenta_tarjeta_id", "estado_cuenta_tarjeta", "estadoCuenta"),
  caso("compra_meses", "deuda_id", "deuda", "deuda", { trigger: "SIFQ1" }),
  caso("compra_meses", "transaccion_id", "transaccion", "gastoTarjeta", { trigger: "SIFQ1" }),
  caso("compra_meses_mensualidad", "compra_meses_id", "compra_meses", "compraMeses"),
  caso("servicio", "proveedor_id", "contraparte", "contraparte"),
  caso("servicio", "producto_id", "producto", "cuenta"),
  caso("servicio", "categoria_id", "categoria", "catGasto"),
  caso("servicio", "miembro_predeterminado_id", "miembro", "miembro"),
  caso("gasto_estimado_dependiente", "dependiente_id", "dependiente", "dependiente"),
  caso("gasto_estimado_dependiente", "categoria_id", "categoria", "catGasto"),
  caso("nomina", "miembro_id", "miembro", "miembro"),
  caso("nomina", "empleador_id", "contraparte", "contraparte"),
  caso("nomina", "cuenta_deposito_id", "cuenta", "cuenta"),
  caso("recibo_nomina", "nomina_id", "nomina", "nomina"),
  caso("recibo_nomina_concepto", "recibo_nomina_id", "recibo_nomina", "recibo"),
  caso("meta_financiera", "miembro_id", "miembro", "miembro"),
  caso("meta_financiera", "destino_producto_id", "producto", "cuenta"),
  caso("meta_financiera", "origen_producto_id", "producto", "cuenta"),
  caso("concepto_presupuestal", "presupuesto_id", "presupuesto", "presupuesto"),
  caso("concepto_presupuestal", "categoria_id", "categoria", "catGasto"),
  caso("concepto_presupuestal", "miembro_id", "miembro", "miembro"),
  caso("concepto_presupuestal", "meta_financiera_id", "meta_financiera", "meta", { con: () => ({ tipo: "AhorroProgramado" }) }),
  caso("concepto_presupuestal", "servicio_id", "servicio", "servicio", { con: () => ({ tipo: "Servicio" }) }),
  caso("concepto_presupuestal", "deuda_id", "deuda", "deuda", { con: () => ({ tipo: "Deuda", modalidad_deuda: "PagoObjetivo" }) }),
  caso("concepto_presupuestal", "producto_id", "producto", "cuenta"),
  caso("concepto_presupuestal", "destino_producto_id", "producto", "cuenta", { con: () => ({ tipo: "AhorroProgramado" }) }),
  caso("transaccion", "producto_origen_id", "producto", "cuenta"),
  caso("transaccion", "producto_destino_id", "producto", "cuenta", { con: ingreso }),
  caso("transaccion", "categoria_id", "categoria", "catGasto"),
  caso("transaccion", "tarjeta_id", "tarjeta", "tarjeta"),
  caso("transaccion", "contraparte_id", "contraparte", "contraparte"),
  caso("transaccion", "responsable_miembro_id", "miembro", "miembro"),
  caso("transaccion", "concepto_presupuestal_id", "concepto_presupuestal", "concepto"),
  caso("transaccion", "meta_financiera_id", "meta_financiera", "meta", { con: (m) => ({ ...ingreso(m), sentido_meta: "Aportacion" }) }),
  caso("transaccion", "servicio_id", "servicio", "servicio"),
  caso("transaccion", "dependiente_id", "dependiente", "dependiente"),
  caso("transaccion", "nomina_id", "nomina", "nomina", { con: ingreso }),
  caso("transaccion", "recibo_nomina_id", "recibo_nomina", "recibo", {
    con: (m) => ({ ...ingreso(m), nomina_id: m.nomina }), trigger: "SIFT5",
  }),
  caso("transaccion", "cuenta_por_cobrar_id", "cuenta_por_cobrar", "cuentaPorCobrar", { con: ingreso }),
  caso("transaccion", "corte_liquidacion_id", "corte_liquidacion", "corte", { con: transferencia }),
  caso("transaccion", "corte_asignado_id", "corte_liquidacion", "corte"),
  caso("transaccion", "transaccion_revertida_id", "transaccion", "gasto", {
    con: (m) => ({
      ...filaReversion(m), fecha_esperada: null, monto_esperado: null, producto_origen_id: null, categoria_id: null,
      ambito: null, responsable_miembro_id: null,
    }),
  }),
  caso("transaccion", "transaccion_corregida_id", "transaccion", "gastoRevertido", { trigger: "SIFC1" }),
  caso("transaccion_etiqueta", "transaccion_id", "transaccion", "planeada"),
  caso("transaccion_etiqueta", "etiqueta_id", "etiqueta", "etiquetaLibre"),
  caso("adjunto", "transaccion_id", "transaccion", "planeada"),
  caso("regla_reparto_miembro", "regla_reparto_id", "regla_reparto", "regla"),
  caso("regla_reparto_miembro", "miembro_id", "miembro", "miembroLibre"),
  caso("transaccion_reparto", "transaccion_id", "transaccion", "planeada"),
  caso("transaccion_reparto", "miembro_id", "miembro", "miembroLibre"),
  caso("cuenta_por_cobrar", "transaccion_id", "transaccion", "planeada"),
  caso("cuenta_por_cobrar", "contraparte_id", "contraparte", "contraparte"),
  caso("cuenta_por_cobrar_ajuste", "cuenta_por_cobrar_id", "cuenta_por_cobrar", "cuentaPorCobrar", { trigger: "SIFX2" }),
  caso("cuenta_por_cobrar_ajuste", "transaccion_reversion_id", "transaccion", "reversion", { trigger: "SIFX2" }),
  caso("corte_liquidacion_miembro", "corte_liquidacion_id", "corte_liquidacion", "corte"),
  caso("corte_liquidacion_miembro", "miembro_id", "miembro", "miembroLibre"),
  caso("corte_obligacion", "corte_liquidacion_id", "corte_liquidacion", "corte"),
  caso("corte_obligacion", "deudor_miembro_id", "miembro", "miembro"),
  caso("corte_obligacion", "acreedor_miembro_id", "miembro", "miembroLibre"),
  caso("corte_obligacion", "transaccion_id", "transaccion", "planeada"),
  ...(["miembro", "cuenta", "apartado", "inversion", "deuda", "meta_financiera"] as const).flatMap((d) => [
    caso(`snapshot_${d}_detalle`, "snapshot_id", "snapshot_financiero", "snapshotLibre"),
    caso(`snapshot_${d}_detalle`, `${d}_id`, d, d === "meta_financiera" ? "meta" : d),
  ]),
];

const TABLAS = [...Object.keys(FILAS), "bitacora_cambio"];

// En estas tablas un trigger BEFORE busca el registro padre con la sesión de P1, no lo ve y rechaza antes que la RLS.
const ALTA_AJENA: Record<string, string> = { tarjeta: "SIFP5", estado_cuenta_tarjeta: "SIFP6", compra_meses: "SIFQ1" };

let sql: Sql;
let p1: Mundo;
let p2: Mundo;
beforeAll(async () => {
  sql = conectar();
  p1 = await crearMundo(sql);
  p2 = await crearMundo(sql);
});
afterAll(() => sql.end());

/** Corre `fn` en una transacción que siempre se deshace; si `fn` falla, el error sale tal cual. */
async function deshacer<T>(fn: (tx: Sql) => Promise<T>): Promise<T> {
  const fin = Symbol("deshacer");
  let resultado: T;
  try {
    await sql.begin(async (tx) => {
      resultado = await fn(tx as unknown as Sql);
      throw fin;
    });
  } catch (e) {
    if (e !== fin) throw e;
  }
  return resultado!;
}

/** Lo mismo con la sesión de la persona (rol authenticated y el sub de su JWT), como una petición real. */
const comoUsuario = <T>(m: Mundo, fn: (tx: Sql) => Promise<T>, antes?: (tx: Sql) => Promise<unknown>) =>
  deshacer(async (tx) => {
    await antes?.(tx); // preparación con permisos de dueño
    await tx`SELECT set_config('request.jwt.claims', ${JSON.stringify({ sub: m.p.usuarioId, role: "authenticated" })}, true)`;
    await tx`SET LOCAL ROLE authenticated`;
    return fn(tx);
  });

/** Nombre de la FK compuesta que sale de tabla.columna. */
async function nombreFk(tabla: string, columna: string): Promise<string> {
  const filas = await sql<{ nombre: string }[]>`
    SELECT con.conname AS nombre FROM pg_constraint con
      JOIN pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = ANY (con.conkey)
     WHERE con.contype = 'f' AND con.conrelid = ${`public.${tabla}`}::regclass AND a.attname = ${columna}
       AND cardinality(con.conkey) > 1`;
  expect(filas).toHaveLength(1);
  return filas[0]!.nombre;
}

const restriccion = (e: unknown) => (e as { constraint_name?: string }).constraint_name;

describe("CP-80 · la tabla del escenario está completa", () => {
  it("hay un caso por cada FK compuesta del esquema, y ninguno de más", async () => {
    const fks = await sql<{ fk: string }[]>`
      SELECT src.relname || '.' || a.attname || '→' || dst.relname AS fk
        FROM pg_constraint con
        JOIN pg_class src ON src.oid = con.conrelid
        JOIN pg_class dst ON dst.oid = con.confrelid
        JOIN pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = ANY (con.conkey)
       WHERE con.contype = 'f' AND src.relnamespace = 'public'::regnamespace AND cardinality(con.conkey) > 1
         AND a.attname NOT IN ('perfil_id', 'tipo_producto')`;
    expect(CASOS.map((c) => `${c.tabla}.${c.columna}→${c.destino}`).sort()).toEqual(fks.map((f) => f.fk).sort());
  });

  it("los dos perfiles tienen al menos un registro en cada tabla con perfil_id", async () => {
    const tablas = await sql<{ tabla: string }[]>`
      SELECT c.table_name AS tabla FROM information_schema.columns c
        JOIN information_schema.tables t USING (table_schema, table_name)
       WHERE c.table_schema = 'public' AND c.column_name = 'perfil_id' AND t.table_type = 'BASE TABLE'`;
    expect([...TABLAS].sort()).toEqual(tablas.map((t) => t.tabla).sort());
    for (const tabla of TABLAS) {
      const [n] = await sql<{ n: number }[]>`
        SELECT count(DISTINCT perfil_id)::int AS n FROM ${sql(tabla)} WHERE perfil_id IN (${p1.ids.perfil}, ${p2.ids.perfil})`;
      expect(n!.n, tabla).toBe(2);
    }
  });
});

describe("CP-80 · un registro de P1 no puede apuntar a uno de P2", () => {
  it.each(CASOS)("$tabla.$columna → $destino", async (c) => {
    const fila = (ref: string): Fila => ({ ...FILAS[c.tabla]!(p1.ids), ...c.con?.(p1.ids), [c.columna]: ref });

    // Control: apuntando al registro de P1 se acepta.
    await deshacer((tx) => insertar(tx, c.tabla, fila(p1.ids[c.ref])));

    // La misma fila, apuntando al registro de P2, se rechaza.
    const ajena = fila(p2.ids[c.ref]);
    const fk = await nombreFk(c.tabla, c.columna);
    const error = await rechaza(deshacer((tx) => insertar(tx, c.tabla, ajena)), c.trigger ?? "23503");
    if (!c.trigger) {
      expect(restriccion(error)).toBe(fk);
      return;
    }
    // Un trigger rechaza antes: sin los triggers, la FK compuesta también lo rechaza por su cuenta.
    const sinTriggers = await rechaza(
      deshacer(async (tx) => {
        await tx`ALTER TABLE ${tx(c.tabla)} DISABLE TRIGGER USER`;
        await insertar(tx, c.tabla, ajena);
      }),
      "23503",
    );
    expect(restriccion(sinTriggers)).toBe(fk);
  });

  const SUBTIPOS = ["cuenta", "apartado", "inversion", "deuda"] as const;
  it.each(SUBTIPOS.flatMap((tabla) => SUBTIPOS.filter((t) => t !== tabla).map((otro) => ({ tabla, otro }))))(
    "$tabla sobre un producto de tipo $otro del mismo perfil se rechaza",
    async ({ tabla, otro }) => {
      const fila = { ...FILAS[tabla]!(p1.ids), id: p1.ids[`${otro}Libre`] };
      const error = await rechaza(deshacer((tx) => insertar(tx, tabla, fila)), "23503");
      expect(restriccion(error)).toBe(await nombreFk(tabla, "id"));
    },
  );
});

describe("CP-80 · la sesión de P1 no ve ni modifica nada de P2", () => {
  it.each(TABLAS)("%s: una consulta de P1 solo devuelve lo de P1", async (tabla) => {
    const perfiles = await comoUsuario(p1, (tx) => tx<{ perfil_id: string }[]>`SELECT DISTINCT perfil_id FROM ${tx(tabla)}`);
    expect(perfiles.map((f) => f.perfil_id)).toEqual([p1.ids.perfil]);
  });

  it.each(Object.keys(FILAS))("%s: P1 no cambia, borra ni da de alta registros de P2", async (tabla) => {
    const cambio = await comoUsuario(p1, (tx) => tx`UPDATE ${tx(tabla)} SET perfil_id = perfil_id WHERE perfil_id = ${p2.ids.perfil}`);
    expect(cambio.count).toBe(0);
    const borrado = await comoUsuario(p1, (tx) => tx`DELETE FROM ${tx(tabla)} WHERE perfil_id = ${p2.ids.perfil}`);
    expect(borrado.count).toBe(0);

    // La fila es válida: la sesión de P2 sí la inserta. La de P1 no puede.
    const fila = FILAS[tabla]!(p2.ids);
    await comoUsuario(p2, (tx) => insertar(tx, tabla, fila));
    await rechaza(comoUsuario(p1, (tx) => insertar(tx, tabla, fila)), ALTA_AJENA[tabla] ?? "42501");
    if (ALTA_AJENA[tabla]) {
      // Sin ese trigger, la RLS también la rechaza por su cuenta.
      await rechaza(
        comoUsuario(p1, (tx) => insertar(tx, tabla, fila), (tx) => tx`ALTER TABLE ${tx(tabla)} DISABLE TRIGGER USER`),
        "42501",
      );
    }
  });

  it("la bitácora no se escribe desde la sesión, ni la propia ni la ajena", async () => {
    await rechaza(comoUsuario(p1, (tx) => tx`UPDATE bitacora_cambio SET entidad = 'x'`), "42501");
    await rechaza(comoUsuario(p1, (tx) => tx`DELETE FROM bitacora_cambio`), "42501");
    await rechaza(
      comoUsuario(p1, (tx) => insertar(tx, "bitacora_cambio", {
        perfil_id: p2.ids.perfil, entidad: "x", registro_id: "x", accion: "Alta", usuario_id: p1.p.usuarioId,
      })),
      "42501",
    );
  });

  it("perfil_financiero y usuario: solo los propios", async () => {
    const perfiles = await comoUsuario(p1, (tx) => tx<{ id: string }[]>`SELECT id FROM perfil_financiero`);
    expect(perfiles.map((f) => f.id)).toEqual([p1.ids.perfil]);
    const usuarios = await comoUsuario(p1, (tx) => tx<{ id: string }[]>`SELECT id FROM usuario`);
    expect(usuarios.map((f) => f.id)).toEqual([p1.p.usuarioId]);
    const cambioPerfil = await comoUsuario(p1, (tx) => tx`UPDATE perfil_financiero SET nombre = 'X' WHERE id = ${p2.ids.perfil}`);
    expect(cambioPerfil.count).toBe(0);
    const cambioUsuario = await comoUsuario(p1, (tx) => tx`UPDATE usuario SET nombre_usuario = 'X' WHERE id = ${p2.p.usuarioId}`);
    expect(cambioUsuario.count).toBe(0);
  });

  it("vw_cuenta_saldo_disponible respeta el perfil de la sesión", async () => {
    const filas = await comoUsuario(p1, (tx) => tx<{ perfil_id: string }[]>`SELECT DISTINCT perfil_id FROM vw_cuenta_saldo_disponible`);
    expect(filas.map((f) => f.perfil_id)).toEqual([p1.ids.perfil]);
  });

  it("confirmar_planeada y recalcular_saldos no alcanzan el perfil de P2", async () => {
    await rechaza(
      comoUsuario(p1, (tx) => tx`SELECT sif.confirmar_planeada(${p2.ids.perfil}, ${p2.ids.planeada}, '2027-01-20'::date, 100)`),
      "SIFA3",
    );
    const filas = await comoUsuario(p1, (tx) => tx`SELECT * FROM sif.recalcular_saldos(${p2.ids.perfil})`);
    expect(filas).toHaveLength(0);
  });
});
