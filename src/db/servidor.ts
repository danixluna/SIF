import { crearCliente } from "./cliente";

type Cliente = ReturnType<typeof crearCliente>;
const global_ = globalThis as unknown as { clienteSif?: Cliente };

export const hayBase = () => Boolean(process.env.DATABASE_URL);

/** Una sola conexión compartida por instancia del servidor (y entre recargas en desarrollo). Siempre dentro de comoUsuario. */
export function baseDeDatos(): Cliente["db"] {
  return (global_.clienteSif ??= crearCliente()).db;
}
