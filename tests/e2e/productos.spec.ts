/** Flujo de la segunda parte del Sprint 1: EP-3 (cuentas, apartados y tarjetas) y EP-2 (contrapartes). */
import { expect, test } from "@playwright/test";
import { OTRA_PERSONA } from "./ambiente";
import { foto } from "./foto";

test("registrar cuentas, apartados, tarjetas y contrapartes", async ({ page }) => {
  test.setTimeout(90_000);
  const boton = (name: string) => page.getByRole("button", { name, exact: true });
  const seccion = (name: string) => page.locator("[data-slot=card]").filter({ has: page.getByRole("heading", { name, exact: true }) });
  const cifra = (nombre: string) => page.locator("dl > div").filter({ has: page.getByText(nombre, { exact: true }) }).locator("dd");

  await page.goto("/entrar");
  await page.getByLabel("Correo").fill(OTRA_PERSONA.correo);
  await page.getByLabel("Contraseña").fill(OTRA_PERSONA.contrasena);
  await boton("Entrar").click();
  await page.getByLabel("Tu nombre").fill("Luna");
  await page.getByLabel("Nombre del perfil").fill("Casa");
  await page.getByLabel("Nombre", { exact: true }).fill("Alex");
  await boton("Crear mi perfil").click();
  await expect(page.getByRole("heading", { name: "Casa" })).toBeVisible();

  // HU-01 y HU-10: una cuenta mancomunada en una institución que no estaba en el catálogo.
  await page.goto("/");
  await expect(page).toHaveURL(/\/cuentas$/);
  await expect(page.getByText("Empieza por registrar dónde está tu dinero")).toBeVisible();
  await page.getByRole("link", { name: "Nueva cuenta" }).click();
  await page.getByLabel("Nombre", { exact: true }).fill("Ahorro común");
  await page.getByLabel("Institución", { exact: true }).selectOption({ label: "Otra (agregar)" });
  await page.getByLabel("Nombre de la institución").fill("Caja Popular de Prueba");
  await page.getByLabel("Qué es").selectOption({ label: "Otro" });
  await page.getByLabel("De quién es").selectOption({ label: "De varias personas (mancomunada)" });
  await expect(page.getByLabel("Luna")).toHaveValue("50.00");
  await page.getByLabel("Luna").fill("60");
  await page.getByLabel("Saldo inicial").fill("12,000.50");
  await boton("Crear cuenta").click();
  await expect(page.getByText("Los porcentajes suman 110.00 % y deben sumar 100 %.")).toBeVisible();
  await expect(page.getByLabel("Saldo inicial")).toHaveValue("12,000.50");
  await page.getByLabel("Alex").fill("40");
  await foto(page, "1-cuenta-nueva");
  await boton("Crear cuenta").click();
  await expect(page.getByRole("heading", { name: "Ahorro común" })).toBeVisible();
  await expect(page.getByText("Bancaria · Caja Popular de Prueba · Luna 60.00 %, Alex 40.00 %")).toBeVisible();
  await expect(cifra("Total")).toHaveText("$12,000.50 MXN");

  // HU-05 a HU-07.
  await page.getByLabel("Nombre del apartado").fill("Viaje");
  await page.getByLabel("Reservar ahora").fill("20000");
  await boton("Crear apartado").click();
  await expect(page.getByText("No alcanza: la cuenta tiene disponible $12,000.50 MXN.")).toBeVisible();
  await page.getByLabel("Reservar ahora").fill("3000");
  await boton("Crear apartado").click();
  await expect(page.getByText("Apartado creado.")).toBeVisible();
  await expect(page.getByLabel("Nombre del apartado")).toHaveValue("");
  await expect(cifra("Disponible")).toHaveText("$9,000.50 MXN");
  await page.getByLabel("De", { exact: true }).selectOption({ label: "Viaje" });
  await page.getByLabel("A", { exact: true }).selectOption({ label: "Ahorro común (disponible)" });
  await page.getByLabel("Monto (MXN)").fill("500");
  await boton("Mover").click();
  await expect(page.getByText("Dinero movido.")).toBeVisible();
  await expect(cifra("Reservado")).toHaveText("$2,500.00 MXN");
  await expect(cifra("Total")).toHaveText("$12,000.50 MXN");

  // HU-15.
  await page.getByLabel("Saldo real (MXN)").fill("11,900.50");
  await page.getByLabel("Nota").fill("Comisión que faltaba");
  await boton("Cuadrar").click();
  await expect(page.getByText("Se registró un ajuste de −$100.00 MXN.")).toBeVisible();
  await expect(cifra("Total")).toHaveText("$11,900.50 MXN");

  // HU-12 a HU-14.
  await page.getByRole("link", { name: "Registrar tarjeta" }).click();
  await page.getByLabel("Quién la usa").selectOption({ label: "Alex" });
  await page.getByLabel("Últimos 4 dígitos").fill("0042");
  await page.getByLabel("Alias (opcional)").fill("La azul");
  await boton("Registrar tarjeta").click();
  await expect(page.getByText("Tarjeta registrada.")).toBeVisible();
  await expect(page.getByText("La usa Alex · Carga a Ahorro común, de Luna y Alex")).toBeVisible();
  await foto(page, "4-tarjetas");
  await page.getByRole("navigation", { name: "Filtrar por miembro" }).getByRole("link", { name: "Luna" }).click();
  await expect(page.getByText("Luna no usa ninguna tarjeta activa.")).toBeVisible();

  // HU-02 a HU-04.
  await page.getByRole("link", { name: "Cuentas" }).click();
  await page.getByRole("link", { name: "Ahorro común" }).click();
  await expect(page.getByText("La azul · Débito física •••• 0042 · la usa Alex")).toBeVisible();
  await foto(page, "2-cuenta");
  await page.getByRole("link", { name: "Editar cuenta" }).click();
  await expect(page.getByText("Dejar su saldo en 0; hoy tiene $11,900.50 MXN.")).toBeVisible();
  await expect(page.getByLabel("Luna")).toHaveValue("60.00");
  await page.getByLabel("Esta cuenta genera rendimiento").check();
  await page.getByLabel("Tasa anual (%)").fill("13.25");
  await page.getByLabel("Pago").selectOption({ label: "Mensual" });
  await boton("Guardar rendimiento").click();
  await expect(page.getByText("Guardado.")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Tasa anual (%)")).toHaveValue("13.25");
  await expect(page.getByLabel("Pago")).toHaveValue("Mensual");
  await foto(page, "5-cuenta-editar");
  await page.getByLabel("Nombre", { exact: true }).fill("Ahorro de la casa");
  await boton("Guardar cambios").click();
  await expect(page.getByRole("heading", { name: "Ahorro de la casa" })).toBeVisible();

  // HU-11: dólares, tipo de cambio y la parte de cada quien.
  await page.getByRole("link", { name: "Cuentas" }).click();
  await page.getByRole("link", { name: "Nueva cuenta" }).click();
  await page.getByLabel("Nombre", { exact: true }).fill("Dólares en efectivo");
  await page.getByLabel("Tipo", { exact: true }).selectOption({ label: "Efectivo" });
  await expect(page.getByLabel("Institución", { exact: true })).toHaveCount(0);
  await page.getByLabel("Moneda").selectOption("USD");
  await page.getByLabel("Saldo inicial").fill("100");
  await boton("Crear cuenta").click();
  await expect(cifra("Total")).toHaveText("$100.00 USD");
  await page.getByRole("link", { name: "Cuentas" }).click();
  await expect(seccion("Total del hogar en dólares")).toBeVisible();
  await page.getByLabel("Pesos por dólar").fill("18.5");
  await boton("Guardar tipo de cambio").click();
  await expect(seccion("Total del hogar")).toBeVisible(); // ya no va por moneda
  await expect(cifra("Patrimonio neto")).toHaveText("$13,750.50 MXN");
  await foto(page, "3-cuentas");
  await page.getByRole("link", { name: "Alex", exact: true }).click();
  await expect(cifra("Patrimonio neto")).toHaveText("$4,760.20 MXN");

  // HU-03: se cuadra en 0, se desactiva y se reactiva.
  await page.goto("/cuentas");
  await page.getByRole("link", { name: "Dólares en efectivo" }).click();
  await page.getByLabel("Saldo real (USD)").fill("0");
  await page.getByLabel("Nota").fill("Se gastaron");
  await boton("Cuadrar").click();
  await expect(cifra("Total")).toHaveText("$0.00 USD");
  await page.getByRole("link", { name: "Editar cuenta" }).click();
  await boton("Desactivar").click();
  await expect(boton("Reactivar")).toBeVisible();
  await page.getByRole("link", { name: "Cuentas" }).click();
  await expect(page.getByRole("link", { name: "Dólares en efectivo" })).toHaveCount(0);
  await page.getByRole("link", { name: "Incluir inactivas (1)" }).click();
  await expect(page.getByRole("link", { name: "Dólares en efectivo" })).toBeVisible();

  // EP-2.
  await page.getByRole("link", { name: "Contrapartes" }).click();
  const alta = seccion("Nueva contraparte");
  for (const [nombre, tipo, alias] of [["José Pérez", "Persona", "Pepe"], ["Telmex", "Empresa", ""]] as const) {
    await alta.getByLabel("Nombre").fill(nombre);
    await alta.getByLabel("Tipo").selectOption({ label: tipo });
    await alta.getByLabel("Alias (opcional)").fill(alias);
    await boton("Agregar contraparte").click();
    await expect(page.getByText(`Se agregó ${nombre}.`)).toBeVisible();
    await expect(alta.getByLabel("Nombre")).toHaveValue("");
  }
  await alta.getByLabel("Nombre").fill("jose perez");
  await boton("Agregar contraparte").click();
  await expect(page.getByText("Ya hay una contraparte activa con ese nombre")).toBeVisible();
  await foto(page, "6-contrapartes");
  await page.getByLabel("Buscar por nombre o alias").fill("jose");
  await boton("Buscar").click();
  const fila = page.locator("details");
  await expect(fila).toHaveCount(1);
  await fila.locator("summary").click();
  await boton("Desactivar").click();
  await expect(page.getByText("Ninguna coincide con la búsqueda.")).toBeVisible();
  await page.getByLabel("Incluir inactivas").check();
  await boton("Buscar").click();
  await fila.locator("summary").click();
  await boton("Reactivar").click();
  await expect(boton("Desactivar")).toBeVisible();

  // Un Id ajeno o mal escrito no existe.
  for (const id of ["11111111-1111-4111-8111-111111111111", "x"]) expect((await page.goto(`/cuentas/${id}`))!.status()).toBe(404);
});
