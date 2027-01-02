/** Servicios, movimientos planeados, signos, etiquetas y archivos desde la pantalla (EP-5; EP-10 HU-02 a 04, 06, 10 y 13). */
import { expect, test } from "@playwright/test";
import { SEPTIMA_PERSONA } from "./ambiente";
import { foto } from "./foto";

const dia = (dias: number) => {
  const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City" }).format(new Date());
  return new Date(Date.parse(`${hoy}T00:00:00Z`) + dias * 86_400_000).toISOString().slice(0, 10);
};

test("un servicio, sus pagos planeados y un archivo", async ({ page }) => {
  test.setTimeout(120_000);
  page.setDefaultTimeout(10_000);
  const boton = (name: string) => page.getByRole("button", { name, exact: true });
  const enlace = (name: string) => page.getByRole("link", { name, exact: true });
  const campo = (nombre: string) => page.getByLabel(nombre, { exact: true });
  const aviso = (texto: string) => expect(page.getByText(texto).first()).toBeVisible();
  const saldo = async (monto: string) => {
    await page.goto("/cuentas");
    await expect(page.locator("main li").filter({ hasText: "Nómina" }).getByText(monto).first()).toBeVisible();
  };

  await page.goto("/entrar");
  await page.getByLabel("Correo").fill(SEPTIMA_PERSONA.correo);
  await page.getByLabel("Contraseña").fill(SEPTIMA_PERSONA.contrasena);
  await boton("Entrar").click();
  await page.getByLabel("Tu nombre").fill("Sol");
  await page.getByLabel("Nombre del perfil").fill("Casa");
  await campo("Nombre").fill("Alex");
  await boton("Crear mi perfil").click();
  await expect(page.getByRole("heading", { name: "Casa" })).toBeVisible();
  await page.goto("/cuentas/nueva");
  await campo("Nombre").fill("Nómina");
  await campo("Tipo").selectOption({ label: "Efectivo" });
  await campo("Saldo inicial").fill("5,000");
  await boton("Crear cuenta").click();
  await expect(page.getByRole("heading", { name: "Nómina" })).toBeVisible();

  // HU-01.
  await page.goto("/servicios");
  await aviso("Aún no registras servicios.");
  await enlace("Nuevo servicio").click();
  await campo("Nombre").fill("Internet");
  await campo("Qué es").selectOption({ label: "Internet" });
  await campo("A quién se le paga").fill("Telmex");
  await boton("Agregar “Telmex” como nueva").click();
  await campo("Cuánto se paga cada vez (MXN)").fill("549");
  await campo("Fecha del próximo pago").fill(dia(5));
  await campo("Con qué se paga (opcional)").selectOption({ label: "Nómina" });
  await campo("De quién es").selectOption({ label: "Compartido" });
  await campo("Qué tan necesario es").selectOption({ index: 1 });
  await foto(page, "1-servicio-nuevo");
  await boton("Crear servicio").click();
  await expect(page.getByRole("heading", { name: "Internet" })).toBeVisible();
  const servicio = page.url();

  // HU-06: se anota el próximo pago, con todo lleno.
  await page.getByRole("link", { name: /^Anotar el del/ }).click();
  await expect(campo("Cuánto esperas (MXN)")).toHaveValue("549.00");
  await expect(campo("Para cuándo")).toHaveValue(dia(5));
  await expect(campo("De quién es el gasto")).toHaveValue("compartido");
  await foto(page, "2-anotar-pago");
  const otra = await page.context().newPage();
  await otra.goto(`/movimientos/nuevo?servicio=${servicio.split("/").at(-1)}`);
  await boton("Anotar pago").click();
  await aviso("Listo. Se anotó el pago, sin cambiar tus saldos.");
  await saldo("$5,000.00 MXN");

  // HU-02 del servicio: cambia el importe y se actualiza lo planeado.
  await page.goto(`${servicio}/editar`);
  await campo("Cuánto se paga cada vez (MXN)").fill("599");
  await boton("Guardar cambios").click();
  await aviso("Un pago planeado tiene un monto distinto de $599.00 MXN, el importe de hoy.");
  await boton("Ponerles el importe de hoy").click();
  await expect(page.getByText("Un pago planeado tiene")).toHaveCount(0);
  await foto(page, "3-servicio");

  // Otro planeado, desde el formulario de siempre.
  await page.goto("/movimientos/nuevo");
  await page.getByText("Va a pasar", { exact: true }).click();
  await campo("De dónde va a salir").selectOption({ label: "Nómina" });
  await campo("Cuánto esperas (MXN)").fill("300");
  await campo("Categoría").selectOption({ label: "Alimentación" });
  await campo("De quién es el gasto").selectOption({ label: "Sol" });
  await boton("Anotar gasto").click();
  await aviso("Se anotó el gasto de $300.00 MXN");
  await page.getByText("Ingreso", { exact: true }).click();
  await page.getByText("Ya pasó", { exact: true }).click();
  await campo("A dónde llegó").selectOption({ label: "Nómina" });
  await campo("Monto (MXN)").fill("1000");
  await campo("Categoría").selectOption({ label: "Nómina" });
  await campo("De quién es el ingreso").selectOption({ label: "Sol" });
  await boton("Registrar ingreso").click();
  await aviso("Se registró el ingreso de $1,000.00 MXN.");

  // HU-08: lo que viene, aparte; y los signos (U-1).
  await page.goto("/movimientos");
  const porVenir = page.getByRole("list", { name: "Por venir" });
  await expect(porVenir.locator("li")).toHaveCount(2);
  await expect(porVenir.getByText("−$599.00 MXN")).toBeVisible();
  await expect(page.getByText("+$1,000.00 MXN")).toBeVisible();
  await foto(page, "4-movimientos");

  // HU-03: confirmar con lo que de verdad se cobró.
  await porVenir.getByRole("link").filter({ hasText: "Telmex" }).click();
  await enlace("Ya pasó").click();
  await expect(campo("Monto (MXN)")).toHaveValue("599.00");
  await expect(campo("Cuándo")).toHaveValue(dia(0));
  await campo("Monto (MXN)").fill("610");
  await boton("Confirmar gasto").click();
  await aviso("Listo. Se confirmó y los saldos ya cambiaron.");
  await aviso("$599.00 MXN el");

  // HU-13: etiqueta y archivo.
  await campo("Etiquetas (opcional)").fill("Casa");
  await boton("Guardar cambios").click();
  await expect(page.getByText("Guardado.")).toBeVisible();
  await expect(boton("Quitar la etiqueta Casa")).toBeVisible();
  await aviso("Se cambió el monto: antes $549.00 MXN, ahora $599.00 MXN.");
  await page.locator("input[type=file]").setInputFiles({ name: "recibo.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 prueba") });
  const archivo = enlace("recibo.pdf");
  await expect(archivo).toBeVisible();
  await foto(page, "5-movimiento");
  const visto = await page.request.get((await archivo.getAttribute("href"))!);
  expect([visto.status(), await visto.text()]).toEqual([200, "%PDF-1.4 prueba"]);
  await page.locator("input[type=file]").setInputFiles({ name: "nota.txt", mimeType: "text/plain", buffer: Buffer.from("x") });
  await aviso("Solo se adjuntan imágenes");
  await boton("Quitar recibo.pdf").click();
  await expect(archivo).toHaveCount(0);
  await saldo("$5,390.00 MXN");

  // RT-05: el mismo pago no se registra dos veces, y el rechazo lleva al que ya está.
  await otra.getByRole("button", { name: "Registrar pago" }).click();
  await expect(otra.getByText("Ese pago ya se generó para esa fecha.")).toBeVisible();
  await otra.getByRole("link", { name: "Ver el movimiento" }).click();
  await expect(otra).toHaveURL(/\/movimientos\/[0-9a-f-]{36}$/);
  await otra.close();

  await page.goto("/movimientos");
  await page.getByText("Filtrar", { exact: true }).first().click();
  await campo("Etiqueta").selectOption({ label: "Casa" });
  await boton("Aplicar").click();
  await expect(page.getByText("1 movimiento", { exact: true })).toBeVisible();

  // HU-04 y HU-10: anular y borrar.
  await page.goto("/movimientos");
  await porVenir.getByRole("link").first().click();
  await page.getByText("Ya no va a pasar").click();
  await boton("Borrar").click();
  await page.waitForURL(/\/movimientos$/);
  await expect(porVenir).toHaveCount(0);

  // HU-03, HU-05 y HU-07 del servicio.
  await page.goto("/servicios");
  await aviso("$599.00 MXN");
  await foto(page, "6-servicios");
  await enlace("Internet").or(page.getByRole("list", { name: "Tus servicios" }).getByRole("link")).first().click();
  await expect(page.getByRole("list", { name: "Pagos" }).getByText("$610.00 MXN")).toBeVisible();
  await page.getByText("Dar de baja", { exact: true }).first().click();
  await boton("Dar de baja").click();
  await aviso("Dado de baja");
  await boton("Reactivar").click();
  await expect(enlace("Ya lo pagué")).toBeVisible();

  // U-8: el servicio cobra en pesos aunque se pague con una cuenta en dólares; en cada pago se anota lo que salió.
  await page.goto("/cuentas/nueva");
  await campo("Nombre").fill("Ahorro en dólares");
  await campo("Tipo").selectOption({ label: "Efectivo" });
  await campo("Moneda").selectOption("USD");
  await campo("Saldo inicial").fill("100");
  await boton("Crear cuenta").click();
  await expect(page.getByRole("heading", { name: "Ahorro en dólares" })).toBeVisible();
  await page.goto(`${servicio}/editar`);
  await campo("Con qué se paga (opcional)").selectOption({ label: "Ahorro en dólares (USD)" });
  await expect(campo("Cuánto se paga cada vez (MXN)")).toHaveValue("599.00");
  await foto(page, "7-servicio-otra-moneda");
  await boton("Guardar cambios").click();
  await enlace("Ya lo pagué").click();
  await expect(campo("Cuánto salió (USD)")).toHaveValue("");
  await aviso("El servicio cobra $599.00 MXN. Pon lo que salió de la cuenta.");
  // Si se cambia de cuenta, lo propuesto cambia con ella.
  await campo("De dónde salió").selectOption({ label: "Nómina" });
  await expect(campo("Monto (MXN)")).toHaveValue("599.00");
  await campo("De dónde salió").selectOption({ label: "Ahorro en dólares (USD)" });
  await campo("Cuánto salió (USD)").fill("34.23");
  await aviso("Si el servicio cobró $599.00 MXN, el dólar salió a 17.4993 pesos.");
  await foto(page, "8-pago-otra-moneda");
  await boton("Registrar pago").click();
  await expect(page.getByRole("list", { name: "Pagos" }).getByText("$34.23 USD")).toBeVisible();
  // Lo planeado es un estimado.
  await page.goto("/cuentas");
  await campo("Pesos por dólar").fill("17.5");
  await boton("Guardar tipo de cambio").click();
  await aviso("17.5 pesos por dólar");
  await page.goto(servicio);
  await page.getByRole("link", { name: /^Anotar el del/ }).click();
  await expect(campo("Cuánto esperas (USD)")).toHaveValue("34.23");
  await aviso("El servicio cobra $599.00 MXN. Esto es un estimado, a 17.5 pesos por dólar.");
  await boton("Anotar pago").click();
  const planeado = page.getByRole("list", { name: "Por venir" }).locator("li");
  await expect(planeado).toContainText("Estimado");
  await foto(page, "9-servicio-estimado");
  await planeado.getByRole("link").click();
  await enlace("Ya pasó").click();
  await expect(campo("Cuánto salió (USD)")).toHaveValue("");
  await aviso("cerca de $34.23 USD");

  // U-9: un servicio nuevo con la fecha de su último pago, que ya estaba registrado.
  await page.goto("/movimientos/nuevo");
  await campo("De dónde salió").selectOption({ label: "Nómina" });
  await campo("Monto (MXN)").fill("420");
  await campo("Cuándo").fill(dia(-3));
  await campo("Categoría").selectOption({ label: "Servicios" });
  await campo("De quién es el gasto").selectOption({ label: "Sol" });
  await boton("Registrar gasto").click();
  await aviso("Se registró el gasto de $420.00 MXN.");
  await page.goto("/servicios/nuevo");
  await campo("Nombre").fill("Luz");
  await campo("Qué es").selectOption({ label: "Luz" });
  await campo("A quién se le paga").fill("CFE");
  await campo("Cuánto se paga cada vez (MXN)").fill("420");
  await campo("Qué pago recuerdas").selectOption({ label: "El último que ya pagué" });
  await campo("Fecha del último pago").fill(dia(-40));
  await aviso("No hay gastos cerca de esa fecha para enlazar.");
  await campo("Fecha del último pago").fill(dia(-2));
  const existente = campo("¿Ya está en tus movimientos? (opcional)");
  const opcion = existente.locator("option").filter({ hasText: "$420.00 MXN" });
  await expect(opcion).toHaveCount(1);
  await existente.selectOption(await opcion.getAttribute("value"));
  await campo("De quién es").selectOption({ label: "Sol" });
  await campo("Qué tan necesario es").selectOption({ index: 1 });
  await foto(page, "10-servicio-ultimo-pago");
  await boton("Crear servicio").click();
  await expect(page.getByRole("heading", { name: "Luz" })).toBeVisible();
  await expect(page.getByRole("list", { name: "Pagos" }).locator("li")).toHaveCount(1);
  await expect(page.getByRole("list", { name: "Pagos" })).toContainText("$420.00 MXN");
  await foto(page, "11-servicio-enlazado");
});
