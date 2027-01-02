/** Flujo del Sprint 2: movimientos (EP-10), cuentas por cobrar (EP-12) y la contraparte desde otra pantalla (EP-2 HU-06). */
import { expect, test } from "@playwright/test";
import { TERCERA_PERSONA } from "./ambiente";
import { foto } from "./foto";

test("registrar, clasificar y buscar movimientos, y cobrar lo que deben", async ({ page }) => {
  test.setTimeout(90_000);
  const boton = (name: string) => page.getByRole("button", { name, exact: true });
  const ir = (name: string) => page.getByRole("navigation", { name: "Secciones" }).getByRole("link", { name, exact: true }).click();
  const seccion = (name: string) => page.locator("[data-slot=card]").filter({ has: page.getByRole("heading", { name, exact: true }) });
  const cifra = (nombre: string) => page.locator("dl > div").filter({ has: page.getByText(nombre, { exact: true }) }).locator("dd");
  const campo = (nombre: string) => page.getByLabel(nombre, { exact: true });
  const tipo = (nombre: string) => page.locator("fieldset label", { hasText: nombre }).click();
  const renglon = (titulo: string) => page.locator("main li").filter({ has: page.getByText(titulo, { exact: true }) });

  await page.goto("/entrar");
  await page.getByLabel("Correo").fill(TERCERA_PERSONA.correo);
  await page.getByLabel("Contraseña").fill(TERCERA_PERSONA.contrasena);
  await boton("Entrar").click();
  await page.getByLabel("Tu nombre").fill("Sam");
  await page.getByLabel("Nombre del perfil").fill("Depa");
  await campo("Nombre").fill("Alex");
  await boton("Crear mi perfil").click();
  await expect(page.getByRole("heading", { name: "Depa" })).toBeVisible();

  await ir("Movimientos");
  await page.getByRole("link", { name: "Registrar movimiento" }).click();
  await expect(page.getByText("Primero registra al menos una cuenta")).toBeVisible();
  for (const [nombre, moneda, saldo] of [["Cartera", "MXN", "5,000"], ["Dólares", "USD", "0"]] as const) {
    await page.goto("/cuentas/nueva");
    await campo("Nombre").fill(nombre);
    await campo("Tipo").selectOption({ label: "Efectivo" });
    await campo("Moneda").selectOption(moneda);
    await campo("Saldo inicial").fill(saldo);
    await boton("Crear cuenta").click();
    await expect(page.getByRole("heading", { name: nombre })).toBeVisible();
  }

  // HU-01 y HU-11, con una contraparte nueva (EP-2 HU-06). El tipo, la cuenta y la fecha se conservan para el siguiente.
  await ir("Cuentas");
  await page.getByRole("link", { name: "Cartera" }).click();
  // En la lista de cuentas hay un enlace con el mismo nombre: primero, que abra la cuenta.
  await expect(page.getByRole("heading", { name: "Cartera" })).toBeVisible();
  await page.getByRole("link", { name: "Registrar movimiento" }).click();
  await expect(campo("De dónde salió").locator("option:checked")).toHaveText("Cartera");
  await expect(campo("De quién es el gasto").locator("option:checked")).toHaveText("Sam");
  await campo("Monto (MXN)").fill("250");
  await campo("Categoría").selectOption({ label: "Alimentación" });
  await campo("A quién le pagaste (opcional)").fill("fonda"); // basta con el nombre
  await boton("Registrar gasto").click();
  await expect(page.getByText("Se registró el gasto de $250.00 MXN.")).toBeVisible();
  await expect(campo("Monto (MXN)")).toHaveValue("");
  await expect(campo("De dónde salió").locator("option:checked")).toHaveText("Cartera");

  // EP-12 HU-03: una cena compartida donde Luis debe 300.
  await campo("Monto (MXN)").fill("1000");
  await campo("Categoría").selectOption({ label: "Alimentación" });
  await campo("A quién le pagaste (opcional)").fill("Fon");
  await boton("fonda").click();
  await campo("De quién es el gasto").selectOption({ label: "Compartido" });
  await expect(page.getByText("Se reparte Sam 50.00 % ($500.00 MXN), Alex 50.00 % ($500.00 MXN).")).toBeVisible();
  await boton("Agregar quién te debe").click();
  await campo("Quién te debe").fill("Luis");
  await boton("Agregar “Luis” como nueva").click();
  await campo("Cuánto te debe (MXN)").fill("1300");
  await expect(page.getByText("Lo que te deben es más que el gasto.")).toBeVisible();
  await boton("Registrar gasto").click();
  await expect(page.getByText("Lo que te deben suma $1,300.00 MXN, más que el gasto de $1,000.00 MXN.")).toBeVisible();
  await campo("Cuánto te debe (MXN)").fill("300");
  await expect(page.getByText("Quedan $700.00 MXN como gasto del hogar.")).toBeVisible();
  await foto(page, "1-registrar-gasto");
  await boton("Registrar gasto").click();
  await expect(page.getByText("Se registró el gasto de $1,000.00 MXN.")).toBeVisible();

  // HU-07: entre monedas, y el aviso de que el disponible quedó en negativo (P-10).
  await tipo("Transferencia");
  await campo("A dónde llegó").selectOption({ label: "Dólares (USD)" });
  await expect(campo("Categoría").locator("option:checked")).toHaveText("Otro");
  await campo("Cuánto salió (MXN)").fill("1,850");
  await campo("Cuánto llegó (USD)").fill("100");
  await foto(page, "2-transferencia");
  await boton("Registrar transferencia").click();
  await expect(page.getByText("Se registró la transferencia de $1,850.00 MXN.")).toBeVisible();
  await tipo("Ingreso");
  await campo("Monto (MXN)").fill("500");
  await campo("Categoría").selectOption({ label: "Nómina" });
  await boton("Registrar ingreso").click();
  await expect(page.getByText("Se registró el ingreso de $500.00 MXN.")).toBeVisible();
  await tipo("Gasto");
  await campo("Monto (MXN)").fill("2500");
  await campo("Categoría").selectOption({ label: "Salud" });
  await boton("Registrar gasto").click();
  await expect(page.getByText("Se registró el gasto de $2,500.00 MXN. Ojo: el disponible de Cartera quedó en −$100.00 MXN.")).toBeVisible();

  // HU-08.
  await ir("Movimientos");
  await expect(page.getByText("6 movimientos")).toBeVisible();
  await expect(renglon("De Cartera a Dólares").getByText("llegaron $100.00 USD")).toBeVisible();
  await foto(page, "3-movimientos");
  await page.getByRole("link", { name: "Alex", exact: true }).click();
  await expect(page.getByText("1 movimiento", { exact: true })).toBeVisible();
  await expect(renglon("fonda").getByText("−$350.00 MXN")).toBeVisible();
  await page.getByRole("link", { name: "Ver el total" }).click();
  await expect(renglon("fonda").getByText("−$1,000.00 MXN")).toBeVisible();
  await page.goto("/movimientos");
  await page.getByText("Filtrar", { exact: true }).click();
  await campo("Categoría").selectOption({ label: "Alimentación" });
  await campo("Ligado a").selectOption({ label: "Con algo por cobrar" });
  await boton("Aplicar").click();
  await expect(page.getByText("1 movimiento", { exact: true })).toBeVisible();

  // HU-09 y HU-05.
  await renglon("fonda").getByRole("link").click();
  await expect(seccion("De quién es").getByText("$350.00 MXN")).toHaveCount(2);
  await expect(seccion("Cómo cambió tus saldos").getByText("−$1,000.00 MXN")).toBeVisible();
  await campo("Motivo").selectOption({ label: "Social" });
  await campo("Notas").fill("Cena con Luis");
  await boton("Guardar cambios").click();
  await expect(page.getByText("Guardado.")).toBeVisible();
  await expect(seccion("Historia").getByText("Notas: antes vacío, ahora Cena con Luis.")).toBeVisible();
  await expect(campo("Motivo")).toHaveValue("Social");
  await foto(page, "4-detalle");

  // EP-12 HU-04 a HU-06.
  await ir("Por cobrar");
  await expect(cifra("Te deben")).toHaveText("$300.00 MXN");
  const luis = page.getByRole("list", { name: "Lo que te deben" }).locator("details").first();
  await luis.locator("summary").first().click();
  await page.getByLabel("Cuánto te pagó (MXN)").fill("400");
  await boton("Registrar cobro").click();
  await expect(page.getByText("No puedes cobrar más de lo pendiente, que es $300.00 MXN.")).toBeVisible();
  await page.getByLabel("Cuánto te pagó (MXN)").fill("100");
  await foto(page, "5-por-cobrar");
  await boton("Registrar cobro").click();
  await expect(cifra("Te deben")).toHaveText("$200.00 MXN");
  await expect(luis.getByText("Cobrada en parte")).toBeVisible();
  await ir("Cuentas");
  await expect(page.getByText("Te deben $200.00 MXN, que no se suman a tu patrimonio.")).toBeVisible();
  await foto(page, "6-cuentas");
  await page.getByRole("link", { name: "Ver por cobrar" }).click();
  await luis.locator("summary").first().click();
  await page.getByText("Ya no me lo van a pagar").click();
  await page.getByLabel("Por qué").fill("Me invitó otra vez");
  await boton("Dar por perdido").click();
  await expect(page.getByText("Nadie te debe.")).toBeVisible();
  await page.getByRole("link", { name: "Incluir lo cobrado y lo perdido (1)" }).click();
  await luis.locator("summary").first().click();
  await expect(luis.getByText("cobrado $100.00 MXN, perdido $200.00 MXN")).toBeVisible();
  await luis.getByRole("link", { name: "Ver el gasto" }).click();
  await expect(seccion("De quién es").getByText("$550.00 MXN")).toBeVisible();
  await seccion("Lo que te deben de este gasto").getByRole("link", { name: /^\$100\.00 MXN/ }).click();
  await expect(page.getByRole("heading", { name: "Luis te pagó" })).toBeVisible();
  await expect(page.getByText("No cuenta como ingreso: es dinero que ya era suyo.")).toBeVisible();

  // EP-12 HU-02: un reparto solo de este gasto. Los centavos van sin cero, y la misma persona nueva cobra y debe.
  await page.goto("/movimientos/nuevo");
  await campo("De dónde salió").selectOption({ label: "Cartera" });
  await campo("Monto (MXN)").fill("100");
  await campo("Categoría").selectOption({ label: "Alimentación" });
  await campo("A quién le pagaste (opcional)").fill("Doña Mary");
  await boton("Agregar “Doña Mary” como nueva").click();
  await campo("Es nueva. ¿Qué es?").selectOption({ label: "Negocio o comercio" });
  await campo("De quién es el gasto").selectOption({ label: "Compartido" });
  await boton("Agregar quién te debe").click();
  await page.getByRole("button", { name: /^Doña Mary/ }).click();
  await expect(campo("Es nueva. ¿Qué es?")).toHaveCount(1);
  await campo("Cuánto te debe (MXN)").fill(".08");
  await boton("Cambiar solo en este").click();
  await campo("Sam").fill("25");
  await campo("Alex").fill("75");
  await expect(page.getByText("$74.94 MXN")).toBeVisible();
  await foto(page, "1-reparto-propio");
  await boton("Registrar gasto").click();
  await expect(page.getByText("Se registró el gasto de $100.00 MXN.")).toBeVisible();
  await page.goto("/contrapartes");
  await expect(page.getByText("Doña Mary", { exact: true })).toHaveCount(1);
  await expect(page.locator("[data-slot=badge]", { hasText: "Negocio o comercio" })).toBeVisible();

  for (const id of ["11111111-1111-4111-8111-111111111111", "x"]) expect((await page.goto(`/movimientos/${id}`))!.status()).toBe(404);
});
