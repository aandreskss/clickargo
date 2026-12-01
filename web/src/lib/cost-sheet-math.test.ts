/**
 * cost-sheet-math.test.ts
 *
 * 17 casos reales de hoja de costos, anonimizados:
 *   CLI-ALFA / CLI-BETA / CLI-GAMMA / CLI-DELTA / CLI-EPSILON /
 *   CLI-ZETA / CLI-ETA / CLI-THETA / CLI-IOTA / CLI-KAPPA
 *
 * Discrepancias documentadas en docs/DIFERENCIAS-HOJA-DE-COSTOS.md
 */

import { describe, it, expect } from "vitest";
import {
  calcProfit,
  calcReimbursableBalance,
  calcFinancialCosts,
  calcVendorCommission,
  round2,
  type SaleLine,
  type LegacyCostLine,
  type ExpenseLine,
  type ReimbursableLine,
  type FinancialRule,
} from "./cost-sheet-math";

// ── Helpers de construcción rápida ────────────────────────────────────────────

const s = (unit_price: number, currency: "USD" | "DOP" = "USD"): SaleLine =>
  ({ qty: 1, unit_price, currency });

const e = (unit_cost: number, currency: "USD" | "DOP" = "USD", rule_ref?: string): ExpenseLine =>
  ({ qty: 1, unit_cost, currency, ...(rule_ref ? { rule_ref } : {}) });

const lc = (unit_cost: number, currency: "USD" | "DOP" = "USD"): LegacyCostLine =>
  ({ qty: 1, unit_cost, currency });

const r = (amount: number, currency: "USD" | "DOP" = "USD"): ReimbursableLine =>
  ({ reimbursable_type: "deposit_received", amount, currency });

const p = (amount: number, currency: "USD" | "DOP" = "USD"): ReimbursableLine =>
  ({ reimbursable_type: "payment_on_behalf", amount, currency });

// ── round2 ────────────────────────────────────────────────────────────────────

describe("round2", () => {
  it("redondea IEEE 754 de forma segura", () => {
    expect(round2(1.005)).toBe(1.01);
    expect(round2(1.004)).toBe(1.00);
    expect(round2(2.675)).toBe(2.68);
    expect(round2(0)).toBe(0);
  });

  it("valores negativos", () => {
    expect(round2(-1.005)).toBe(-1.00);
    expect(round2(-69.24)).toBe(-69.24);
  });
});

// ── calcProfit — 17 casos reales (anonimizados) ───────────────────────────────

