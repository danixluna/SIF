import type { Page } from "@playwright/test";

/** CAPTURAS=carpeta guarda una imagen de cada pantalla, en computadora y en teléfono. */
export const foto = async (pagina: Page, nombre: string) => {
  if (process.env.CAPTURAS) {
    await pagina.screenshot({ path: `${process.env.CAPTURAS}/${nombre}.png`, fullPage: true });
    const escritorio = pagina.viewportSize()!;
    await pagina.setViewportSize({ width: 375, height: 740 });
    await pagina.screenshot({ path: `${process.env.CAPTURAS}/${nombre}-telefono.png`, fullPage: true });
    await pagina.setViewportSize(escritorio);
  }
};
