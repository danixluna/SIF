/**
 * Estado de cuenta de una tarjeta de crédito (EP-4 HU-09 a HU-11). Los cálculos viven en la base (0017); aquí se piden, se
 * confirman y se leen. No hay un proceso diario: se ponen al día al abrir la app, las veces que haga falta (CP-72).
 */
import { and, eq, sql } from "drizzle-orm";
import { deuda, estadoCuentaTarjeta } from "@/db/generado/schema";
import type { Db } from "@/db/tipos";
import { aEntero, leerMonto, type Moneda } from "@/lib/dinero";
import { ErrorSif } from "@/lib/errores";
import { esUuid } from "@/lib/texto";
import type { Situacion } from "./catalogos";

/** Crea los estados de cuenta de los cortes que ya pasaron y los avisos que tocan hoy. */
export async function ponerAlDia(db: Db, perfilId: string, hoy: string): Promise<void> {
  if ((await db.$count(deuda, and(eq(deuda.perfilId, perfilId), eq(deuda.tipo, "TarjetaCredito")))) === 0) return;
  await db.execute(sql`SELECT sif.generar_estados_cuenta(${perfilId}::uuid, ${hoy}::date)`);
  await db.execute(sql`SELECT sif.generar_avisos_estado_cuenta(${perfilId}::uuid, ${hoy}::date)`);
}

export interface EstadoCuenta {
  id: string;
  deudaId: string;
  inicio: string;
  corte: string;
  limite: string;
  estado: "Estimado" | "Confirmado";
  saldo: string;
  intereses: string;
  sugerido: string;
  minimo: string;
  sinIntereses: string | null;
  /** Con compras a meses: lo que SIF calcula para no generar intereses, sin lo que aún no vence (T-1). */
  sinInteresesEstimado: string | null;
  /** Las mensualidades de este corte y las de cortes siguientes. */
  mensualidades: string;
  porVencer: string;
  saldoBanco: string | null;
  pagado: string;
  faltaMinimo: string;
  situacion: Situacion;
  /** Lo que SIF calcula hoy para ese corte; en uno Confirmado puede ya no ser `saldo`. */
  saldoHoy: string;
}

/** Del más reciente al más antiguo. */
export async function estadosDeCuenta(db: Db, perfilId: string, deudaId: string, hoy: string): Promise<EstadoCuenta[]> {
  const filas = await db.execute(sql`
    SELECT e.id::text, e.deuda_id::text AS "deudaId", e.fecha_inicio_periodo::text AS inicio, e.fecha_corte::text AS corte, e.fecha_limite_pago::text AS limite, e.estado,
           e.saldo_al_corte::text AS saldo, e.intereses_periodo::text AS intereses, e.pago_minimo_sugerido::text AS sugerido, e.pago_minimo::text AS minimo,
           e.pago_no_generar_intereses::text AS "sinIntereses",
           CASE WHEN e.meses_por_vencer > 0 THEN greatest(e.saldo_al_corte - e.meses_por_vencer, 0)::text END AS "sinInteresesEstimado",
           e.mensualidades_periodo::text AS mensualidades, e.meses_por_vencer::text AS "porVencer", e.saldo_banco_al_corte::text AS "saldoBanco", v.pagado::text, v.falta_minimo::text AS "faltaMinimo",
           sif.situacion_estado_cuenta(e.pago_minimo, e.pago_no_generar_intereses, v.pagado, e.fecha_limite_pago, ${hoy}::date) AS situacion,
           sif.saldo_corregido_al(e.perfil_id, e.deuda_id, e.fecha_corte)::text AS "saldoHoy"
      FROM estado_cuenta_tarjeta e
      JOIN vw_estado_cuenta_tarjeta_pago v ON v.perfil_id = e.perfil_id AND v.estado_cuenta_tarjeta_id = e.id
     WHERE e.perfil_id = ${perfilId} AND e.deuda_id = ${deudaId}::uuid
     ORDER BY e.fecha_corte DESC`);
  return [...(filas as unknown as EstadoCuenta[])];
}

export interface DatosBanco {
  minimo: string;
  sinIntereses?: string;
  saldoBanco?: string;
}

/** HU-10: no mueve dinero, y se puede corregir las veces que haga falta. */
export async function confirmarEstadoCuenta(db: Db, perfilId: string, id: string, datos: DatosBanco): Promise<void> {
  const suyo = and(eq(estadoCuentaTarjeta.perfilId, perfilId), eq(estadoCuentaTarjeta.id, id));
  const [e] = esUuid(id) ? await db.select({ estado: estadoCuentaTarjeta.estado }).from(estadoCuentaTarjeta).where(suyo).for("update") : [];
  if (!e) throw new ErrorSif("Ese estado de cuenta no existe en tu perfil.");
  const opcional = (valor: string | undefined, campo: string, negativo = false) => (valor?.trim() ? leerMonto(valor, campo, { negativo }) : null);
  const pagoMinimo = leerMonto(datos.minimo, "el pago mínimo");
  const pagoNoGenerarIntereses = opcional(datos.sinIntereses, "el pago para no generar intereses");
  if (pagoNoGenerarIntereses && aEntero(pagoNoGenerarIntereses) < aEntero(pagoMinimo)) throw new ErrorSif("El pago para no generar intereses no puede ser menor que el pago mínimo.");
  await db
    .update(estadoCuentaTarjeta)
    .set({ estado: "Confirmado", fechaConfirmacion: sql`now()`, pagoMinimo, pagoNoGenerarIntereses, saldoBancoAlCorte: opcional(datos.saldoBanco, "el saldo del banco", true) })
    .where(suyo);
}

export interface Aviso {
  deudaId: string;
  nombre: string;
  moneda: Moneda;
  limite: string;
  falta: string;
  /** Se deshizo un pago que ya lo cubría. */
  reaviso: boolean;
}

/** HU-11: lo avisado del último estado de cuenta de cada tarjeta, mientras siga sin cubrirse. */
export async function avisosVigentes(db: Db, perfilId: string): Promise<Aviso[]> {
  const filas = await db.execute(sql`
    SELECT d.id::text AS "deudaId", d.nombre, p.moneda, e.fecha_limite_pago::text AS limite, v.falta_minimo::text AS falta,
           (SELECT (array_agg(a.tipo_aviso ORDER BY a.fecha_envio DESC))[1] = 'Reaviso' FROM aviso_estado_cuenta a WHERE a.perfil_id = e.perfil_id AND a.estado_cuenta_tarjeta_id = e.id) AS reaviso
      FROM estado_cuenta_tarjeta e
      JOIN vw_estado_cuenta_tarjeta_pago v ON v.perfil_id = e.perfil_id AND v.estado_cuenta_tarjeta_id = e.id
      JOIN deuda d    ON d.perfil_id = e.perfil_id AND d.id = e.deuda_id
      JOIN producto p ON p.perfil_id = e.perfil_id AND p.id = e.deuda_id
     WHERE e.perfil_id = ${perfilId} AND v.falta_minimo > 0 AND p.estado <> 'Inactivo'
       AND EXISTS (SELECT 1 FROM aviso_estado_cuenta a WHERE a.perfil_id = e.perfil_id AND a.estado_cuenta_tarjeta_id = e.id)
       AND NOT EXISTS (SELECT 1 FROM estado_cuenta_tarjeta z WHERE z.perfil_id = e.perfil_id AND z.deuda_id = e.deuda_id AND z.fecha_corte > e.fecha_corte)
     ORDER BY e.fecha_limite_pago, d.nombre`);
  return [...(filas as unknown as Aviso[])];
}