describe("calcProfit — 17 casos reales", () => {

  // CASO 1 ──────────────────────────────────────────────────────────────────
  it("caso 1: CLI-ALFA marítimo Nicaragua export", () => {
    // venta 6900 USD; costos 5599.8344 USD
    // Excel sin redondeo intermedio → 1300.1656; sistema → 1300.17 (ver DIFERENCIAS #1)
    // comisión validada: Excel R47 = 520.0662 = 40% × 1300.1656
    const result = calcProfit([s(6900)], [], [e(5599.8344)]);
    expect(result.sale_usd).toBe(6900);
    expect(result.cost_usd).toBe(5599.83);
    expect(result.profit_usd).toBe(1300.17);
    expect(result.margin_pct).toBe(round2(1300.17 / 6900 * 100));
  });

  // CASO 2 ──────────────────────────────────────────────────────────────────
  it("caso 2: CLI-ALFA St. Thomas (margen estrecho)", () => {
    const result = calcProfit([s(3600)], [], [e(3536.972)]);
    expect(result.sale_usd).toBe(3600);
    expect(result.cost_usd).toBe(3536.97);
    expect(result.profit_usd).toBe(63.03);
    expect(result.margin_pct).toBe(round2(63.03 / 3600 * 100));
  });

  // CASO 3 ──────────────────────────────────────────────────────────────────
  it("caso 3: CLI-ALFA Puerto Rico", () => {
    const result = calcProfit([s(2487)], [], [e(2229.368892)]);
    expect(result.sale_usd).toBe(2487);
    expect(result.cost_usd).toBe(2229.37);
    expect(result.profit_usd).toBe(257.63);
    expect(result.margin_pct).toBe(round2(257.63 / 2487 * 100));
  });

  // CASO 4 ──────────────────────────────────────────────────────────────────
  it("caso 4: CLI-KAPPA Venezuela/Colombia (venta múltiples líneas)", () => {
    const result = calcProfit(
      [s(5000), s(3800), s(2500)],  // suma 11300
      [],
      [e(10025)],
    );
    expect(result.sale_usd).toBe(11300);
    expect(result.profit_usd).toBe(1275);
    expect(result.margin_pct).toBe(round2(1275 / 11300 * 100));
  });

  // CASO 5 ──────────────────────────────────────────────────────────────────
  it("caso 5: CLI-BETA aéreo — sistema corrige typo AWB del Excel", () => {
    // Excel: AWB unit_price=75, total en celda=50 (error tipográfico).
    // Sistema usa el unit_price correcto: 75. Venta correcta 750, no 725.
    // Excel profit=350 (incorrecto). Sistema profit=375 (correcto). Ver DIFERENCIAS #2.
    const result = calcProfit([s(75), s(675)], [], [e(375)]);
    expect(result.sale_usd).toBe(750);
    expect(result.profit_usd).toBe(375);
  });

  // CASO 6 ──────────────────────────────────────────────────────────────────
  it("caso 6: CLI-BETA LCL carga consolidada", () => {
    const result = calcProfit([s(2149.6)], [], [e(1733.4)]);
    expect(result.sale_usd).toBe(2149.6);
    expect(result.profit_usd).toBe(416.20);
    expect(result.margin_pct).toBe(round2(416.20 / 2149.6 * 100));
  });

  // CASO 7 ──────────────────────────────────────────────────────────────────
  it("caso 7: CLI-GAMMA farmacéutico", () => {
    const result = calcProfit([s(8860.04)], [], [e(7967.72)]);
    expect(result.sale_usd).toBe(8860.04);
    expect(result.cost_usd).toBe(7967.72);
    expect(result.profit_usd).toBe(892.32);
  });

  // CASO 8 ──────────────────────────────────────────────────────────────────
  it("caso 8: CLI-DELTA Guatemala", () => {
    const result = calcProfit([s(971)], [], [e(674.5)]);
    expect(result.profit_usd).toBe(296.50);
    expect(result.margin_pct).toBe(round2(296.50 / 971 * 100));
  });

  // CASO 9 ──────────────────────────────────────────────────────────────────
  it("caso 9: CLI-EPSILON Kingston", () => {
    const result = calcProfit([s(2870)], [], [e(2101.8)]);
    expect(result.profit_usd).toBe(768.20);
    expect(result.margin_pct).toBe(round2(768.20 / 2870 * 100));
  });

  // CASO 10 ─────────────────────────────────────────────────────────────────
  it("caso 10: CLI-ZETA gestión aduanal USD — profit negativo", () => {
    // Costos superan la venta; operación con depósito de cliente (reembolsable).
    const result = calcProfit([s(855)], [], [e(924.24)]);
    expect(result.sale_usd).toBe(855);
    expect(result.cost_usd).toBe(924.24);
    expect(result.profit_usd).toBe(-69.24);
    expect(result.margin_pct).toBe(round2(-69.24 / 855 * 100));
  });

  // CASO 11 ─────────────────────────────────────────────────────────────────
  it("caso 11: CLI-ZETA gestión aduanal DOP con tasa de cambio", () => {
    // Todo en DOP; tasa de cambio 57 DOP/USD.
    const rate = 57;
    const result = calcProfit([s(1300745, "DOP")], [], [e(1301482.58, "DOP")], rate);
    expect(result.sale_dop).toBe(1300745);
    expect(result.cost_dop).toBe(1301482.58);
    expect(result.profit_dop).toBe(-737.58);
    expect(result.sale_usd).toBe(round2(1300745 / rate));
    expect(result.profit_usd).toBeLessThan(0);
  });

  // CASO 12 ─────────────────────────────────────────────────────────────────
  it("caso 12: CLI-ZETA contenedor A", () => {
    const result = calcProfit([s(760)], [], [e(353.33)]);
    expect(result.profit_usd).toBe(406.67);
  });

  // CASO 13 ─────────────────────────────────────────────────────────────────
  it("caso 13: CLI-ZETA contenedor B (idéntico al contenedor A)", () => {
    const result = calcProfit([s(760)], [], [e(353.33)]);
    expect(result.profit_usd).toBe(406.67);
  });

  // CASO 14 ─────────────────────────────────────────────────────────────────
  it("caso 14: CLI-IOTA Venezuela — venta 3×2500 USD", () => {
    // Excel: 2740.6685; sistema: 2740.67 (redondeo intermedio de cost_usd). Ver DIFERENCIAS #1.
    const result = calcProfit(
      [s(2500), s(2500), s(2500)],  // 7500 total
      [],
      [e(4759.3315)],
    );
    expect(result.sale_usd).toBe(7500);
    expect(result.cost_usd).toBe(4759.33);
    expect(result.profit_usd).toBe(2740.67);
  });

  // CASO 15 ─────────────────────────────────────────────────────────────────
  it("caso 15: CLI-ETA aéreo courier (margen muy estrecho)", () => {
    const result = calcProfit([s(750)], [], [e(720)]);
    expect(result.profit_usd).toBe(30);
    expect(result.margin_pct).toBe(4);
  });

  // CASO 16 ─────────────────────────────────────────────────────────────────
  it("caso 16: CLI-THETA libros — línea sin descripción excluida", () => {
    // Sale = 640 (no 690); la línea R23 sin descripción está fuera del scope.
    // Ver DIFERENCIAS #3.
    const result = calcProfit([s(640)], [], [e(436.66)]);
    expect(result.sale_usd).toBe(640);
    expect(result.profit_usd).toBe(203.34);
  });

  // CASO 17 ─────────────────────────────────────────────────────────────────
  it("caso 17: CLI-IOTA Nicaragua — sale 2×3450 USD, typo DTHC en Excel", () => {
    // Excel escribe "32O" en lugar de "320" en la celda DTHC.
    // Sistema usa el valor numérico correcto: 320.
    // Excel profit: 2113.931; sistema: 2113.93 (redondeo intermedio). Ver DIFERENCIAS #1 y #4.
    const result = calcProfit(
      [s(3450), s(3450)],   // 6900 total
      [],
      [e(4786.069)],
    );
    expect(result.sale_usd).toBe(6900);
    expect(result.cost_usd).toBe(4786.07);
    expect(result.profit_usd).toBe(2113.93);
  });

  // ── Casos borde ──────────────────────────────────────────────────────────

  it("margen nulo cuando venta = 0", () => {
    const result = calcProfit([], [], [e(100)]);
    expect(result.sale_usd).toBe(0);
    expect(result.profit_usd).toBe(-100);
    expect(result.margin_pct).toBeNull();
  });

  it("combina costos legacy (pre-M2) y gastos de hoja (M2) correctamente", () => {
    const result = calcProfit(
      [s(10000)],
      [lc(3000), lc(2000)],  // legacy: 5000
      [e(1500), e(500)],     // expense: 2000
    );
    expect(result.cost_usd).toBe(7000);
    expect(result.profit_usd).toBe(3000);
    expect(result.margin_pct).toBe(30);
  });

  it("exchangeRate = 0 no divide por cero (fallback = 1)", () => {
    const result = calcProfit([s(100, "DOP")], [], [], 0);
    expect(isNaN(result.sale_usd)).toBe(false);
    expect(isFinite(result.sale_usd)).toBe(true);
  });

  it("calcula sale_dop y cost_dop cuando todo es USD", () => {
    const result = calcProfit([s(1000)], [], [e(600)], 57);
    expect(result.sale_dop).toBe(round2(1000 * 57));
    expect(result.cost_dop).toBe(round2(600 * 57));
    expect(result.profit_dop).toBe(round2(result.sale_dop - result.cost_dop));
  });
});

