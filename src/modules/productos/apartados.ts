/**
 * Apartados (EP-3 HU-05 y HU-06, D3): dinero reservado dentro de una cuenta. Reservar o liberar es una Transferencia
 * entre la cuenta y su apartado; el saldo de la cuenta no cambia, solo su disponible.
 */
import { and, eq, sql } from "drizzle-orm";
import { apartado, categoria, producto } from "@/db/generado/schema";
import type { Db } from "@/db/tipos";
import { esCero, formatearMonto, leerMonto } from "@/lib/dinero";
import { ErrorSif } from "@/lib/errores";
import { exigirFechaPasada } from "@/lib/fechas";
import { obligatorio } from "@/lib/texto";
import { registrarTransaccion } from "@/modules/transacciones/confirmarTransaccion";
import { obtenerProducto } from "./cuentas";

/** HU-05: hereda moneda y titularidad de su cuenta. */
export async function crearApartado(db: Db, perfilId: string, cuentaId: string, datos: { nombre: string; monto: string }, hoy: string): Promise<string> {
  const padre = await obtenerProducto(db, perfilId, cuentaId, ["Cuenta"]);
  if (padre.estado !== "Activo") throw new ErrorSif("La cuenta está inactiva. Reactívala antes de agregarle apartados.");
  const nombre = obligatorio(datos.nombre, "el nombre del apartado", 60);
  const monto = leerMonto(datos.monto.trim() || "0", "el monto inicial");
  const [p] = await db
    .insert(producto)
    .values({ perfilId, tipoProducto: "Apartado", moneda: padre.moneda, titularidad: padre.titularidad })
    .returning({ id: producto.id });
  await db.insert(apartado).values({ id: p!.id, perfilId, cuentaPadreId: cuentaId, nombre });
  if (!esCero(monto)) await moverDinero(db, perfilId, cuentaId, { origenId: cuentaId, destinoId: p!.id, monto, fecha: hoy }, hoy);
  return p!.id;
}

export async function renombrarApartado(db: Db, perfilId: string, id: string, nombre: string): Promise<void> {
  await obtenerProducto(db, perfilId, id, ["Apartado"]);
  await db.update(apartado).set({ nombre: obligatorio(nombre, "el nombre del apartado", 60) }).where(and(eq(apartado.perfilId, perfilId), eq(apartado.id, id)));
}

/** HU-06: entre una cuenta y sus apartados, o entre dos apartados de la misma cuenta. */
export async function moverDinero(
  db: Db,
  perfilId: string,
  cuentaId: string,
  datos: { origenId: string; destinoId: string; monto: string; fecha: string },
  hoy: string,
): Promise<void> {
  const { moneda } = await obtenerProducto(db, perfilId, cuentaId, ["Cuenta"]); // el bloqueo ordena dos movimientos simultáneos
  const monto = leerMonto(datos.monto, "el monto");
  if (esCero(monto)) throw new ErrorSif("El monto debe ser mayor que 0.");
  if (datos.origenId === datos.destinoId) throw new ErrorSif("Elige dos lugares distintos.");
  const fechaReal = exigirFechaPasada(datos.fecha, hoy);

  const lugares = (await db.execute(sql`
    SELECT s.producto_id::text AS id, s.nombre, s.cuenta_padre_id IS NULL AS es_cuenta,
           COALESCE(d.saldo_disponible, s.saldo)::text AS libre, COALESCE(d.saldo_disponible, s.saldo) >= ${monto}::numeric AS alcanza
      FROM vw_producto_saldo s
      LEFT JOIN vw_cuenta_saldo_disponible d ON d.perfil_id = s.perfil_id AND d.cuenta_id = s.producto_id
     WHERE s.perfil_id = ${perfilId} AND (s.producto_id = ${cuentaId} OR s.cuenta_padre_id = ${cuentaId})`)) as unknown as {
    id: string; nombre: string; es_cuenta: boolean; libre: string; alcanza: boolean;
  }[];
  const origen = lugares.find((l) => l.id === datos.origenId);
  if (!origen || !lugares.some((l) => l.id === datos.destinoId)) throw new ErrorSif("Solo puedes mover dinero entre la cuenta y sus propios apartados.");
  if (!origen.alcanza) {
    const libre = formatearMonto(origen.libre, moneda);
    throw new ErrorSif(origen.es_cuenta ? `No alcanza: la cuenta tiene disponible ${libre}.` : `No alcanza: el apartado ${origen.nombre} tiene ${libre}.`);
  }
  const [ahorro] = await db.select({ id: categoria.id }).from(categoria).where(and(eq(categoria.perfilId, perfilId), eq(categoria.claveBase, "ahorro")));
  await registrarTransaccion(db, {
    perfilId,
    estadoTransaccion: "Confirmada",
    tipo: "Transferencia",
    moneda,
    productoOrigenId: datos.origenId,
    productoDestinoId: datos.destinoId,
    montoReal: monto,
    fechaReal,
    categoriaId: ahorro!.id,
  });
}
