/**
 * cost-sheet-math.ts — Lógica pura de hoja de costos.
 * Sin dependencias externas; testeable con Vitest.
 *
 * Profit = venta − costo_legacy − costo_hoja
 *
 * Reembolsables quedan FUERA del profit:
 *   saldo = SUM(deposit_received) − SUM(payment_on_behalf)
 *   Si saldo < 0 → el cliente le debe a la empresa.
 */

export type Currency = "USD" | "DOP";

// ── Tipos de entrada ──────────────────────────────────────────────────────────

export interface SaleLine {
  qty:        number;
  unit_price: number;
  currency:   Currency;
  tax_rate?:  number;  // 0–1
}

export interface LegacyCostLine {
  qty:       number;
  unit_cost: number;
  currency:  Currency;
}

export interface ExpenseLine {
  qty:       number;
  unit_cost: number;
  currency:  Currency;
  rule_ref?: string; // 'pct_facturacion' identifica el cargo administrativo
}

export interface ReimbursableLine {
  reimbursable_type: "deposit_received" | "payment_on_behalf";
  amount:   number;
  currency: Currency;
}

export interface FinancialRule {
  rule_key:     string;
  enabled:      boolean;
  rate?:        number | null;  // en % (3.0 = 3%)
  fixed_amount?: number | null;
  currency?:    Currency | null;
}

// ── Tipos de salida ───────────────────────────────────────────────────────────

export interface ProfitResult {
  sale_usd:                  number;
  sale_dop:                  number;
  cost_usd:                  number;
  cost_dop:                  number;
  admin_charge_usd:          number; // suma de líneas con rule_ref='pct_facturacion'
  admin_charge_dop:          number;
  profit_for_commission_usd: number; // = sale - all_costs (base de comisión)
  profit_for_commission_dop: number;
  profit_company_usd:        number; // = profit_for_commission + admin_charge (rentabilidad real)
  profit_company_dop:        number;
  margin_pct:                number | null; // basado en profit_company; null cuando venta = 0
  // alias de backward compat — no eliminar
  profit_usd: number; // = profit_for_commission_usd
  profit_dop: number;
}

export interface ReimbursableBalance {
  balance_usd:  number;
  balance_dop:  number;
  is_negative:  boolean;
}

export interface AutoFinancialLine {
  rule_key:   string;
  description: string;
  unit_cost:  number;
  currency:   Currency;
  qty:        1;
  line_type:  "financial_cost";
  rule_ref:   string;
}