// ── calcReimbursableBalance ───────────────────────────────────────────────────

describe("calcReimbursableBalance", () => {

  it("saldo positivo: depósito mayor que pagos", () => {
    const lines: ReimbursableLine[] = [r(1000), p(400)];
    const result = calcReimbursableBalance(lines);
    expect(result.balance_usd).toBe(600);
    expect(result.is_negative).toBe(false);
  });

  it("saldo negativo: cliente debe a la empresa (alerta en UI)", () => {
    const lines: ReimbursableLine[] = [r(500), p(800)];
    const result = calcReimbursableBalance(lines);
    expect(result.balance_usd).toBe(-300);
    expect(result.is_negative).toBe(true);
  });

  it("saldo DOP con tasa de cambio 57", () => {
    const lines: ReimbursableLine[] = [
      r(57000, "DOP"),
      p(11400, "DOP"),
    ];
    const result = calcReimbursableBalance(lines, 57);
    expect(result.balance_dop).toBe(45600);
    expect(result.balance_usd).toBe(round2(45600 / 57));
    expect(result.is_negative).toBe(false);
  });

  it("saldo exactamente cero no es negativo", () => {
    const lines: ReimbursableLine[] = [r(500), p(500)];
    const result = calcReimbursableBalance(lines);
    expect(result.balance_usd).toBe(0);
    expect(result.is_negative).toBe(false);
  });

  it("lista vacía → saldo cero", () => {
    const result = calcReimbursableBalance([]);
    expect(result.balance_usd).toBe(0);
    expect(result.balance_dop).toBe(0);
    expect(result.is_negative).toBe(false);
  });

  it("múltiples depósitos y pagos se acumulan correctamente", () => {
    const lines: ReimbursableLine[] = [
      r(300), r(200), p(100), p(150),
    ];
    const result = calcReimbursableBalance(lines);
    expect(result.balance_usd).toBe(250); // (300+200) − (100+150)
  });
});

