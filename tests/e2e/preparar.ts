/**
 * Ambiente de las pruebas de pantalla: una base nueva con las migraciones y una imitación mínima de Supabase Auth
 * (iniciar sesión, consultar al usuario y salir) y de Supabase Storage (subir con permiso, ver y borrar) con las personas de PERSONAS. Así no hace falta un proyecto de Supabase.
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

/** Los archivos subidos, por su ruta con bucket. */
const archivos = new Map<string, { tipo: string; datos: Buffer }>();

createServer(async (peticion, respuesta) => {
  const responder = (estado: number, cuerpo: object) => respuesta.writeHead(estado, { "content-type": "application/json" }).end(JSON.stringify(cuerpo));
  const ruta = new URL(peticion.url ?? "/", "http://auth").pathname;
  // El navegador sube el archivo desde otro origen.
  respuesta.setHeader("access-control-allow-origin", "*").setHeader("access-control-allow-headers", "*").setHeader("access-control-allow-methods", "*");
  if (peticion.method === "OPTIONS") return respuesta.writeHead(204).end();
  if (ruta.startsWith("/storage/v1/object/")) {
    const trozos: Buffer[] = [];
    for await (const trozo of peticion) trozos.push(trozo as Buffer);
    const datos = Buffer.concat(trozos);
    const [, accion = "", objeto = ""] = /^\/storage\/v1\/object\/(upload\/sign|info|sign)?\/?(.*)$/.exec(ruta) ?? [];
    const guardado = archivos.get(objeto);
    if (accion === "upload/sign" && peticion.method === "POST") return responder(200, { url: `/object/upload/sign/${objeto}?token=prueba` });
    if (accion === "upload/sign") {
      archivos.set(objeto, { tipo: peticion.headers["content-type"] ?? "", datos });
      return responder(200, { Key: objeto });
    }
    if (peticion.method === "DELETE") {
      for (const p of (JSON.parse(datos.toString()) as { prefixes: string[] }).prefixes) archivos.delete(`${objeto}/${p}`);
      return responder(200, []);
    }
    if (!guardado) return responder(404, { statusCode: "404", error: "not_found", message: "Object not found" });
    if (accion === "info") return responder(200, { name: objeto, size: guardado.datos.length, content_type: guardado.tipo });
    if (peticion.method === "POST") return responder(200, { signedURL: `/object/sign/${objeto}?token=prueba` });
    return respuesta.writeHead(200, { "content-type": guardado.tipo }).end(guardado.datos);
  }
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
