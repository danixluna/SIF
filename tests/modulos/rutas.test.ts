import { describe, expect, it } from "vitest";
import { destinoSeguro, esRutaPublica } from "@/lib/rutas";

describe("Rutas del inicio de sesión", () => {
  it("solo /entrar y /auth/* se abren sin sesión", () => {
    expect(esRutaPublica("/entrar")).toBe(true);
    expect(esRutaPublica("/auth/confirmar")).toBe(true);
    expect(esRutaPublica("/")).toBe(false);
    expect(esRutaPublica("/entrar-otra")).toBe(false);
  });

  it("después de entrar solo se va a una ruta interna", () => {
    expect(destinoSeguro("/cuentas?x=1")).toBe("/cuentas?x=1");
    expect(destinoSeguro("https://otro.sitio")).toBe("/");
    expect(destinoSeguro("//otro.sitio")).toBe("/");
    expect(destinoSeguro("/entrar")).toBe("/");
    expect(destinoSeguro(undefined)).toBe("/");
  });
});
