/** Compras a meses, ciclo por días y archivar deudas desde la pantalla (T-1 a T-4). */
import { expect, test } from "@playwright/test";
import { hoy } from "../../src/lib/fechas";
import { SEXTA_PERSONA } from "./ambiente";
import { foto } from "./foto";

const fecha = (desde: number) => new Date(Date.parse(`${hoy()}T00:00:00Z`) + desde * 86_400_000).toISOString().slice(0, 10);

test("una tarjeta que corta cada 28 días, con compras a meses, y una deuda que se archiva", async ({ page }) => {
  test.setTimeout(120_000);
  page.setDefaultTimeout(10_000);
  const boton = (name: string) => page.getByRole("button", { name, exact: true });
  const enlace = (name: string) => page.getByRole("link", { name, exact: true });
  const seccion = (name: string | RegExp) => page.locator("[data-slot=card]").filter({ has: page.getByRole("heading", { name, exact: true }) });
  const campo = (nombre: string) => page.getByLabel(nombre, { exact: true });

  await page.goto("/entrar");
  await page.getByLabel("Correo").fill(SEXTA_PERSONA.correo);
  await page.getByLabel("Contraseña").fill(SEXTA_PERSONA.contrasena);
  await boton("Entrar").click();
  await page.getByLabel("Tu nombre").fill("Noa");
  await page.getByLabel("Nombre del perfil").fill("Casa");
  await campo("Nombre").fill("Sam");
  await boton("Crear mi perfil").click();
  await expect(page.getByRole("heading", { name: "Casa" })).toBeVisible();

  // T-2: cortó ayer y corta cada 28 días.
  await page.goto("/deudas/nueva");
  await campo("Nombre").fill("Plata");
  await campo("De qué banco es").fill("Banco Verde");
  await campo("Cada cuándo corta").selectOption({ label: "Cada cierto número de días" });
  await campo("Cada cuántos días").fill("28");
  await campo("Fecha de uno de sus cortes").fill(fecha(-29));
  await campo("Días para pagar después del corte").fill("15");
  await campo("Límite de crédito").fill("30,000");
  await campo("Cuánto se debe").fill("3,000");
  await boton("Usar la fecha del corte").click();
  await expect(campo("Al día")).toHaveValue(fecha(-1));
  await foto(page, "m1-ciclo");
  await boton("Crear deuda").click();
  await expect(page.getByRole("heading", { name: "Plata" })).toBeVisible();
  const condiciones = seccion("Condiciones");
  await expect(condiciones.getByText("Cada 28 días")).toBeVisible();
  await expect(condiciones.getByText("15 días después del corte")).toBeVisible();

  // T-1: una compra nueva a 3 meses, como un solo gasto.
  await seccion("Cuánto se debe").getByRole("link", { name: "Registrar compra" }).click();
  await campo("Monto (MXN)").fill("2,000");
  await campo("A cuántos meses sin intereses (opcional)").fill("3");
  await expect(page.getByText(/3 mensualidades de \$666.67 MXN/)).toBeVisible();
  await campo("Categoría").selectOption({ label: "Otro" });
  await campo("Notas (opcional)").fill("Refrigerador");
  await foto(page, "m2-compra");
  await boton("Registrar gasto").click();
  await expect(page.getByText("Se registró el gasto de $2,000.00 MXN.")).toBeVisible();
  await page.goto("/deudas");
  await enlace("Plata").click();
  await expect(seccion("Cuánto se debe").getByText("$25,000.00 MXN")).toBeVisible();
  const lista = page.getByRole("list", { name: "Compras a meses" });
  await expect(lista.getByText("1 de 3")).toBeVisible();

  // Una que ya había empezado y que ya está en el saldo: toca en el corte de ayer.
  await page.getByText("Agregar una que ya había empezado").click();
  await campo("Qué compraste").fill("Tele");
  await campo("Total de la compra (MXN)").fill("6,000");
  await campo("A cuántos meses").fill("6");
  await campo("Cuántas mensualidades faltan").fill("2");
  await campo("La siguiente llega en el corte del").selectOption("ultimo");
  await boton("Agregar compra").click();
  await expect(page.getByText("Se registró. Faltan $2,000.00 MXN, que ya estaban en lo que se debe.")).toBeVisible();
  await expect(lista.getByText("6 de 6")).toBeVisible();
  const estado = seccion(/^Estado de cuenta del/);
  await expect(estado.getByText("Mensualidades de este corte")).toBeVisible();
  await expect(estado.getByText("Para no generar intereses, estimado")).toBeVisible();
  await foto(page, "m3-tarjeta");

  // El detalle del movimiento, corregir los meses y adelantar.
  await lista.getByRole("link", { name: "Refrigerador" }).click();
  await expect(page.getByText(/^0 de 3 mensualidades cobradas/)).toBeVisible();
  await enlace("Corregir").click();
  await expect(campo("A cuántos meses sin intereses (opcional)")).toHaveValue("3");
  await campo("A cuántos meses sin intereses (opcional)").fill("4");
  await boton("Guardar corrección").click();
  await expect(page.getByText("Listo. Este es el movimiento correcto; el anterior quedó deshecho.")).toBeVisible();
  await foto(page, "m4-movimiento");
  await enlace("Ver en Plata").click();
  await expect(lista.getByText("1 de 4")).toBeVisible();
  await lista.locator("li").filter({ hasText: "Refrigerador" }).getByText("Cambiar").click();
  await boton("Adelantar lo que falta").click();
  await expect(lista.getByText("Adelantada")).toBeVisible();

  // T-4 y T-3: una deuda ya empezada; al liquidarla deja de ofrecerse y se archiva.
  await page.goto("/deudas/nueva");
  await campo("Qué es").selectOption({ label: "Compra a meses sin intereses" });
  await expect(page.getByText(/Si la compra se hizo con una tarjeta de crédito/)).toBeVisible();
  await campo("Nombre").fill("Lavadora");
  await campo("A quién se le debe").fill("Tienda");
  await campo("Cuánto recibiste").fill("2,000");
  await campo("Cuánto se debe").fill("666.66");
  await boton("Crear deuda").click();
  await expect(seccion("Condiciones").getByText("$1,333.34 MXN")).toBeVisible();
  await expect(seccion("Cuánto se debe").getByText("$0.00 MXN")).toBeVisible();
  await enlace("Editar deuda").click();
  await expect(campo("Ya pagado antes de SIF (opcional)")).toHaveValue("1333.34");
  await campo("Cuánto recibiste").fill("2,100");
  await boton("Guardar cambios").click();
  await expect(seccion("Condiciones").getByText("$2,100.00 MXN")).toBeVisible();
  await campo("Cuánto se debe (MXN)").fill("0");
  await campo("Nota").fill("Ya se pagó");
  await boton("Cuadrar").click();
  await expect(page.getByText("Liquidada", { exact: true })).toBeVisible();
  await expect(enlace("Registrar pago")).toHaveCount(0);
  await page.goto("/movimientos/nuevo");
  await expect(campo("De dónde salió").locator("option")).toHaveText(["Elige una", "Plata"]);
  await page.goto("/deudas?estado=Liquidada");
  await enlace("Lavadora").click();
  await boton("Archivar deuda").click();
  await expect(page.getByText("Archivada", { exact: true })).toBeVisible();
  await foto(page, "m5-archivada");
  await page.goto("/deudas?estado=Archivada");
  await enlace("Lavadora").click();
  await boton("Recuperar").click();
  await expect(page.getByText("Liquidada", { exact: true })).toBeVisible();
});
