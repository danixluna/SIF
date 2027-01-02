/** Deudas, tarjetas de crédito e inversiones desde la pantalla (EP-4 y EP-3 HU-08 y HU-09). */
import { expect, test } from "@playwright/test";
import { hoy } from "../../src/lib/fechas";
import { QUINTA_PERSONA } from "./ambiente";
import { foto } from "./foto";

/** El día del mes, a tantos días de hoy. */
const dia = (desde: number) => String(new Date(Date.parse(`${hoy()}T00:00:00Z`) + desde * 86_400_000).getUTCDate());

test("una tarjeta de crédito con su pago mínimo, un préstamo y una inversión", async ({ page }) => {
  test.setTimeout(120_000);
  page.setDefaultTimeout(10_000);
  const boton = (name: string) => page.getByRole("button", { name, exact: true });
  const enlace = (name: string) => page.getByRole("link", { name, exact: true });
  const seccion = (name: string | RegExp) => page.locator("[data-slot=card]").filter({ has: page.getByRole("heading", { name, exact: true }) });
  const campo = (nombre: string) => page.getByLabel(nombre, { exact: true });
  const avisos = page.getByRole("list", { name: "Avisos" });

  await page.goto("/entrar");
  await page.getByLabel("Correo").fill(QUINTA_PERSONA.correo);
  await page.getByLabel("Contraseña").fill(QUINTA_PERSONA.contrasena);
  await boton("Entrar").click();
  await page.getByLabel("Tu nombre").fill("Ale");
  await page.getByLabel("Nombre del perfil").fill("Hogar");
  await campo("Nombre").fill("Sam");
  await boton("Crear mi perfil").click();
  await expect(page.getByRole("heading", { name: "Hogar" })).toBeVisible();
  await page.goto("/cuentas/nueva");
  await campo("Nombre").fill("Nómina");
  await campo("Tipo").selectOption({ label: "Efectivo" });
  await campo("Saldo inicial").fill("20,000");
  await boton("Crear cuenta").click();
  await expect(page.getByRole("heading", { name: "Nómina" })).toBeVisible();

  // La tarjeta cortó ayer y vence en dos días: con el saldo de ese corte, SIF ya puede calcular el mínimo y avisar.
  await enlace("Deudas").click();
  await enlace("Nueva deuda").click();
  await campo("Nombre").fill("Oro");
  await campo("De qué banco es").fill("Banco Azul");
  await campo("Día de corte").fill(dia(-1));
  await campo("Día límite de pago").fill(dia(2));
  await campo("Límite de crédito").fill("30,000");
  await campo("Cuánto se debe").fill("12,000");
  await foto(page, "1-nueva-tarjeta");
  await boton("Usar la fecha del corte").click();
  await boton("Crear deuda").click();
  await expect(page.getByRole("heading", { name: "Oro" })).toBeVisible();
  const estado = seccion(/^Estado de cuenta del/);
  await expect(estado.getByText("Pendiente", { exact: true })).toBeVisible();
  await expect(estado.getByText("$375.00 MXN").first()).toBeVisible();
  await expect(seccion("Cuánto se debe").getByText("$18,000.00 MXN")).toBeVisible();
  await page.reload();
  await expect(avisos.getByText(/^Faltan \$375.00 MXN para el pago mínimo de Oro\. Vence el/)).toBeVisible();

  // El banco pide otra cosa.
  await campo("Pago mínimo").fill("1,322.78");
  await campo("Para no generar intereses (opcional)").fill("12,150");
  await campo("Saldo al corte (opcional)").fill("12,150");
  await boton("Confirmar").click();
  await expect(estado.getByText("Pago mínimo confirmado")).toBeVisible();
  await expect(estado.getByText(/El banco dice \$150.00 MXN más que SIF/)).toBeVisible();
  await expect(avisos.getByText(/Faltan \$1,322.78 MXN/)).toBeVisible();
  await foto(page, "2-tarjeta");
  await enlace("cuadra la deuda con ese saldo").click();
  await expect(campo("Cuánto se debe (MXN)")).toHaveValue("12150.00");
  await boton("Cuadrar").click();
  await expect(page.getByText("Se registró un ajuste de +$150.00 MXN.")).toBeVisible();
  await expect(estado.getByText(/El banco dice/)).toHaveCount(0);

  // HU-08 y HU-03: un cargo, un pago que cubre el mínimo y uno que se pasa.
  await campo("Cuánto (MXN)").fill("50");
  await campo("Qué te cobraron").selectOption({ label: "Una comisión u otro cargo" });
  await boton("Registrar cargo").click();
  await expect(page.getByText("Se registró el cargo de $50.00 MXN.")).toBeVisible();
  await enlace("Registrar pago").click();
  await expect(campo("A dónde llegó").locator("option:checked")).toHaveText("Oro");
  await expect(campo("Categoría").locator("option:checked")).toHaveText("Deuda");
  await campo("De dónde salió").selectOption({ label: "Nómina" });
  await campo("Monto (MXN)").fill("13,000");
  await expect(page.getByText("$800.00 MXN a favor")).toBeVisible();
  await campo("Monto (MXN)").fill("2,200");
  await expect(page.getByText("$10,000.00 MXN", { exact: true })).toBeVisible();
  await foto(page, "3-pago");
  await boton("Registrar transferencia").click();
  await expect(page.getByText("Se registró la transferencia de $2,200.00 MXN.")).toBeVisible();
  await expect(avisos).toHaveCount(0);

  // El cashback llega a la tarjeta; al elegirla solo se ofrece lo que acepta.
  await page.goto("/movimientos/nuevo?tipo=Ingreso");
  await campo("A dónde llegó").selectOption({ label: "Nómina" });
  await campo("Categoría").selectOption({ label: "Rendimientos" });
  await campo("A dónde llegó").selectOption({ label: "Oro" });
  await expect(campo("Categoría").locator("option")).toHaveText(["Elige una", "Cashback", "Contracargos", "Reembolsos"]);
  await expect(campo("Categoría")).toHaveValue("");
  await campo("Categoría").selectOption({ label: "Cashback" });
  await campo("Monto (MXN)").fill("3.6");
  await campo("Notas (opcional)").fill("Rendimientos de otra cuenta");
  await foto(page, "3b-cashback");
  await boton("Registrar ingreso").click();
  await expect(page.getByText("Se registró el ingreso de $3.60 MXN.")).toBeVisible();
  await page.goto("/movimientos");
  await page.getByRole("link", { name: /Cashback/ }).first().click();
  await expect(campo("Categoría").locator("option")).toHaveText(["Cashback", "Contracargos", "Reembolsos"]);
  await foto(page, "3c-cashback-detalle");
  // Se deshace para no mover las cuentas de lo que sigue.
  await enlace("Deshacer o devolver").click();
  await boton("Deshacer").click();
  await expect(page.getByText("Listo. Se deshizo y los saldos ya cambiaron.")).toBeVisible();

  // Un préstamo con pago fijo.
  await page.goto("/deudas/nueva");
  await campo("Qué es").selectOption({ label: "Préstamo de un familiar" });
  await campo("Nombre").fill("Tía Rosa");
  await campo("A quién se le debe").fill("Rosa");
  await campo("Cuánto recibiste").fill("12000");
  await campo("Cuánto se debe").fill("12000");
  await campo("Cobra intereses").check();
  await campo("Tasa anual (%, opcional)").fill("24");
  await campo("Cada cuándo se paga").selectOption({ label: "Cada mes" });
  await campo("Cuántos pagos faltan (opcional)").fill("12");
  await boton("Calcular cada pago").click();
  await expect(campo("De cuánto es cada pago (opcional)")).toHaveValue("1134.72");
  await foto(page, "4-prestamo");
  await boton("Crear deuda").click();
  await expect(page.getByRole("heading", { name: "Tía Rosa" })).toBeVisible();
  await enlace("Editar deuda").click();
  await expect(campo("De cuánto es cada pago (opcional)")).toHaveValue("1134.72");
  await campo("Nombre").fill("Préstamo de Rosa");
  await boton("Guardar cambios").click();
  await expect(page.getByRole("heading", { name: "Préstamo de Rosa" })).toBeVisible();

  await page.goto("/deudas");
  await expect(seccion("Se debe en total").getByText("$22,000.00 MXN").first()).toBeVisible();
  const oro = page.getByRole("list", { name: "Tus deudas" }).locator("li").filter({ hasText: "Banco Azul" });
  await expect(oro.getByText("Mínimo cubierto")).toBeVisible();
  await foto(page, "5-deudas");
  await campo("Tipo").selectOption({ label: "Tarjeta de crédito" });
  await boton("Filtrar").click();
  await expect(page.getByText("Préstamo de Rosa")).toHaveCount(0);

  // EP-3 HU-08 y HU-09.
  await page.goto("/inversiones/nueva");
  await campo("Nombre").fill("CETES");
  await campo("Institución").selectOption({ index: 1 });
  await campo("Cómo la registras").selectOption({ label: "La compro con dinero de una cuenta" });
  await campo("De qué cuenta sale").selectOption({ label: "Nómina" });
  await campo("Cuánto compras (MXN)").fill("5000");
  await boton("Crear inversión").click();
  await expect(page.getByRole("heading", { name: "CETES" })).toBeVisible();
  await campo("Cuánto vale (MXN)").fill("5,100");
  await boton("Actualizar valor").click();
  await expect(page.getByText("Subió $100.00 MXN.")).toBeVisible();
  await expect(seccion("Cuánto vale").getByText("$100.00 MXN", { exact: true })).toBeVisible();
  await foto(page, "6-inversion");
  await page.goto("/cuentas");
  await expect(page.getByText("−$4,100.00 MXN")).toBeVisible(); // 12,800 + 5,100 − 22,000
  await foto(page, "7-cuentas");
  // Registrar el plástico desde la deuda ya propone crédito.
  await enlace("Oro").click();
  await enlace("Registrar tarjeta").click();
  await expect(campo("Tipo").locator("option:checked")).toHaveText("Crédito");
  await expect(campo("Carga a").locator("option:checked")).toHaveText("Oro");
});