// ── calcFinancialCosts ────────────────────────────────────────────────────────

describe("calcFinancialCosts", () => {

  const rulePctFact: FinancialRule = {
    rule_key: "pct_facturacion",
    enabled: true,
    rate: 3,  // 3% sobre venta (Box To Go)
  };
  const ruleImpBanc: FinancialRule = {
    rule_key: "impuesto_bancario",
    enabled: true,
    rate: 0.15,  // 0.15% sobre pago al proveedor principal; 0.12% era incorrecto
  };
  const ruleFeeFijo: FinancialRule = {
    rule_key: "fee_bancario_fijo",
    enabled: true,
    fixed_amount: 25,
    currency: "USD",
  };
  const ruleFeeIntl: FinancialRule = {
    rule_key: "fee_internacional",
    enabled: true,
    fixed_amount: 65,
    currency: "USD",
  };

  it("pct_facturacion 3% sobre 6900 USD → 207 USD", () => {
    const lines = calcFinancialCosts(6900, 0, [rulePctFact]);
    expect(lines).toHaveLength(1);
    expect(lines[0].rule_key).toBe("pct_facturacion");
    expect(lines[0].unit_cost).toBe(207);
    expect(lines[0].currency).toBe("USD");
    expect(lines[0].qty).toBe(1);
    expect(lines[0].line_type).toBe("financial_cost");
  });

  it("impuesto_bancario 0.15% sobre 5000 USD → 7.50 USD", () => {
    const lines = calcFinancialCosts(0, 5000, [ruleImpBanc]);
    expect(lines).toHaveLength(1);
    expect(lines[0].rule_key).toBe("impuesto_bancario");
    expect(lines[0].unit_cost).toBe(7.50);
  });

  it("fee_bancario_fijo genera línea con monto fijo y moneda configurada", () => {
    const lines = calcFinancialCosts(0, 0, [ruleFeeFijo]);
    expect(lines).toHaveLength(1);
    expect(lines[0].rule_key).toBe("fee_bancario_fijo");
    expect(lines[0].unit_cost).toBe(25);
    expect(lines[0].currency).toBe("USD");
  });

  it("fee_internacional 65 USD genera línea correcta", () => {
    const lines = calcFinancialCosts(0, 0, [ruleFeeIntl]);
    expect(lines).toHaveLength(1);
    expect(lines[0].rule_key).toBe("fee_internacional");
    expect(lines[0].unit_cost).toBe(65);
  });

  it("regla deshabilitada no genera línea", () => {
    const disabled: FinancialRule = { ...rulePctFact, enabled: false };
    const lines = calcFinancialCosts(6900, 0, [disabled]);
    expect(lines).toHaveLength(0);
  });

  it("venta 0 no genera línea de pct_facturacion (amount = 0)", () => {
    const lines = calcFinancialCosts(0, 0, [rulePctFact]);
    expect(lines).toHaveLength(0);
  });

  it("pago al proveedor 0 no genera línea de impuesto_bancario", () => {
    const lines = calcFinancialCosts(0, 0, [ruleImpBanc]);
    expect(lines).toHaveLength(0);
  });

  it("todas las reglas habilitadas generan 4 líneas con qty=1", () => {
    const lines = calcFinancialCosts(6900, 5000, [
      rulePctFact, ruleImpBanc, ruleFeeFijo, ruleFeeIntl,
    ]);
    expect(lines).toHaveLength(4);
    expect(lines.every(l => l.qty === 1)).toBe(true);
    expect(lines.every(l => l.line_type === "financial_cost")).toBe(true);
  });

  it("rule_ref incluye clave y valor para trazabilidad", () => {
    const lines = calcFinancialCosts(6900, 5000, [rulePctFact, ruleImpBanc]);
    expect(lines[0].rule_ref).toMatch(/pct_facturacion/);
    expect(lines[1].rule_ref).toMatch(/impuesto_bancario/);
  });
});

