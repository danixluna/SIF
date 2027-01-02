/** Valores del ambiente de las pruebas de pantalla. Nada de esto existe fuera de ellas. */
export const PUERTO_APP = 3100;
export const PUERTO_AUTH = 3101;
export const BASE = "sif_e2e";
export const PERSONA = { id: "11111111-1111-4111-8111-111111111111", correo: "luna@prueba.local", contrasena: "prueba-e2e" };
/** Cada archivo de pruebas usa a su propia persona, para no depender del orden. */
export const OTRA_PERSONA = { id: "22222222-2222-4222-8222-222222222222", correo: "alex@prueba.local", contrasena: "prueba-e2e" };
export const TERCERA_PERSONA = { id: "33333333-3333-4333-8333-333333333333", correo: "sam@prueba.local", contrasena: "prueba-e2e" };
export const CUARTA_PERSONA = { id: "44444444-4444-4444-8444-444444444444", correo: "pau@prueba.local", contrasena: "prueba-e2e" };
export const QUINTA_PERSONA = { id: "55555555-5555-4555-8555-555555555555", correo: "ale@prueba.local", contrasena: "prueba-e2e" };
export const SEXTA_PERSONA = { id: "66666666-6666-4666-8666-666666666666", correo: "noa@prueba.local", contrasena: "prueba-e2e" };
export const SEPTIMA_PERSONA = { id: "77777777-7777-4777-8777-777777777777", correo: "sol@prueba.local", contrasena: "prueba-e2e" };
export const OCTAVA_PERSONA = { id: "88888888-8888-4888-8888-888888888888", correo: "mar@prueba.local", contrasena: "prueba-e2e" };
export const PERSONAS = [PERSONA, OTRA_PERSONA, TERCERA_PERSONA, CUARTA_PERSONA, QUINTA_PERSONA, SEXTA_PERSONA, SEPTIMA_PERSONA, OCTAVA_PERSONA];

export function urlBase(nombre = BASE): string {
  const url = new URL(process.env.DATABASE_URL ?? "postgres://postgres:postgres@127.0.0.1:5432/postgres");
  url.pathname = `/${nombre}`;
  return url.toString();
}
