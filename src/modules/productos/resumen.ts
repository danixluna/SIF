/** Consultas de productos: todo en un solo lugar (EP-3 HU-11) y el detalle de una cuenta (HU-07). */
import { and, eq, sql } from "drizzle-orm";
import { cuenta, institucionFinanciera, miembro, producto, productoTitular, vwCuentaSaldoDisponible } from "@/db/generado/schema";
import type { Db } from "@/db/tipos";
import type { Moneda } from "@/lib/dinero";
import { esUuid } from "@/lib/texto";
import { tipoCambioEn } from "./tipoCambio";

export interface ProductoListado {
  id: string;
  tipo: (typeof producto.$inferSelect)["tipoProducto"];
  nombre: string;
  moneda: Moneda;
  estado: (typeof producto.$inferSelect)["estado"];
  cuentaPadreId: string | null;
  institucion: string | null;
  titulares: { nombre: string; porcentaje: string }[];
  /** Del hogar, o la parte del miembro si se filtra por uno. */
  saldo: string;
}

/** En MXN si `consolidado`; en una deuda, lo que se debe. Fórmulas de RT-03. */
export interface Totales {
  moneda: Moneda;
  liquidez: string;
  reservado: string;
  disponible: string;
  inversiones: string;
  deudas: string;
  patrimonio: string;
}

export interface Resumen {
  productos: ProductoListado[];
  /** Un renglón en MXN; si hay dólares y ningún tipo de cambio, uno por moneda. */
  totales: Totales[];
  hayDolares: boolean;
  tipoCambio: { fecha: string; mxnPorUsd: string } | null;
}

export async function resumenProductos(db: Db, perfilId: string, hoy: string, miembroId?: string): Promise<Resumen> {
  // Con miembro, solo lo que es suyo y con su parte; sin miembro, el saldo completo.
  const base = miembroId
    ? sql`SELECT s.*, v.parte AS valor FROM vw_producto_saldo s
            JOIN vw_producto_parte v ON v.perfil_id = s.perfil_id AND v.producto_id = s.producto_id AND v.miembro_id = ${miembroId}::uuid
           WHERE s.perfil_id = ${perfilId}`
    : sql`SELECT s.*, s.saldo AS valor FROM vw_producto_saldo s WHERE s.perfil_id = ${perfilId}`;
  const productos = (await db.execute(sql`
    SELECT b.producto_id::text AS id, b.tipo_producto AS tipo, b.nombre, b.moneda, b.estado, b.cuenta_padre_id::text AS "cuentaPadreId",
           f.nombre AS institucion, b.valor::text AS saldo,
           COALESCE((SELECT json_agg(json_build_object('nombre', m.nombre, 'porcentaje', t.porcentaje::text) ORDER BY m.rol, m.nombre)
                       FROM producto_titular t JOIN miembro m ON m.perfil_id = t.perfil_id AND m.id = t.miembro_id
                      WHERE t.perfil_id = b.perfil_id AND t.producto_id = COALESCE(b.cuenta_padre_id, b.producto_id)), '[]') AS titulares
      FROM (${base}) b
      LEFT JOIN cuenta c    ON c.perfil_id = b.perfil_id AND c.id = b.producto_id
      LEFT JOIN inversion i ON i.perfil_id = b.perfil_id AND i.id = b.producto_id
      LEFT JOIN institucion_financiera f ON f.id = COALESCE(c.institucion_financiera_id, i.institucion_financiera_id)
     ORDER BY b.tipo_producto, sif.normalizar_nombre(b.nombre), b.producto_id`)) as unknown as ProductoListado[];

  const hayDolares = productos.some((p) => p.moneda === "USD" && p.estado !== "Inactivo");
  const tipoCambio = await tipoCambioEn(db, perfilId, hoy);
  const consolidar = !hayDolares || tipoCambio !== null;
  // Cada saldo se convierte y se redondea a 4 decimales antes de sumar (RT-04).
  const valor = consolidar
    ? sql`round(b.valor * CASE b.moneda WHEN 'USD' THEN ${tipoCambio?.mxnPorUsd ?? null}::numeric ELSE 1 END, 4)`
    : sql`b.valor`;
  const totales = (await db.execute(sql`
    SELECT moneda, c::text AS liquidez, a::text AS reservado, (c - a)::text AS disponible, i::text AS inversiones, d::text AS deudas,
           (c + i - d)::text AS patrimonio
      FROM (SELECT x.moneda,
                   COALESCE(sum(x.v) FILTER (WHERE x.tipo_producto = 'Cuenta'), 0)    AS c,
                   COALESCE(sum(x.v) FILTER (WHERE x.tipo_producto = 'Apartado'), 0)  AS a,
                   COALESCE(sum(x.v) FILTER (WHERE x.tipo_producto = 'Inversion'), 0) AS i,
                   COALESCE(sum(x.v) FILTER (WHERE x.tipo_producto = 'Deuda'), 0)     AS d
              FROM (SELECT b.tipo_producto, ${consolidar ? sql`'MXN'` : sql`b.moneda::text`} AS moneda, ${valor} AS v
                      FROM (${base}) b WHERE b.estado <> 'Inactivo') x
             GROUP BY x.moneda) y
     ORDER BY moneda`)) as unknown as Totales[];
  return { productos: [...productos], totales: [...totales], hayDolares, tipoCambio };
}

/** HU-07: la cuenta con sus titulares, su saldo, lo reservado y lo disponible. Los apartados van aparte. */
export async function detalleCuenta(db: Db, perfilId: string, id: string) {
  if (!esUuid(id)) return null;
  const [fila] = await db
    .select({ cuenta, moneda: producto.moneda, estado: producto.estado, titularidad: producto.titularidad, institucion: institucionFinanciera.nombre,
      reservado: vwCuentaSaldoDisponible.saldoApartados, disponible: vwCuentaSaldoDisponible.saldoDisponible })
    .from(cuenta)
    .innerJoin(producto, and(eq(producto.perfilId, cuenta.perfilId), eq(producto.id, cuenta.id)))
    .innerJoin(vwCuentaSaldoDisponible, and(eq(vwCuentaSaldoDisponible.perfilId, cuenta.perfilId), eq(vwCuentaSaldoDisponible.cuentaId, cuenta.id)))
    .leftJoin(institucionFinanciera, eq(institucionFinanciera.id, cuenta.institucionFinancieraId))
    .where(and(eq(cuenta.perfilId, perfilId), eq(cuenta.id, id)));
  if (!fila) return null;
  const titulares = await db
    .select({ id: miembro.id, nombre: miembro.nombre, porcentaje: productoTitular.porcentaje })
    .from(productoTitular)
    .innerJoin(miembro, and(eq(miembro.perfilId, productoTitular.perfilId), eq(miembro.id, productoTitular.miembroId)))
    .where(and(eq(productoTitular.perfilId, perfilId), eq(productoTitular.productoId, id)))
    .orderBy(miembro.rol, miembro.nombre);
  const apartados = (await db.execute(sql`
    SELECT producto_id::text AS id, nombre, estado, saldo::text FROM vw_producto_saldo
     WHERE perfil_id = ${perfilId} AND cuenta_padre_id = ${id} ORDER BY sif.normalizar_nombre(nombre), producto_id`)) as unknown as {
    id: string; nombre: string; estado: "Activo" | "Inactivo"; saldo: string;
  }[];
  return { ...fila, reservado: fila.reservado!, disponible: fila.disponible!, titulares, apartados: [...apartados] };
}
export type DetalleCuenta = NonNullable<Awaited<ReturnType<typeof detalleCuenta>>>;