// ── calcVendorCommission ──────────────────────────────────────────────────────

describe("calcVendorCommission", () => {

  // Profit del caso 1 ya redondeado por el sistema
  const profit1 = {
    sale_usd:                  6900,
    sale_dop:                  0,
    cost_usd:                  5599.83,
    cost_dop:                  0,
    admin_charge_usd:          0,
    admin_charge_dop:          0,
    profit_for_commission_usd: 1300.17,
    profit_for_commission_dop: 0,
    profit_company_usd:        1300.17,
    profit_company_dop:        0,
    profit_usd:                1300.17,
    profit_dop:                0,
    margin_pct:                round2(1300.17 / 6900 * 100),
  };

  it("pct_profit 40% — validado desde R47 del Excel (caso 1)", () => {
    // Excel R47 = 520.0662 = 40% × 1300.1656 (sin redondeo intermedio)
    // Sistema: 40% × 1300.17 = 520.07 (ver DIFERENCIAS #1)
    const result = calcVendorCommission(profit1, { commission_type: "pct_profit", rate: 40 });
    expect(result.amount_usd).toBe(round2(1300.17 * 0.40));
    expect(result.commission_type).toBe("pct_profit");
    expect(result.rate).toBe(40);
  });

  it("pct_profit 50% — extremo superior rango externo 40–50%", () => {
    const result = calcVendorCommission(profit1, { commission_type: "pct_profit", rate: 50 });
    expect(result.amount_usd).toBe(round2(1300.17 * 0.50));
  });

  it("pct_venta 15% — comisión interna sobre venta", () => {
    const result = calcVendorCommission(profit1, { commission_type: "pct_venta", rate: 15 });
    expect(result.amount_usd).toBe(round2(6900 * 0.15));
    expect(result.amount_usd).toBe(1035);
  });

  it("fixed — monto fijo en USD independiente del profit", () => {
    const result = calcVendorCommission(profit1, { commission_type: "fixed", rate: 500 });
    expect(result.amount_usd).toBe(500);
    expect(result.commission_type).toBe("fixed");
  });

  it("profit negativo → comisión 0 (Math.max protege)", () => {
    const lossProfit = { ...profit1, profit_usd: -100 };
    const result = calcVendorCommission(lossProfit, { commission_type: "pct_profit", rate: 40 });
    expect(result.amount_usd).toBe(0);
  });

  it("profit cero → comisión 0", () => {
    const breakEven = { ...profit1, profit_usd: 0 };
    const result = calcVendorCommission(breakEven, { commission_type: "pct_profit", rate: 40 });
    expect(result.amount_usd).toBe(0);
  });
});

// ── N1: calcProfit con dos figuras de ganancia ────────────────────────────────

