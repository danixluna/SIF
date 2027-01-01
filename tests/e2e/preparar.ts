/**
 * Ambiente de las pruebas de pantalla: una base nueva con las migraciones y una imitación mínima de Supabase Auth
 * (iniciar sesión, consultar al usuario y salir) con las personas de PERSONAS. Así no hace falta un proyecto de Supabase.
 */
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import postgres from "postgres";
import { migrar } from "../../scripts/migrate";
import { BASE, PERSONAS, PUERTO_AUTH, urlBase } from "./ambiente";

const admin = postgres(urlBase("postgres"), { max: 1, onnotice: () => {} });
await admin.unsafe(`DROP DATABASE IF EXISTS ${BASE} WITH (FORCE)`);
await admin.unsafe(`CREATE DATABASE ${BASE}`);
await admin.end();
await migrar(urlBase(), { shim: true, silencioso: true });
const sql = postgres(urlBase(), { max: 1, onnotice: () => {} });
for (const p of PERSONAS) await sql`INSERT INTO auth.users (id, email) VALUES (${p.id}, ${p.correo})`;
await sql.unsafe(await readFile("db/seed/0001_instituciones.sql", "utf8"));
await sql.end();

const parte = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
const cuentas = PERSONAS.map((p) => ({
  ...p,
  usuario: { id: p.id, aud: "authenticated", role: "authenticated", email: p.correo, app_metadata: {}, user_metadata: {}, created_at: "2027-01-01T00:00:00Z" },
  token: `${parte({ alg: "HS256", typ: "JWT" })}.${parte({ sub: p.id, role: "authenticated", exp: 4_000_000_000 })}.${parte({ firma: "prueba" })}`,
}));

createServer(async (peticion, respuesta) => {
  const responder = (estado: number, cuerpo: object) => respuesta.writeHead(estado, { "content-type": "application/json" }).end(JSON.stringify(cuerpo));
  const ruta = new URL(peticion.url ?? "/", "http://auth").pathname;
  if (ruta === "/auth/v1/token") {
    let cuerpo = "";
    for await (const trozo of peticion) cuerpo += trozo;
    const { email, password } = JSON.parse(cuerpo) as { email?: string; password?: string };
    const cuenta = cuentas.find((c) => c.correo === email && c.contrasena === password);
    if (!cuenta) return responder(400, { error_code: "invalid_credentials", msg: "Invalid login credentials" });
    return responder(200, { access_token: cuenta.token, token_type: "bearer", expires_in: 360_000, expires_at: 4_000_000_000, refresh_token: "prueba", user: cuenta.usuario });
  }
  if (ruta === "/auth/v1/user") {
    const cuenta = cuentas.find((c) => peticion.headers.authorization === `Bearer ${c.token}`);
    return cuenta ? responder(200, cuenta.usuario) : responder(401, { error_code: "bad_jwt", msg: "invalid JWT" });
  }
  responder(ruta === "/auth/v1/logout" || ruta === "/listo" ? 200 : 404, {});
}).listen(PUERTO_AUTH, "127.0.0.1");
