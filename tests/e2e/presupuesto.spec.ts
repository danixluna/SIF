/** Metas y presupuesto desde la pantalla (EP-8 y EP-9; EP-10 HU-06). */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { finMes, nombreMes, soloMes, sumarMeses } from "@/modules/presupuesto/catalogos";
import { OCTAVA_PERSONA, urlBase } from "./ambiente";
import { foto } from "./foto";

const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City" }).format(new Date());
const MES = hoy.slice(0, 7);
const mayuscula = (t: string) => t.replace(/^./, (x) => x.toUpperCase());

test("una meta programada y el presupuesto del mes, hasta cerrarlo", async ({ page }) => {
  test.setTimeout(150_000);
  page.setDefaultTimeout(10_000);
  const boton = (name: string) => page.getByRole("button", { name, exact: true });
  const enlace = (name: string) => page.getByRole("link", { name, exact: true });
  const campo = (nombre: string) => page.getByLabel(nombre, { exact: true });
  const aviso = (texto: string) => expect(page.getByText(texto).first()).toBeVisible();
  const titulo = (name: string) => expect(page.getByRole("heading", { name, exact: true }).first()).toBeVisible();
  const renglon = (grupo: string, nombre: string) => page.getByRole("list", { name: grupo, exact: true }).locator("li").filter({ hasText: nombre });

  await page.goto("/entrar");
  await page.getByLabel("Correo").fill(OCTAVA_PERSONA.correo);
  await page.getByLabel("Contraseña").fill(OCTAVA_PERSONA.contrasena);
  await boton("Entrar").click();
  await page.getByLabel("Tu nombre").fill("Mar");
  await page.getByLabel("Nombre del perfil").fill("Casa");
  await campo("Nombre").fill("Alex");
  await boton("Crear mi perfil").click();
  await titulo("Casa");
  for (const [nombre, saldo] of [["Nómina", "30,000"], ["Ahorro", "0"]] as const) {
    await page.goto("/cuentas/nueva");
    await campo("Nombre").fill(nombre);
    await campo("Tipo").selectOption({ label: "Efectivo" });
    await campo("Saldo inicial").fill(saldo);
    await boton("Crear cuenta").click();
    await titulo(nombre);
  }

  // EP-8 HU-01 y HU-03: una meta con aportación fija.
  await page.goto("/metas");
  await aviso("Aún no tienes metas.");
  await enlace("Nueva meta").click();
  await campo("Para qué es").fill("Viaje a Oaxaca");
  await campo("Cuánto quieres juntar (MXN)").fill("20,000");
  await campo("Dónde se junta (opcional)").selectOption({ label: "Ahorro" });
  await campo("Cómo vas a ahorrar").selectOption({ label: "Una cantidad fija cada cierto tiempo" });
  await campo("Cuánto cada vez (MXN)").fill("1,000");
  await campo("Primera aportación").fill(finMes(MES));
  await campo("De dónde sale (opcional)").selectOption({ label: "Nómina" });
  await foto(page, "1-meta-nueva");
  await boton("Crear meta").click();
  await titulo("Viaje a Oaxaca");
  await titulo("Llevas 0 %");

  // HU-09: aportar desde la meta; se reconoce sola.
  await enlace("Aportar").click();
  await expect(campo("Es para una meta (opcional)")).toHaveValue(/.+/);
  await campo("Monto (MXN)").fill("5,000");
  await campo("Categoría").selectOption({ label: "Ahorro" });
  await foto(page, "2-aportar");
  await boton("Registrar transferencia").click();
  await aviso("Se registró la transferencia de $5,000.00 MXN.");
  await page.goto("/metas");
  await aviso("25 %");
  await enlace("Nueva meta").waitFor();
  await page.getByRole("list", { name: "Tus metas" }).getByRole("link").click();
  await expect(page.getByText("+$5,000.00 MXN")).toBeVisible();

  // EP-9 HU-01: el presupuesto nace con la aportación de la meta.
  await enlace("Presupuesto").click();
  await boton("Crear presupuesto").click();
  await expect(renglon("Ahorro", "Viaje a Oaxaca")).toContainText("de $1,000.00 MXN");

  // HU-02.
  const agregar = async (tipo: string, datos: Record<string, string>, elegidos: Record<string, string>) => {
    await enlace("Agregar al presupuesto").click();
    await titulo("Agregar al presupuesto");
    await page.getByText(tipo, { exact: true }).first().click();
    for (const [c, v] of Object.entries(datos)) await campo(c).fill(v);
    for (const [c, label] of Object.entries(elegidos)) await campo(c).selectOption({ label });
  };
  await agregar("Ingreso", { Nombre: "Sueldo", "Cuánto cada vez (MXN)": "20,000" }, { Categoría: "Nómina", "De quién es": "Mar" });
  await boton("Agregar").click();
  await expect(renglon("Ingresos", "Sueldo")).toContainText("$20,000.00 MXN");
  await agregar("Gasto", { Nombre: "Comida", "Cuánto cada vez (MXN)": "600", "Primera fecha": finMes(MES) }, { Categoría: "Alimentación", "De dónde sale (opcional)": "Nómina" });
  await foto(page, "3-agregar");
  await boton("Agregar").click();
  await expect(renglon("Gastos", "Comida")).toContainText("Quedan $600.00 MXN");
  await expect(page.getByText("$18,400.00 MXN").first()).toBeVisible();

  // HU-05: se anota lo que viene, una sola vez.
  await boton("Anotar lo que viene").click();
  await aviso("Se anotaron 2 movimientos.");
  await boton("Anotar lo que viene").click();
  await aviso("No había nada por anotar.");

  // HU-06: un gasto de esa categoría cuenta solo; uno de otra queda fuera y se liga a mano.
  const gastar = async (monto: string, categoria: string) => {
    await page.goto("/movimientos/nuevo");
    await campo("De dónde salió").selectOption({ label: "Nómina" });
    await campo("Monto (MXN)").fill(monto);
    await campo("Categoría").selectOption({ label: categoria });
    await campo("De quién es el gasto").selectOption({ label: "Compartido" });
    await boton("Registrar gasto").click();
    await aviso("Se registró el gasto");
  };
  await gastar("500", "Alimentación");
  await gastar("120", "Otro");
  await page.goto("/presupuesto");
  await expect(renglon("Gastos", "Comida").first()).toContainText("Quedan $100.00 MXN");
  await page.getByText("Gastos que no están en ningún renglón").click();
  await foto(page, "4-presupuesto");
  await page.getByRole("list", { name: "Gastos que no están en ningún renglón" }).getByRole("link").click();
  await campo("Renglón del presupuesto").selectOption({ label: "Comida" });
  await boton("Guardar cambios").click();
  await aviso("Se ligó a un renglón del presupuesto.");
  await enlace("Comida").click();
  await aviso("Diferencia: +$20.00 MXN (+3.33 %).");

  // HU-03: cambiar el monto y lo planeado.
  await enlace("Editar").click();
  await campo("Cuánto cada vez (MXN)").fill("650");
  await boton("Guardar cambios").click();
  await aviso("Un movimiento planeado tiene un monto distinto de $650.00 MXN.");
  await foto(page, "5-renglon");
  await boton("Ponerle este monto").click();
  await expect(page.getByText("Un movimiento planeado tiene")).toHaveCount(0);

  // Lo de una persona.
  await page.goto("/presupuesto");
  await page.getByRole("navigation", { name: "Filtrar por miembro" }).getByText("Alex").click();
  await aviso("Lo de Alex y su parte de lo del hogar.");
  await expect(page.getByText("Sueldo")).toHaveCount(0);

  // HU-07 y HU-08: el mes pasado, con algo que no ocurrió.
  const antes = sumarMeses(MES, -1);
  await page.goto(`/presupuesto?mes=${antes}`);
  await boton("Crear presupuesto").click();
  await aviso(`${mayuscula(soloMes(antes))} ya terminó.`);
  const sql = postgres(urlBase(), { max: 1 });
  await sql`UPDATE transaccion SET fecha_esperada = ${finMes(antes)} WHERE estado_transaccion = 'Planeada' AND tipo = 'Gasto' AND perfil_id = (SELECT id FROM perfil_financiero WHERE usuario_id = ${OCTAVA_PERSONA.id})`;
  await sql.end();
  await enlace(`Cerrar ${soloMes(antes)}`).click();
  await aviso("Un movimiento planeado no pasó.");
  await foto(page, "6-cerrar");
  await boton(`Cerrar ${soloMes(antes)}`).click();
  await aviso(`Listo. ${mayuscula(nombreMes(antes))} quedó cerrado.`);
  await page.goto(`/presupuesto?mes=${antes}`);
  await aviso("Está cerrado y no cambia.");
  await boton(`Reabrir ${soloMes(antes)}`).click();
  await enlace("Agregar al presupuesto").waitFor();

  // EP-8 HU-06 y HU-07: pausar la saca del plan; al llegar se ofrece cumplirla.
  await page.goto("/metas");
  await page.getByRole("list", { name: "Tus metas" }).getByRole("link").click();
  await titulo("Viaje a Oaxaca");
  const meta = page.url();
  await page.getByText("Cambiar su estado").click();
  await boton("Poner en pausa").click();
  await aviso("En pausa");
  await page.goto("/presupuesto");
  await expect(renglon("Ahorro", "Viaje a Oaxaca")).toContainText("Fuera del plan");
  await page.goto(`${meta}/editar`);
  await campo("Cuánto quieres juntar (MXN)").fill("5,000");
  await boton("Guardar cambios").click();
  await aviso("¡Ya juntaste lo que querías!");
  await foto(page, "7-meta");
  await boton("Marcar como cumplida").click();
  await aviso("Cumplida");
  await page.goto("/metas?estado=todas");
  await foto(page, "8-metas");
});
