import { describe, expect, it } from "vitest";
import { esFecha, hoy } from "@/lib/fechas";
import { aCentesimas, partesIguales, repartir } from "@/modules/reparto/porcentajes";

describe("partes iguales (D7)", () => {
  it("siempre suma 100 y el residuo es del Principal", () => {
    for (const n of [1, 2, 3, 6, 7, 11, 190]) {
      const partes = partesIguales(Array.from({ length: n }, (_, i) => ({ id: String(i), principal: i === 0 })));
      expect(Object.values(partes).reduce((s, p) => s + aCentesimas(p)!, 0), `${n} miembros`).toBe(10_000);
    }
    expect(partesIguales([{ id: "b", principal: false }, { id: "a", principal: true }, { id: "c", principal: false }])).toEqual({ a: "33.34", b: "33.33", c: "33.33" });
  });

  it("solo acepta de 0 a 100 con hasta 2 decimales", () => {
    expect(["0", ".5", ".", "33.3", "100", "100.01", "1.234", "-5", "", "1e2"].map(aCentesimas)).toEqual([0, 50, null, 3330, 10_000, null, null, null, null, null]);
  });
});

describe("fechas de negocio en hora de Ciudad de México (RT-04)", () => {
  it("a las 05:00 UTC todavía es el día anterior", () => {
    expect(hoy(new Date("2027-03-10T05:00:00Z"))).toBe("2027-03-09");
    expect(hoy(new Date("2027-03-10T06:00:00Z"))).toBe("2027-03-10");
    expect([esFecha("2027-02-28"), esFecha("2027-02-30"), esFecha("10/03/2027")]).toEqual([true, false, false]);
  });
  it("S-2: el resto del redondeo va a quien pagó, y quien tiene 0 % no recibe nada", () => {
    const pesos = [{ id: "a", peso: 3334n }, { id: "b", peso: 3333n }, { id: "c", peso: 3333n }];
    expect(repartir("250", pesos, "a")).toEqual({ a: "83.3500", b: "83.3250", c: "83.3250" });
    expect(repartir("100.0001", [{ id: "a", peso: 5000n }, { id: "b", peso: 5000n }], "a")).toEqual({ a: "50.0000", b: "50.0001" });
    expect(repartir("10", [{ id: "a", peso: 0n }, { id: "b", peso: 10_000n }], "a")).toEqual({ a: "0.0000", b: "10.0000" });
  });
});
