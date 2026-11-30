import { describe, it, expect } from "vitest";
import { calcGroupTotals, calcLineTotal } from "../money";

describe("calcGroupTotals — PDF totals match screen totals", () => {
  it("líneas sin ITBIS", () => {
    const lines = [
      { quantity: 1, unit_price: 1500, tax_rate: 0 },
      { quantity: 2, unit_price: 300,  tax_rate: 0 },
    ];
    const result = calcGroupTotals(lines);
    expect(result.subtotal).toBe(2100);
    expect(result.tax).toBe(0);
    expect(result.total).toBe(2100);
  });

  it("líneas con ITBIS 18%", () => {
    const lines = [
      { quantity: 2, unit_price: 500,  tax_rate: 0    },
      { quantity: 1, unit_price: 200,  tax_rate: 0.18 },
    ];
    const result = calcGroupTotals(lines);
    expect(result.subtotal).toBe(1200);
    expect(result.tax).toBe(36);
    expect(result.total).toBe(1236);
  });

  it("montos mixtos USD con y sin ITBIS", () => {
    const lines = [
      { quantity: 1,  unit_price: 1200, tax_rate: 0    },
      { quantity: 1,  unit_price: 150,  tax_rate: 0.18 },
      { quantity: 10, unit_price: 25,   tax_rate: 0.18 },
    ];
    const result = calcGroupTotals(lines);
    expect(result.subtotal).toBe(1600);
    expect(result.tax).toBe(round2(150 * 0.18 + 250 * 0.18));
    expect(result.total).toBe(round2(result.subtotal + result.tax));
  });

  it("calcLineTotal por línea individual", () => {
    const r = calcLineTotal(3, 100, 0.18);
    expect(r.subtotal).toBe(300);
    expect(r.tax).toBe(54);
    expect(r.total).toBe(354);
  });

  it("lista vacía → ceros", () => {
    const result = calcGroupTotals([]);
    expect(result.subtotal).toBe(0);
    expect(result.tax).toBe(0);
    expect(result.total).toBe(0);
  });

  it("precisión IEEE 754 — sin drift", () => {
    const lines = [
      { quantity: 3, unit_price: 33.33, tax_rate: 0.18 },
    ];
    const r = calcGroupTotals(lines);
    expect(r.subtotal).toBe(99.99);
    expect(r.tax).toBe(18);
    expect(r.total).toBe(117.99);
  });
});

function round2(n: number) {
  return Math.round(n * 100) / 100;
}