describe("calcProfit — N1 profit_for_commission vs profit_company", () => {

  it("T18: sin cargo admin — profit_for_commission = profit_company", () => {
    const result = calcProfit(
      [s(6900)],
      [],
      [e(5392.83)],
    );
    expect(result.admin_charge_usd).toBe(0);
    expect(result.profit_for_commission_usd).toBe(round2(6900 - 5392.83));
    expect(result.profit_company_usd).toBe(result.profit_for_commission_usd);
    // alias backward compat
    expect(result.profit_usd).toBe(result.profit_for_commission_usd);
  });

  it("T19: con cargo admin 3% — ejemplo del prompt del plan N1", () => {
    // venta=6900, costos directos=5392.83, cargo_admin=207 (3% de 6900)
    const result = calcProfit(
      [s(6900)],
      [],
      [
        e(5392.83),
        e(207, "USD", "pct_facturacion"),
      ],
    );
    expect(result.sale_usd).toBe(6900);
    expect(result.cost_usd).toBe(round2(5392.83 + 207));
    expect(result.admin_charge_usd).toBe(207);
    expect(result.profit_for_commission_usd).toBe(round2(6900 - 5392.83 - 207)); // 1300.17
    expect(result.profit_company_usd).toBe(round2(result.profit_for_commission_usd + 207)); // 1507.17
    // Verifica los valores exactos del ejemplo
    expect(result.profit_for_commission_usd).toBe(1300.17);
    expect(result.profit_company_usd).toBe(1507.17);
  });

  it("T20: calcVendorCommission usa profit_for_commission (no profit_company)", () => {
    const result = calcProfit(
      [s(6900)],
      [],
      [
        e(5392.83),
        e(207, "USD", "pct_facturacion"),
      ],
    );
    // comisión 40% sobre profit_for_commission = 1300.17 × 0.40 = 520.07
    const comm = calcVendorCommission(
      result,
      { commission_type: "pct_profit", rate: 40 }
    );
    expect(comm.amount_usd).toBe(round2(1300.17 * 0.40)); // 520.07
    expect(comm.amount_usd).toBe(520.07);
  });

  it("T21: cargo admin en DOP se convierte correctamente", () => {
    const rate = 60; // 60 DOP por USD
    const result = calcProfit(
      [s(6900)],
      [],
      [
        e(5392.83),
        e(12420, "DOP", "pct_facturacion"), // 207 USD en DOP @ 60
      ],
      rate,
    );
    expect(result.admin_charge_usd).toBe(207);
    expect(result.profit_for_commission_usd).toBe(round2(6900 - 5392.83 - 207));
    expect(result.profit_company_usd).toBe(round2(result.profit_for_commission_usd + 207));
  });

  it("T22: sin cargo admin en expense lines (rule_ref diferente)", () => {
    const result = calcProfit(
      [s(6900)],
      [],
      [
        e(5392.83),
        e(207, "USD", "impuesto_bancario"), // no es pct_facturacion
      ],
    );
    expect(result.admin_charge_usd).toBe(0);
    expect(result.profit_for_commission_usd).toBe(round2(6900 - 5392.83 - 207));
    expect(result.profit_company_usd).toBe(result.profit_for_commission_usd); // sin admin charge
  });

  it("T23: backward compat — profit_usd = profit_for_commission_usd", () => {
    const result = calcProfit(
      [s(6900)],
      [],
      [
        e(5392.83),
        e(207, "USD", "pct_facturacion"),
      ],
    );
    expect(result.profit_usd).toBe(result.profit_for_commission_usd);
    expect(result.profit_dop).toBe(result.profit_for_commission_dop);
  });

  it("T24: margin_pct basado en profit_company (rentabilidad real)", () => {
    const result = calcProfit(
      [s(6900)],
      [],
      [
        e(5392.83),
        e(207, "USD", "pct_facturacion"),
      ],
    );
    // margin = profit_company / sale = 1507.17 / 6900
    expect(result.margin_pct).toBe(round2(1507.17 / 6900 * 100));
  });

  it("T25: venta = 0 → margin_pct = null independiente del cargo admin", () => {
    const result = calcProfit([], [], [e(100, "USD", "pct_facturacion")]);
    expect(result.margin_pct).toBeNull();
    expect(result.admin_charge_usd).toBe(100);
  });
});

