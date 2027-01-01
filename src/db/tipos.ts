import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";

/** Base de datos o transacción de Drizzle: los módulos reciben cualquiera de las dos. */
export type Db = PgDatabase<PgQueryResultHKT, Record<string, unknown>>;
