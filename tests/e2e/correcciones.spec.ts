/** Corregir y deshacer movimientos desde la pantalla (EP-10 HU-10 y HU-12). */
import { expect, test } from "@playwright/test";
import { CUARTA_PERSONA } from "./ambiente";
import { foto } from "./foto";

test("corregir la cuenta de un gasto, devolver una parte y corregir un cobro", async ({ page }) => {
  test.setTimeout(90_000);
  page.setDefaultTimeout(10_000);
  const boton = (name: string) => page.getByRole("button", { name, exact: true });
  const enlace = (name: string) => page.getByRole("link", { name, exact: true });
  const seccion = (name: string) => page.locator("[data-slot=card]").filter({ has: page.getByRole("heading", { name, exact: true }) });
  const campo = (nombre: string) => page.getByLabel(nombre, { exact: true });
  const renglon = (titulo: string) => page.locator("main li").filter({ has: page.getByText(titulo, { exact: true }) });
  const saldo = async (cuenta: string, monto: string) => {
    await page.goto("/cuentas");
    await expect(page.locator("main li").filter({ hasText: cuenta }).getByText(monto).first()).toBeVisible();
  };

  await page.goto("/entrar");
  await page.getByLabel("Correo").fill(CUARTA_PERSONA.correo);
  await page.getByLabel("Contraseña").fill(CUARTA_PERSONA.contrasena);
  await boton("Entrar").click();
  await page.getByLabel("Tu nombre").fill("Pau");
  await page.getByLabel("Nombre del perfil").fill("Casa");
  await campo("Nombre").fill("Alex");
  await boton("Crear mi perfil").click();
  await expect(page.getByRole("heading", { name: "Casa" })).toBeVisible();
  for (const nombre of ["Nómina", "Cartera"]) {
    await page.goto("/cuentas/nueva");
    await campo("Nombre").fill(nombre);
    await campo("Tipo").selectOption({ label: "Efectivo" });
    await campo("Saldo inicial").fill("5,000");
    await boton("Crear cuenta").click();
    await expect(page.getByRole("heading", { name: nombre })).toBeVisible();
  }

  // CP-26: el súper salió de Cartera y se registró en Nómina.
  await page.goto("/movimientos/nuevo");
  await campo("De dónde salió").selectOption({ label: "Nómina" });
  await campo("Monto (MXN)").fill("800");
  await campo("Categoría").selectOption({ label: "Alimentación" });
  await campo("Notas (opcional)").fill("Súper");
  await boton("Registrar gasto").click();
  await expect(page.getByText("Se registró el gasto de $800.00 MXN.")).toBeVisible();
  await page.goto("/movimientos");
  await renglon("Alimentación").getByRole("link").click();
  await foto(page, "1-movimiento");
  await enlace("Corregir").click();
  await expect(campo("De dónde salió").locator("option:checked")).toHaveText("Nómina");
  await expect(campo("Monto (MXN)")).toHaveValue("800.00");
  await expect(campo("Notas (opcional)")).toHaveValue("Súper");
  await expect(page.getByText("Ajuste", { exact: true })).toHaveCount(0);
  await boton("Guardar corrección").click();
  await expect(page.getByText("No cambiaste nada. Corrige lo que esté mal y guarda.")).toBeVisible();
  await campo("De dónde salió").selectOption({ label: "Cartera" });
  await foto(page, "2-corregir");
  await boton("Guardar corrección").click();
  await expect(page.getByText("Listo. Este es el movimiento correcto; el anterior quedó deshecho.")).toBeVisible();
  await expect(seccion("Qué pasó con este movimiento").locator("li")).toHaveCount(3);
  await expect(seccion("Cómo cambió tus saldos").getByText("Cartera")).toBeVisible();
  await foto(page, "3-corregido");
  await seccion("Qué pasó con este movimiento").getByRole("link").first().click();
  await expect(page.getByText("Corregido", { exact: true })).toBeVisible();
  await expect(enlace("Corregir")).toHaveCount(0);
  await page.goto(`${page.url().split("?")[0]}/corregir`);
  await expect(page).toHaveURL(/\/movimientos\/[0-9a-f-]+$/);
  await saldo("Nómina", "$5,000.00 MXN");
  await saldo("Cartera", "$4,200.00 MXN");

  // HU-10: una cena donde Luis debe 300 y el restaurante devuelve 200.
  await page.goto("/movimientos/nuevo");
  await campo("De dónde salió").selectOption({ label: "Cartera" });
  await campo("Monto (MXN)").fill("1000");
  await campo("Categoría").selectOption({ label: "Entretenimiento" });
  await campo("De quién es el gasto").selectOption({ label: "Compartido" });
  await boton("Agregar quién te debe").click();
  await campo("Quién te debe").fill("Luis");
  await boton("Agregar “Luis” como nueva").click();
  await campo("Cuánto te debe (MXN)").fill("300");
  await boton("Registrar gasto").click();
  await expect(page.getByText("Se registró el gasto de $1,000.00 MXN.")).toBeVisible();
  await page.goto("/movimientos");
  await renglon("Entretenimiento").getByRole("link").click();
  await page.waitForURL(/\/movimientos\/[0-9a-f-]{36}$/);
  const cena = page.url();
  await enlace("Deshacer o devolver").click();
  await expect(campo("Cómo se reparte")).toHaveCount(0);
  await campo("Cuánto (MXN)").fill("200");
  const queda = page.getByRole("list", { name: "Cómo queda" });
  await expect(queda.getByText("$300.00 MXN; ahora $240.00 MXN")).toBeVisible();
  await campo("Cómo se reparte").selectOption({ label: "Yo digo cuánto a cada quien" });
  await expect(page.getByText("Lo que le baja a cada quien suma $0.00 y debe sumar $200.00.")).toBeVisible();
  await campo("Cómo se reparte").selectOption({ label: "Primero a quien te debe" });
  await expect(queda.getByText("$300.00 MXN; ahora $100.00 MXN")).toBeVisible();
  await foto(page, "4-devolver");
  await boton("Deshacer").click();
  await expect(page.getByText("Listo. Se deshizo y los saldos ya cambiaron.")).toBeVisible();
  await expect(page.getByText("Deshecho en parte", { exact: true })).toBeVisible();
  await expect(page.getByText("Bajó $200.00 MXN por una devolución o corrección.")).toBeVisible();

  // Un cobro que entró a otra cuenta, y luego el gasto corregido conserva el cobro.
  await page.goto("/por-cobrar");
  await page.getByRole("list", { name: "Lo que te deben" }).locator("summary").first().click();
  await campo("A dónde llegó").selectOption({ label: "Nómina" });
  await boton("Registrar cobro").click();
  await expect(page.getByText("Nadie te debe.")).toBeVisible();
  await page.goto(cena);
  await seccion("Lo que te deben de este gasto").getByRole("link", { name: /^\$100\.00 MXN/ }).click();
  await expect(page.getByRole("heading", { name: "Luis te pagó" })).toBeVisible();
  await enlace("Corregir").click();
  await campo("A dónde llegó").selectOption({ label: "Cartera" });
  await boton("Guardar corrección").click();
  await expect(page.getByText("Listo. Este es el movimiento correcto; el anterior quedó deshecho.")).toBeVisible();
  await page.goto(`${cena}/corregir`);
  await expect(page.getByText("Aquí corriges los $800.00 MXN que quedan.")).toBeVisible();
  await expect(campo("Cuánto te debe (MXN)")).toHaveValue("100.00");
  await campo("De dónde salió").selectOption({ label: "Nómina" });
  await boton("Guardar corrección").click();
  await expect(page.getByText("Listo. Este es el movimiento correcto; el anterior quedó deshecho.")).toBeVisible();
  await expect(seccion("Lo que te deben de este gasto").getByText("Cobrada", { exact: true })).toBeVisible();
  await saldo("Nómina", "$4,200.00 MXN");
  await saldo("Cartera", "$4,300.00 MXN");
  await page.goto("/movimientos");
  await expect(page.getByText("5 movimientos")).toBeVisible();
  await expect(renglon("Corregido")).toHaveCount(0);
  await expect(renglon("Alimentación")).toHaveCount(1);
  await foto(page, "5-movimientos");
  await enlace("Mostrar correcciones (9)").click();
  await expect(page.getByText("14 movimientos")).toBeVisible();
  await expect(renglon("Alimentación")).toHaveCount(2);
  await page.getByRole("link", { name: "Pau", exact: true }).click();
  await expect(page).toHaveURL(/correcciones=1&miembro=/);
  await enlace("Ocultar correcciones").click();
  await expect(page).not.toHaveURL(/correcciones/);

  for (const ruta of ["corregir", "deshacer"]) expect((await page.goto(`/movimientos/11111111-1111-4111-8111-111111111111/${ruta}`))!.status()).toBe(404);
});