// ── N4 — Box To Go casos 01, 02, 03, 14, 17: dos figuras de ganancia ─────────
// Verifica que los casos reales de BTO separan correctamente profit_for_commission
// (base de comisión) y profit_company (rentabilidad de la empresa).
// Sin cargo administrativo → profit_for_commission == profit_company.

describe("N4 — Box To Go casos reales: profit_for_commission vs profit_company", () => {

  it("BTO-01 (caso 1): sin cargo admin → ambas figuras iguales", () => {
    const result = calcProfit([s(6900)], [], [e(5599.8344)]);
    expect(result.admin_charge_usd).toBe(0);
    expect(result.profit_for_commission_usd).toBe(result.profit_company_usd);
    expect(result.profit_for_commission_usd).toBe(result.profit_usd); // backward compat
    // Verificación del valor concreto (alineado con caso 1)
    expect(result.profit_company_usd).toBe(1300.17);
  });

  it("BTO-02 (caso 2): margen estrecho — las dos figuras son iguales", () => {
    const result = calcProfit([s(3600)], [], [e(3536.972)]);
    expect(result.admin_charge_usd).toBe(0);
    expect(result.profit_for_commission_usd).toBe(result.profit_company_usd);
    expect(result.profit_company_usd).toBe(63.03);
  });

  it("BTO-03 (caso 3): Puerto Rico — las dos figuras son iguales", () => {
    const result = calcProfit([s(2487)], [], [e(2229.368892)]);
    expect(result.admin_charge_usd).toBe(0);
    expect(result.profit_for_commission_usd).toBe(result.profit_company_usd);
    expect(result.profit_company_usd).toBe(257.63);
  });

  it("BTO-14 (caso 14): Venezuela 3×2500 — las dos figuras son iguales", () => {
    const result = calcProfit(
      [s(2500), s(2500), s(2500)],
      [],
      [e(4759.3315)],
    );
    expect(result.admin_charge_usd).toBe(0);
    expect(result.profit_for_commission_usd).toBe(result.profit_company_usd);
    expect(result.profit_company_usd).toBe(2740.67);
  });

  it("BTO-17 (caso 17): Nicaragua 2×3450 — las dos figuras son iguales", () => {
    const result = calcProfit(
      [s(3450), s(3450)],
      [],
      [e(4786.069)],
    );
    expect(result.admin_charge_usd).toBe(0);
    expect(result.profit_for_commission_usd).toBe(result.profit_company_usd);
    expect(result.profit_company_usd).toBe(2113.93);
  });

  it("BTO-EXT: vendedor externo 3% cargo → profit_company > profit_for_commission", () => {
    // Mismo caso 1 pero con cargo admin 3% para vendedor externo
    const adminCharge = round2(6900 * 0.03); // 207
    const result = calcProfit(
      [s(6900)],
      [],
      [
        e(5392.83),
        e(adminCharge, "USD", "pct_facturacion"),
      ],
    );
    expect(result.admin_charge_usd).toBe(207);
    expect(result.profit_for_commission_usd).toBe(1300.17); // base de comisión
    expect(result.profit_company_usd).toBe(1507.17);        // rentabilidad real
    expect(result.profit_company_usd).toBeGreaterThan(result.profit_for_commission_usd);
    // comisión 40% sobre profit_for_commission (no sobre profit_company)
    const comm = calcVendorCommission(result, { commission_type: "pct_profit", rate: 40 });
    expect(comm.amount_usd).toBe(520.07); // 40% × 1300.17, no 40% × 1507.17
  });

  it("BTO-INT: vendedor interno → sin cargo admin, profit_company = profit_for_commission", () => {
    // Mismo caso 1 sin cargo administrativo (vendedor interno)
    const result = calcProfit([s(6900)], [], [e(5392.83)]);
    expect(result.admin_charge_usd).toBe(0);
    expect(result.profit_for_commission_usd).toBe(result.profit_company_usd);
    expect(result.profit_company_usd).toBe(round2(6900 - 5392.83));
  });
});
