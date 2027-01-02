import { describe, expect, it } from "vitest";
import { esCero, estimarEnOtra, formatearMonto, leerMonto, pesosPorDolar, sinCeros } from "@/lib/dinero";

describe("montos como texto (RT-04)", () => {
  it.each([["1234.5", "1234.5"], [" $1,234.50 ", "1234.50"], ["1,234,567", "1234567"], ["0", "0"], [".08", "0.08"], ["$ .5", "0.5"], ["12.", "12"], ["999999999999.9999", "999999999999.9999"]])("lee %s", (entrada, esperado) => {
    expect(leerMonto(entrada, "el monto")).toBe(esperado);
  });
  it.each(["", "abc", "1234,50", "12,34", "1.2.3", "1e5", "-5", ".", "$", "1,.5", "1.00001", "1234567890123"])("rechaza %j", (entrada) => {
    expect(() => leerMonto(entrada, "el monto")).toThrow();
  });
  it("acepta negativos solo donde tienen sentido", () => {
    expect(leerMonto("-$1,000.25", "el saldo", { negativo: true })).toBe("-1000.25");
    expect(leerMonto("−5", "el saldo", { negativo: true })).toBe("-5");
    expect(leerMonto("-.5", "el saldo", { negativo: true })).toBe("-0.5");
  });
  it("muestra 2 decimales, mitad hacia arriba y sin perder cifras", () => {
    expect(formatearMonto("1234.5000", "MXN")).toBe("$1,234.50 MXN");
    expect(formatearMonto("-0.0050", "USD")).toBe("−$0.01 USD");
    expect(formatearMonto("-0.0049", "MXN")).toBe("$0.00 MXN");
    expect(formatearMonto("999999999999999.9949", "MXN")).toBe("$999,999,999,999,999.99 MXN");
    expect([esCero("0.0000"), esCero("-0"), esCero("0.0001")]).toEqual([true, true, false]);
  });
  it("estima en la otra moneda y dice el tipo de cambio que resulta (U-8)", () => {
    expect([estimarEnOtra("549", "MXN", "17.500000"), estimarEnOtra("10", "USD", "17.123456")]).toEqual(["31.37", "171.23"]);
    expect([estimarEnOtra("0.35", "MXN", "10"), estimarEnOtra("0.04", "MXN", "10")]).toEqual(["0.04", null]);
    expect([pesosPorDolar("549.00", "31.02"), pesosPorDolar("20", "1"), pesosPorDolar("549", "0")]).toEqual(["17.6983", "20", null]);
    expect([sinCeros("17.500000"), sinCeros("20.000000")]).toEqual(["17.5", "20"]);
  });
});
