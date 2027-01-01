/** Flujo de la primera parte del Sprint 1: EP-1 y EP-12 HU-01, desde que la persona entra por primera vez. */
import { expect, test, type Page } from "@playwright/test";
import { PERSONA } from "./ambiente";

// CAPTURAS=carpeta guarda una imagen de cada pantalla.
const foto = async (pagina: Page, nombre: string) => {
  if (process.env.CAPTURAS) {
    await pagina.screenshot({ path: `${process.env.CAPTURAS}/${nombre}.png`, fullPage: true });
    const escritorio = pagina.viewportSize()!;
    await pagina.setViewportSize({ width: 375, height: 740 });
    await pagina.screenshot({ path: `${process.env.CAPTURAS}/${nombre}-telefono.png`, fullPage: true });
    await pagina.setViewportSize(escritorio);
  }
};

test("dar de alta el perfil, los miembros, el reparto y las categorías", async ({ page }) => {
  await page.goto("/reparto");
  await expect(page).toHaveURL(/\/entrar\?siguiente=%2Freparto/);
  await page.getByLabel("Correo").fill(PERSONA.correo);
  await page.getByLabel("Contraseña").fill("otra");
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page.getByText("El correo o la contraseña no coinciden.")).toBeVisible();
  await foto(page, "1-entrar");
  await page.getByLabel("Correo").fill(PERSONA.correo);
  await page.getByLabel("Contraseña").fill(PERSONA.contrasena);
  await page.getByRole("button", { name: "Entrar" }).click();

  // Sin perfil, cualquier sección lleva a configurarlo (HU-01, HU-04).
  await expect(page).toHaveURL(/\/perfil\/nuevo$/);
  await expect(page.getByLabel("Nombre de usuario")).toHaveValue("luna");
  await page.getByLabel("Tu nombre").fill("Luna");
  await page.getByLabel("Nombre del perfil").fill("Casa");
  await page.getByLabel("Nombre", { exact: true }).fill("luna");
  await page.getByRole("button", { name: "Crear mi perfil" }).click();
  await expect(page.getByText("Ya hay un miembro activo con ese nombre.")).toBeVisible();
  await expect(page.getByLabel("Nombre del perfil")).toHaveValue("Casa"); // el rechazo no borra lo capturado
  await page.getByLabel("Nombre", { exact: true }).fill("Alex");
  await foto(page, "2-perfil-nuevo");
  await page.getByRole("button", { name: "Crear mi perfil" }).click();
  await expect(page.getByRole("heading", { name: "Casa" })).toBeVisible();
  await expect(page.getByText("Luna 50.00 % · Alex 50.00 %")).toBeVisible();

  // HU-05 y D7: la persona nueva entra al reparto con partes iguales.
  await page.getByRole("link", { name: "Agregar miembro" }).click();
  await page.getByLabel("Nombre", { exact: true }).fill("Sam");
  await expect(page.getByLabel("Luna")).toHaveValue("33.34");
  await page.getByLabel("Luna").fill("40");
  await expect(page.getByText("Suma 106.66 %, debe ser 100 %")).toBeVisible();
  await page.getByRole("button", { name: "Agregar miembro" }).click();
  await expect(page.getByText("Los porcentajes suman 106.66 % y deben sumar 100 %.")).toBeVisible();
  await page.getByRole("button", { name: "Partes iguales" }).click();
  await foto(page, "3-miembro-nuevo");
  await page.getByRole("button", { name: "Agregar miembro" }).click();
  await expect(page.getByText("Luna 33.34 % · Alex 33.33 % · Sam 33.33 %")).toBeVisible();

  // HU-06: pasar el rol Principal y devolverlo.
  for (const [nombre, otro] of [["Alex", "Luna"], ["Luna", "Alex"]] as const) {
    await page.getByRole("link", { name: `Editar a ${nombre}` }).click();
    await page.getByLabel("Rol").selectOption("Principal");
    await page.getByRole("button", { name: "Guardar cambios" }).click();
    await expect(page.getByRole("listitem").filter({ hasText: nombre })).toContainText("Principal");
    await expect(page.getByRole("listitem").filter({ hasText: otro })).toContainText("Pareja");
  }

  // EP-12 HU-01: una regla programada, y HU-07: desactivar la quita.
  await page.getByRole("link", { name: "Reparto" }).click();
  await expect(page.getByRole("heading", { name: "Nueva regla" })).toBeVisible();
  await page.getByLabel("Luna").fill("60");
  await page.getByLabel("Alex").fill("30");
  await page.getByLabel("Sam").fill("10");
  await page.getByLabel("Vigente desde").fill("2099-02-01");
  await page.getByRole("button", { name: "Guardar regla" }).click();
  await expect(page.getByText("Regla guardada.")).toBeVisible();
  await expect(page.getByText("Programada")).toBeVisible();
  await foto(page, "4-reparto");

  await page.getByRole("link", { name: "Perfil" }).click();
  await page.getByRole("link", { name: "Editar a Sam" }).click();
  await expect(page.getByText("Se quita lo programado para después (1 de febrero de 2099)")).toBeVisible();
  await foto(page, "5-miembro");
  await page.getByRole("button", { name: "Desactivar" }).click();
  await expect(page.getByText("Luna 50.00 % · Alex 50.00 %")).toBeVisible();
  await expect(page.getByText("Sam", { exact: true })).toHaveCount(0);
  await page.getByRole("link", { name: "Incluir inactivos (1)" }).click();
  await expect(page.getByText("Sam", { exact: true })).toBeVisible();
  await foto(page, "6-perfil");

  // HU-08 a HU-10.
  await page.getByRole("link", { name: "Categorías" }).click();
  await expect(page.getByRole("heading", { name: "Nueva categoría" })).toBeVisible();
  await page.getByLabel("Nombre", { exact: true }).first().fill("Gasolina");
  await page.getByLabel("Dentro de").selectOption({ label: "Transporte" });
  await expect(page.getByLabel("Ingreso")).toBeDisabled();
  await page.getByRole("button", { name: "Crear categoría" }).click();
  await expect(page.getByText("Se creó Gasolina.")).toBeVisible();
  await expect(page.getByLabel("Nombre", { exact: true }).first()).toHaveValue("");
  await expect(page.getByLabel("Dentro de")).toHaveValue(/.+/); // sigue en Transporte, para agregar otra
  const transporte = page.locator("details").filter({ hasText: "Transporte" });
  await transporte.locator("summary").click();
  await foto(page, "7-categorias");
  await transporte.getByRole("button", { name: "Desactivar" }).click();
  await expect(page.getByRole("link", { name: "Incluir inactivas (2)" })).toBeVisible();

  await page.getByRole("button", { name: "Salir" }).click();
  await expect(page).toHaveURL(/\/entrar$/);
});