export interface CommissionResult {
  amount_usd:    number;
  commission_type: "pct_profit" | "pct_venta" | "fixed";
  rate:          number;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function toUsd(amount: number, currency: Currency, exchangeRate: number): number {
  if (currency === "USD") return amount;
  return amount / (exchangeRate || 1);
}

function toDop(amount: number, currency: Currency, exchangeRate: number): number {
  if (currency === "DOP") return amount;
  return amount * (exchangeRate || 1);
}

// ── calcProfit ────────────────────────────────────────────────────────────────

/**
 * Calcula la ganancia de un embarque.
 *
 * @param saleLines      Cargos al cliente (shipment_charges).
 * @param legacyCosts    Costos 1:1 pre-M2 (shipment_charge_costs).
 * @param expenseLines   Gastos operativos M2 (cost_sheet_lines).
 * @param exchangeRate   Tasa DOP/USD del embarque. 0 o ausente → 1.
 */
export function calcProfit(
  saleLines:    SaleLine[],
  legacyCosts:  LegacyCostLine[],
  expenseLines: ExpenseLine[],
  exchangeRate  = 1,
): ProfitResult {
  const rate = exchangeRate || 1;

  const sale_usd = round2(
    saleLines.reduce((s, l) => s + toUsd(l.qty * l.unit_price, l.currency, rate), 0)
  );
  const sale_dop = round2(
    saleLines.reduce((s, l) => s + toDop(l.qty * l.unit_price, l.currency, rate), 0)
  );

  const cost_legacy_usd = legacyCosts.reduce(
    (s, l) => s + toUsd(l.qty * l.unit_cost, l.currency, rate), 0
  );
  const expense_usd = expenseLines.reduce(
    (s, l) => s + toUsd(l.qty * l.unit_cost, l.currency, rate), 0
  );
  const cost_usd = round2(cost_legacy_usd + expense_usd);

  const cost_legacy_dop = legacyCosts.reduce(
    (s, l) => s + toDop(l.qty * l.unit_cost, l.currency, rate), 0
  );
  const expense_dop = expenseLines.reduce(
    (s, l) => s + toDop(l.qty * l.unit_cost, l.currency, rate), 0
  );
  const cost_dop = round2(cost_legacy_dop + expense_dop);

  // Separar líneas de cargo administrativo (rule_ref='pct_facturacion')
  const admin_charge_usd = round2(
    expenseLines
      .filter(l => l.rule_ref === "pct_facturacion")
      .reduce((s, l) => s + toUsd(l.qty * l.unit_cost, l.currency, rate), 0)
  );
  const admin_charge_dop = round2(
    expenseLines
      .filter(l => l.rule_ref === "pct_facturacion")
      .reduce((s, l) => s + toDop(l.qty * l.unit_cost, l.currency, rate), 0)
  );

  const profit_for_commission_usd = round2(sale_usd - cost_usd);
  const profit_for_commission_dop = round2(sale_dop - cost_dop);
  const profit_company_usd = round2(profit_for_commission_usd + admin_charge_usd);
  const profit_company_dop = round2(profit_for_commission_dop + admin_charge_dop);

  const margin_pct = sale_usd === 0 ? null : round2((profit_company_usd / sale_usd) * 100);

  // backward compat aliases
  const profit_usd = profit_for_commission_usd;
  const profit_dop = profit_for_commission_dop;

  return {
    sale_usd, sale_dop,
    cost_usd, cost_dop,
    admin_charge_usd, admin_charge_dop,
    profit_for_commission_usd, profit_for_commission_dop,
    profit_company_usd, profit_company_dop,
    margin_pct,
    profit_usd, profit_dop,
  };
}

// ── calcReimbursableBalance ───────────────────────────────────────────────────

export function calcReimbursableBalance(
  lines:        ReimbursableLine[],
  exchangeRate  = 1,
): ReimbursableBalance {
  const rate = exchangeRate || 1;

  const balance_usd = round2(
    lines.reduce((s, l) => {
      const v = toUsd(l.amount, l.currency, rate);
      return l.reimbursable_type === "deposit_received" ? s + v : s - v;
    }, 0)
  );
  const balance_dop = round2(
    lines.reduce((s, l) => {
      const v = toDop(l.amount, l.currency, rate);
      return l.reimbursable_type === "deposit_received" ? s + v : s - v;
    }, 0)
  );

  return { balance_usd, balance_dop, is_negative: balance_usd < 0 };
}

// ── calcFinancialCosts ────────────────────────────────────────────────────────

/**
 * Genera líneas automáticas de costos financieros a partir de la configuración
 * del tenant.
 *
 * @param saleTotalUsd          Total de venta en USD (para pct_facturacion).
 * @param mainVendorPaymentUsd  Monto pagado al proveedor principal en USD
 *                              (para impuesto_bancario; normalmente el flete).
 * @param rules                 Reglas de tenant_financial_config (solo las enabled).
 */
export function calcFinancialCosts(
  saleTotalUsd:         number,
  mainVendorPaymentUsd: number,
  rules:                FinancialRule[],
): AutoFinancialLine[] {
  const lines: AutoFinancialLine[] = [];

  for (const rule of rules) {
    if (!rule.enabled) continue;

    switch (rule.rule_key) {
      case "pct_facturacion": {
        const pct  = rule.rate ?? 0;
        const amount = round2(saleTotalUsd * pct / 100);
        if (amount > 0) {
          lines.push({
            rule_key:    "pct_facturacion",
            description: `${pct}% de facturación`,
            unit_cost:   amount,
            currency:    "USD",
            qty:         1,
            line_type:   "financial_cost",
            rule_ref:    `pct_facturacion:${pct}%`,
          });
        }
        break;
      }
      case "impuesto_bancario": {
        const pct    = rule.rate ?? 0;
        const amount = round2(mainVendorPaymentUsd * pct / 100);
        if (amount > 0) {
          lines.push({
            rule_key:    "impuesto_bancario",
            description: `${pct}% impuesto bancario`,
            unit_cost:   amount,
            currency:    "USD",
            qty:         1,
            line_type:   "financial_cost",
            rule_ref:    `impuesto_bancario:${pct}%`,
          });
        }
        break;
      }
      case "fee_bancario_fijo": {
        const amount = rule.fixed_amount ?? 0;
        if (amount > 0) {
          lines.push({
            rule_key:    "fee_bancario_fijo",
            description: "Fee bancario fijo",
            unit_cost:   amount,
            currency:    (rule.currency ?? "USD") as Currency,
            qty:         1,
            line_type:   "financial_cost",
            rule_ref:    `fee_bancario_fijo:${amount}`,
          });
        }
        break;
      }
      case "fee_internacional": {
        const amount = rule.fixed_amount ?? 0;
        if (amount > 0) {
          lines.push({
            rule_key:    "fee_internacional",
            description: "Fee de transferencia internacional",
            unit_cost:   amount,
            currency:    (rule.currency ?? "USD") as Currency,
            qty:         1,
            line_type:   "financial_cost",
            rule_ref:    `fee_internacional:${amount}`,
          });
        }
        break;
      }
    }
  }

  return lines;
}

// ── calcVendorCommission ──────────────────────────────────────────────────────

export function calcVendorCommission(
  profit:     ProfitResult,
  config: {
    commission_type: "pct_profit" | "pct_venta" | "fixed";
    rate:            number;  // en % para pct_*, en USD para fixed
    currency?:       Currency;
  },
): CommissionResult {
  let amount_usd = 0;

  switch (config.commission_type) {
    case "pct_profit":
      amount_usd = round2(profit.profit_usd * config.rate / 100);
      break;
    case "pct_venta":
      amount_usd = round2(profit.sale_usd * config.rate / 100);
      break;
    case "fixed":
      amount_usd = config.rate;
      break;
  }

  return {
    amount_usd:      Math.max(0, amount_usd),
    commission_type: config.commission_type,
    rate:            config.rate,
  };
}
