/**
 * Transformación pura de un respaldo JSON de Linbis (scripts/linbis/extraer-linbis.js)
 * a filas listas para insertar en Clickargo. Sin I/O: la resolución de referencias
 * (id de Linbis → uuid de Clickargo) la hace la server action después de insertar
 * cada entidad, en orden cuentas → masters → cotizaciones → embarques.
 *
 * Reglas de seguridad aplicadas aquí:
 * - Costos, márgenes y notas internas de cotización NO se copian a `data` (jsonb
 *   visible en portal). Los costos viven en tablas con política can_see_costs.
 * - Todo texto pasa por neutralizeFormula (el CSV de errores se abre en Excel).
 */
import { z } from "zod";
import { neutralizeFormula } from "./csv-parser";

export const LINBIS_SOURCE = "linbis_csv"; // mismo external_source que el importador CSV → deduplica entre ambos

// ── Esquema de entrada (laxo: Linbis agrega campos con frecuencia) ───────────────

const str = z.string().nullish();
// Linbis serializa los decimales (peso, volumen, venta) como texto: "1200.50"
const num = z.preprocess(
  (v) => {
    if (typeof v !== "string") return v;
    const t = v.trim();
    if (t === "") return null;
    return Number.isFinite(Number(t)) ? Number(t) : v; // texto no numérico → falla la validación
  },
  z.number().nullish(),
);

const LinbisAccount = z.looseObject({
  id: z.string(),
  accountNumber: str,
  name: z.string(),
  legalName: str,
  type: str,
  status: str,
  taxId: str,
  taxIdType: str,
  email: str,
  phone: str,
  notes: str,
  createdAt: str,
  paymentTerm: z.object({ name: str }).nullish(),
  addresses: z.array(z.looseObject({
    line1: str, city: str, state: str, postalCode: str, countryCode: str,
  })).nullish(),
  roles: z.array(z.looseObject({ role: z.string() })).nullish(),
});

const LinbisQuote = z.looseObject({
  id: z.string(),
  quoteNumber: z.string(),
  status: str,
  mode: str,
  operationType: str,
  serviceType: str,
  customerId: str,
  currencyId: str,
  originPortId: str,
  destinationPortId: str,
  originPortName: str,
  destinationPortName: str,
  validTo: str,
  transitDays: num,
  pieces: num,
  grossWeightKg: num,
  volumeCbm: num,
  totalSell: num,
  remarks: str,
  descriptionOfGoods: str,
  createdAt: str,
});

const LinbisShipment = z.looseObject({
  id: z.string(),
  shipmentNumber: z.string(),
  fileNumber: str,
  flowStageCode: str,
  status: str,
  mode: str,
  operationType: str,
  shipmentType: str,
  shipmentClass: str,
  masterId: str,
  houseSequence: num,
  shipperId: str,
  consigneeId: str,
  notifyPartyId: str,
  billToId: str,
  forwardingAgentId: str,
  oceanCarrierId: str,
  airlineId: str,
  originPortId: str,
  destinationPortId: str,
  originPortName: str,
  destinationPortName: str,
  vesselName: str,
  voyageNumber: str,
  flightNumber: str,
  bookingNumber: str,
  mblNumber: str,
  hblNumber: str,
  mawbNumber: str,
  hawbNumber: str,
  incotermId: str,
  freightTerms: str,
  sourceQuoteId: str,
  pieces: num,
  grossWeightKg: num,
  volumeCbm: num,
  chargeableWeight: num,
  serviceLevel: str,
  etd: str,
  eta: str,
  atd: str,
  ata: str,
  createdAt: str,
});

const LinbisPort = z.looseObject({
  id: z.string(),
  name: str,
  countryId: str,
  type: str,
});

const LinbisCharge = z.looseObject({
  id: z.string(),
  entityType: z.enum(["QUOTE", "SHIPMENT"]),
  entityId: z.string(),
  code: str,
  name: str,
  description: str,
  qtyType: str,
  qty: num,
  rate: num,
  amount: num,
  currency: str,
  taxRate: num,
  expenseQty: num,
  expenseAmount: num,
  expenseCurrency: str,
  sortOrder: num,
});

export const LinbisBackupSchema = z.object({
  source: z.literal("linbis"),
  version: z.literal(1),
  exportedAt: z.string(),
  accounts: z.array(LinbisAccount),
  quotes: z.array(LinbisQuote),
  shipments: z.array(LinbisShipment),
  ports: z.record(z.string(), LinbisPort),
  // Opcional: respaldos generados antes de 2026-12-01 no traen cargos
  charges: z.array(LinbisCharge).optional(),
});

export type LinbisBackup = z.infer<typeof LinbisBackupSchema>;

// ── Filas de salida ──────────────────────────────────────────────────────────────

/** Referencia a una cuenta/master/cotización por su id en Linbis (se resuelve a uuid al insertar). */
export type Ref = string | null;

export interface AccountRow {
  externalId: string;
  record: {
    kind: "customer" | "carrier" | "vendor" | "agent" | "other";
    name: string;
    tax_id: string | null;
    tax_id_type: "RNC" | "Tax ID" | "VAT" | null;
    email: string | null;
    phone: string | null;
    address: string | null;
    credit_days: 0 | 15 | 21 | 30;
    created_at?: string;
    data: Record<string, unknown>;
  };
}

export interface MasterRow {
  externalId: string;
  carrierRef: Ref;
  record: {
    number: string;
    master_number: string;
    mode: "ocean" | "air";
    vessel_or_flight: string | null;
    voyage: string | null;
    origin_port_id: string | null;
    destination_port_id: string | null;
    etd: string | null;
    eta: string | null;
    atd: string | null;
    ata: string | null;
    stage_key: string;
  };
}

export interface QuoteRow {
  externalId: string;
  accountRef: string;
  record: {
    number: string;
    service_type: ServiceType;
    status: "draft" | "sent" | "accepted" | "expired" | "rejected" | "converted";
    origin: string | null;
    destination: string | null;
    currency: "USD" | "DOP";
    notes: string | null;
    valid_until: string | null;
    created_at?: string;
    data: Record<string, unknown>;
  };
}

export interface ShipmentRow {
  externalId: string;
  accountRef: string;
  refs: {
    shipper: Ref;
    consignee: Ref;
    notify: Ref;
    carrier: Ref;
    originAgent: Ref;
    master: Ref;
    quote: Ref;
  };
  record: {
    number: string;
    mode: "ocean" | "air" | null;
    direction: "import" | "export";
    service_type: ServiceType;
    stage_key: string;
    origin_port_id: string | null;
    destination_port_id: string | null;
    incoterm: string | null;
    vessel_or_flight: string | null;
    voyage: string | null;
    etd: string | null;
    eta: string | null;
    atd: string | null;
    ata: string | null;
    booking_number: string | null;
    bl_number: string | null;
    cargo_description: string | null;
    packages: number | null;
    weight_kg: number | null;
    volume_cbm: number | null;
    freight_terms: "prepaid" | "collect" | null;
    created_at?: string;
    data: Record<string, unknown>;
  };
}

export type ServiceType =
  | "mar_import" | "mar_export" | "aire_import" | "aire_export" | "aduana" | "transporte";

export interface QuoteLineRow {
  externalId: string;
  quoteRef: string;
  /** Costo total de la línea (quote_line_costs.cost); null si Linbis no tiene costo */
  cost: { amount: number; currency: "USD" | "DOP" } | null;
  record: {
    service: string;
    charge_type_code: string;
    item_description: string | null;
    qty: number;
    unit_price: number;
    currency: "USD" | "DOP";
    taxable: boolean;
    sort_order: number;
  };
}

export interface ShipmentChargeRow {
  externalId: string;
  shipmentRef: string;
  /** Costo por unidad (shipment_charge_costs.unit_cost); null si Linbis no tiene costo */
  cost: { unitCost: number; currency: "USD" | "DOP" } | null;
  record: {
    charge_type_id: string;
    description: string;
    quantity: number;
    unit: "kg" | "cbm" | "flat";
    unit_price: number;
    currency: "USD" | "DOP";
    tax_rate: number;
    sort_order: number;
  };
}

export type EntityKey =
  | "accounts" | "masters" | "quotes" | "shipments" | "quote_lines" | "shipment_charges";

export interface RowIssue {
  entity: EntityKey;
  externalId: string;
  number: string;
  level: "error" | "warning";
  message: string;
}

export interface TransformResult {
  accounts: AccountRow[];
  masters: MasterRow[];
  quotes: QuoteRow[];
  shipments: ShipmentRow[];
  quote_lines: QuoteLineRow[];
  shipment_charges: ShipmentChargeRow[];
  issues: RowIssue[];
}

// ── Utilidades ───────────────────────────────────────────────────────────────────

const STAGES = new Set([
  "draft", "booked", "picked_up", "at_origin", "in_transit",
  "at_destination", "out_for_delivery", "delivered", "completed", "cancelled",
]);
const INCOTERMS = new Set(["EXW", "FCA", "FAS", "FOB", "CFR", "CIF", "CPT", "CIP", "DAP", "DPU", "DDP"]);

/**
 * Puertos creados a mano en Linbis (id interno, no UN/LOCODE) → código UN/LOCODE.
 * Solo los que se pueden asignar sin ambigüedad; el resto queda sin puerto y con aviso.
 */
export const CUSTOM_PORT_ALIASES: Record<string, string> = {
  "RIO HAINA": "DOHAI",
  "SANTO DOMINGO|DO": "DOSDQ",
  "PUERTO PLATA": "DOPOP",
  "GENOVA": "ITGOA",
  "GUANG ZHOU": "CNCAN",
  "GUATEMALA CITY": "GTGUA",
  "JACKSONVILLE": "USJAX",
  "RIO DE JANEIRO (ITAGUAI)": "BRIGI",
  "GEORGETOWN, KY ; KYGEC": "KYGEC",
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function text(v: string | null | undefined): string | null {
  if (v == null) return null;
  const t = v.trim();
  return t ? neutralizeFormula(t) : null;
}

/** Fecha ISO de Linbis (2026-12-02T00:00:00.000Z) → 2026-12-02. Nunca reinterpreta dd/mm. */
export function isoDate(v: string | null | undefined): string | null {
  if (!v) return null;
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(v);
  return m ? m[1] : null;
}

function positiveInt(v: number | null | undefined): number | null {
  return v != null && Number.isFinite(v) && v > 0 ? Math.round(v) : null;
}

function nonNegative(v: number | null | undefined): number | null {
  return v != null && Number.isFinite(v) && v >= 0 ? v : null;
}

export function serviceTypeOf(mode: string | null | undefined, op: string | null | undefined): {
  serviceType: ServiceType; direction: "import" | "export"; note?: string;
} {
  const m = (mode ?? "").toUpperCase();
  const o = (op ?? "").toUpperCase();
  if (m === "GROUND" || o === "DOMESTIC") return { serviceType: "transporte", direction: "import" };
  const air = m === "AIR";
  if (o === "IMPORT") return { serviceType: air ? "aire_import" : "mar_import", direction: "import" };
  if (o === "EXPORT") return { serviceType: air ? "aire_export" : "mar_export", direction: "export" };
  // CROSS_TRADE u otro: Clickargo no tiene triangulación; se trata como exportación
  return {
    serviceType: air ? "aire_export" : "mar_export",
    direction: "export",
    note: `Operación ${o || "sin tipo"} de Linbis importada como exportación`,
  };
}

function stageOf(code: string | null | undefined): string {
  const k = (code ?? "").toLowerCase();
  return STAGES.has(k) ? k : "booked";
}

/** Crea un resolvedor de puertos con el catálogo del respaldo. */
export function portResolver(ports: LinbisBackup["ports"]) {
  return (id: string | null | undefined): { code: string | null; label: string | null } => {
    if (!id) return { code: null, label: null };
    if (/^[A-Z]{5}$/.test(id)) return { code: id, label: ports[id]?.name ?? id };
    const p = ports[id];
    const name = (p?.name ?? "").trim().toUpperCase();
    const alias = CUSTOM_PORT_ALIASES[`${name}|${p?.countryId ?? ""}`] ?? CUSTOM_PORT_ALIASES[name];
    return { code: alias ?? null, label: p?.name ?? null };
  };
}

function creditDaysOf(term: string | null | undefined): { days: 0 | 15 | 21 | 30; exact: boolean } {
  if (!term) return { days: 0, exact: true };
  if (/contado|cash|cod/i.test(term)) return { days: 0, exact: true };
  const n = Number(/(\d+)/.exec(term)?.[1]);
  if (n === 15 || n === 21 || n === 30) return { days: n, exact: true };
  return { days: 0, exact: false };
}

function validRnc(v: string): boolean {
  return /^\d{9}$|^\d{11}$/.test(v);
}

/**
 * Código de cargo de Linbis → código del catálogo global `charge_types`.
 * Lo que no esté aquí va a `otro` con el nombre de Linbis en la descripción, así no se
 * pierde información. Es un adaptador de importación: no define categorías nuevas.
 */
export const LINBIS_CHARGE_MAP: Record<string, string> = {
  OCEAN: "flete", LCL: "flete", AIR: "flete", AF: "flete", FRT: "flete",
  BL: "bl_fee", AWB: "bl_fee",
  GA: "aduana", CUSTOMS: "aduana", CUSTOMSO: "aduana", CUS: "aduana",
  VER: "verificacion", VDGA: "verificacion", EXAM: "inspeccion",
  CFS: "cfs",
  THCD: "dthc_lcl",
  FHC: "fhc_lcl", FHCD: "fhc_lcl",
  STORAGE: "almacenaje", PGALM: "almacenaje",
  INS: "seguro", INSURANCE: "seguro",
  TRANSP: "otro", TRANSS: "otro",
};

/** THC sin destino explícito: en importación es en destino, en exportación en origen. */
function chargeTypeOf(code: string | null | undefined, direction: "import" | "export"): string {
  const c = (code ?? "").toUpperCase();
  if (c === "THC") return direction === "import" ? "thc_destino" : "thc_origen";
  return LINBIS_CHARGE_MAP[c] ?? "otro";
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Cantidad, precio y costo unitario. Los precios en Clickargo tienen 2 decimales: si
 * qty × precio redondeado no da exactamente el monto de Linbis (mínimos aplicados,
 * tarifas con más decimales) o el costo por unidad no cuadra, se importa 1 × monto
 * total para que venta y costo coincidan al centavo con Linbis.
 */
export function qtyAndPrice(
  qty: number | null | undefined,
  rate: number | null | undefined,
  amount: number | null | undefined,
  expense = 0,
) {
  const a = round2(Math.max(amount ?? 0, 0));
  const q = qty ?? 0;
  const r = round2(rate ?? 0);
  const exact = (n: number) => Math.abs(n) < 0.005;
  if (q > 0 && r >= 0 && exact(round2(q * r) - a) && (expense <= 0 || exact(round2(round2(expense / q) * q) - expense))) {
    return { qty: q, price: r, unitCost: expense > 0 ? round2(expense / q) : 0, collapsed: false };
  }
  return { qty: 1, price: a, unitCost: expense, collapsed: true };
}

// ── Transformación ───────────────────────────────────────────────────────────────

export function transformLinbisBackup(backup: LinbisBackup): TransformResult {
  const issues: RowIssue[] = [];
  const port = portResolver(backup.ports);
  const accountIds = new Set(backup.accounts.map((a) => a.id));
  const quoteIds = new Set(backup.quotes.map((q) => q.id));

  const warn = (entity: EntityKey, externalId: string, number: string, message: string) =>
    issues.push({ entity, externalId, number, level: "warning", message });
  const fail = (entity: EntityKey, externalId: string, number: string, message: string) =>
    issues.push({ entity, externalId, number, level: "error", message });

  // ── Cuentas ──
  const accounts: AccountRow[] = backup.accounts.map((a) => {
    const kindRaw = (a.type ?? "").toLowerCase();
    const kind = (["customer", "carrier", "vendor", "agent", "other"] as const)
      .find((k) => k === kindRaw) ?? "other";

    let taxId = text(a.taxId);
    let taxIdType: AccountRow["record"]["tax_id_type"] = null;
    const t = (a.taxIdType ?? "").toUpperCase();
    if (taxId && t === "RNC") {
      const digits = taxId.replace(/\D/g, "");
      if (validRnc(digits)) { taxId = digits; taxIdType = "RNC"; }
      else warn("accounts", a.id, a.name, `RNC "${taxId}" no tiene 9 u 11 dígitos; se guarda sin tipo`);
    } else if (taxId && t === "VAT") taxIdType = "VAT";
    else if (taxId) taxIdType = "Tax ID";

    const credit = creditDaysOf(a.paymentTerm?.name);
    if (!credit.exact) {
      warn("accounts", a.id, a.name,
        `Plazo "${a.paymentTerm?.name}" no existe en Clickargo (0/15/21/30); se dejó en contado`);
    }

    const addr = a.addresses?.[0];
    const address = addr
      ? text([addr.line1, addr.city, addr.state, addr.postalCode, addr.countryCode]
          .map((p) => (p ?? "").trim()).filter(Boolean).join(", "))
      : null;

    // Linbis permite varios correos separados por coma/punto y coma en un solo campo
    const emails = (a.email ?? "").split(/[,;\s]+/).map((e) => e.trim()).filter(Boolean);
    const validEmails = emails.filter((e) => EMAIL_RE.test(e));
    const email = validEmails[0] ?? null;
    if (emails.length > validEmails.length) {
      warn("accounts", a.id, a.name, `Correo inválido "${emails.find((e) => !EMAIL_RE.test(e))}"; no se importó`);
    }

    return {
      externalId: a.id,
      record: {
        kind,
        name: text(a.name) ?? a.id,
        tax_id: taxId,
        tax_id_type: taxIdType,
        email,
        phone: text(a.phone),
        address,
        credit_days: credit.days,
        ...(a.createdAt ? { created_at: a.createdAt } : {}),
        data: {
          linbis: {
            account_number: a.accountNumber ?? null,
            legal_name: a.legalName ?? null,
            roles: (a.roles ?? []).map((r) => r.role),
            payment_term: a.paymentTerm?.name ?? null,
            other_emails: validEmails.slice(1),
            notes: text(a.notes),
          },
        },
      },
    };
  });

  // ── Masters (solo consolidaciones; un master DIRECT es un embarque) ──
  const masterRows = backup.shipments.filter(
    (s) => s.shipmentClass === "MASTER" && s.shipmentType === "CONSOLIDATION",
  );
  const masterIds = new Set(masterRows.map((m) => m.id));
  const masters: MasterRow[] = [];
  for (const m of masterRows) {
    const air = (m.mode ?? "").toUpperCase() === "AIR";
    const masterNumber = text(air ? m.mawbNumber : m.mblNumber) ?? text(m.mblNumber ?? m.mawbNumber);
    if (!masterNumber) warn("masters", m.id, m.shipmentNumber, "Sin MBL/AWB en Linbis; se usa el número de expediente");
    const o = port(m.originPortId), d = port(m.destinationPortId);
    if (m.originPortId && !o.code) warn("masters", m.id, m.shipmentNumber, `Puerto de origen "${o.label}" sin código UN/LOCODE`);
    if (m.destinationPortId && !d.code) warn("masters", m.id, m.shipmentNumber, `Puerto de destino "${d.label}" sin código UN/LOCODE`);
    masters.push({
      externalId: m.id,
      carrierRef: (air ? m.airlineId : m.oceanCarrierId) ?? null,
      record: {
        number: m.shipmentNumber,
        master_number: masterNumber ?? m.shipmentNumber,
        mode: air ? "air" : "ocean",
        vessel_or_flight: text(air ? m.flightNumber : m.vesselName),
        voyage: text(m.voyageNumber),
        origin_port_id: o.code,
        destination_port_id: d.code,
        etd: isoDate(m.etd),
        eta: isoDate(m.eta),
        atd: isoDate(m.atd),
        ata: isoDate(m.ata),
        stage_key: stageOf(m.flowStageCode),
      },
    });
  }

  // ── Cotizaciones ──
  const quotes: QuoteRow[] = [];
  for (const q of backup.quotes) {
    if (!q.customerId || !accountIds.has(q.customerId)) {
      fail("quotes", q.id, q.quoteNumber, "El cliente no está en el respaldo");
      continue;
    }
    const svc = serviceTypeOf(q.mode, q.operationType);
    if (svc.note) warn("quotes", q.id, q.quoteNumber, svc.note);
    const statusRaw = (q.status ?? "").toLowerCase();
    const status = (["draft", "sent", "accepted", "expired", "rejected", "converted"] as const)
      .find((s) => s === statusRaw) ?? "draft";
    const currency = q.currencyId === "DOP" ? "DOP" : "USD";
    if (q.currencyId && q.currencyId !== "USD" && q.currencyId !== "DOP") {
      warn("quotes", q.id, q.quoteNumber, `Moneda ${q.currencyId} no soportada; se importó como USD`);
    }
    const o = port(q.originPortId), d = port(q.destinationPortId);
    quotes.push({
      externalId: q.id,
      accountRef: q.customerId,
      record: {
        number: q.quoteNumber,
        service_type: svc.serviceType,
        status,
        origin: o.code ?? text(o.label),
        destination: d.code ?? text(d.label),
        currency,
        notes: text(q.remarks),
        valid_until: isoDate(q.validTo),
        ...(q.createdAt ? { created_at: q.createdAt } : {}),
        data: {
          linbis: {
            operation_type: q.operationType ?? null,
            service_scope: q.serviceType ?? null,
            transit_days: q.transitDays ?? null,
            pieces: q.pieces ?? null,
            gross_weight_kg: q.grossWeightKg ?? null,
            volume_cbm: q.volumeCbm ?? null,
            total_sell: q.totalSell ?? null,
            description_of_goods: text(q.descriptionOfGoods),
          },
        },
      },
    });
  }

  // ── Embarques: houses + masters DIRECT + houses sueltos ──
  const shipments: ShipmentRow[] = [];
  for (const s of backup.shipments) {
    if (masterIds.has(s.id)) continue; // ya es un master
    const svc = serviceTypeOf(s.mode, s.operationType);
    if (svc.note) warn("shipments", s.id, s.shipmentNumber, svc.note);

    const fallbackCustomer = svc.direction === "import" ? s.consigneeId : s.shipperId;
    const accountRef = [s.billToId, fallbackCustomer, s.shipperId, s.consigneeId]
      .find((id) => id && accountIds.has(id));
    if (!accountRef) {
      fail("shipments", s.id, s.shipmentNumber, "Ningún cliente (facturar a / consignatario / embarcador) está en el respaldo");
      continue;
    }

    const ref = (id: string | null | undefined, label: string): Ref => {
      if (!id) return null;
      if (accountIds.has(id)) return id;
      warn("shipments", s.id, s.shipmentNumber, `${label} no está en el respaldo; se dejó vacío`);
      return null;
    };

    const air = (s.mode ?? "").toUpperCase() === "AIR";
    const mode = (s.mode ?? "").toUpperCase() === "OCEAN" ? "ocean" : air ? "air" : null;
    const isHouse = s.shipmentClass === "HOUSE";
    const bl = isHouse
      ? text(air ? s.hawbNumber : s.hblNumber) ?? text(s.hblNumber ?? s.hawbNumber)
      : text(air ? s.mawbNumber : s.mblNumber) ?? text(s.mblNumber ?? s.mawbNumber ?? s.hblNumber);

    const masterRef = s.masterId && masterIds.has(s.masterId) ? s.masterId : null;
    if (s.masterId && !masterRef) warn("shipments", s.id, s.shipmentNumber, "El master no está en el respaldo; se importó sin master");

    const o = port(s.originPortId), d = port(s.destinationPortId);
    if (s.originPortId && !o.code) warn("shipments", s.id, s.shipmentNumber, `Puerto de origen "${o.label}" sin código UN/LOCODE`);
    if (s.destinationPortId && !d.code) warn("shipments", s.id, s.shipmentNumber, `Puerto de destino "${d.label}" sin código UN/LOCODE`);

    const incoterm = s.incotermId && INCOTERMS.has(s.incotermId.toUpperCase()) ? s.incotermId.toUpperCase() : null;
    const terms = (s.freightTerms ?? "").toLowerCase();

    shipments.push({
      externalId: s.id,
      accountRef,
      refs: {
        shipper: ref(s.shipperId, "Embarcador"),
        consignee: ref(s.consigneeId, "Consignatario"),
        notify: ref(s.notifyPartyId, "Notificar a"),
        carrier: ref(air ? s.airlineId : s.oceanCarrierId, air ? "Aerolínea" : "Naviera"),
        originAgent: svc.direction === "import" ? ref(s.forwardingAgentId, "Agente de origen") : null,
        master: masterRef,
        quote: s.sourceQuoteId && quoteIds.has(s.sourceQuoteId) ? s.sourceQuoteId : null,
      },
      record: {
        number: s.shipmentNumber,
        mode,
        direction: svc.direction,
        service_type: svc.serviceType,
        stage_key: stageOf(s.flowStageCode),
        origin_port_id: o.code,
        destination_port_id: d.code,
        incoterm,
        vessel_or_flight: text(air ? s.flightNumber : s.vesselName),
        voyage: text(s.voyageNumber),
        etd: isoDate(s.etd),
        eta: isoDate(s.eta),
        atd: isoDate(s.atd),
        ata: isoDate(s.ata),
        booking_number: text(s.bookingNumber),
        bl_number: bl,
        cargo_description: null,
        packages: positiveInt(s.pieces),
        weight_kg: nonNegative(s.grossWeightKg),
        volume_cbm: nonNegative(s.volumeCbm),
        freight_terms: terms === "prepaid" || terms === "collect" ? terms : null,
        ...(s.createdAt ? { created_at: s.createdAt } : {}),
        data: {
          linbis: {
            file_number: s.fileNumber ?? null,
            shipment_class: s.shipmentClass ?? null,
            shipment_type: s.shipmentType ?? null,
            house_sequence: s.houseSequence ?? null,
            service_level: s.serviceLevel ?? null,
            chargeable_weight: s.chargeableWeight ?? null,
            origin_port: o.code ? null : o.label,
            destination_port: d.code ? null : d.label,
          },
        },
      },
    });
  }

  // ── Cargos ──
  const quoteDirection = new Map(backup.quotes.map((q) => [q.id, serviceTypeOf(q.mode, q.operationType).direction]));
  const importedQuotes = new Set(quotes.map((q) => q.externalId));
  const shipmentById = new Map(backup.shipments.map((s) => [s.id, s]));
  const importedShipments = new Set(shipments.map((s) => s.externalId));

  const quote_lines: QuoteLineRow[] = [];
  const shipment_charges: ShipmentChargeRow[] = [];
  let skippedMasterCharges = 0;

  for (const c of backup.charges ?? []) {
    const label = text(c.name) ?? text(c.code) ?? "Cargo";
    const description = text(c.description) ?? label;
    const currency = c.currency === "DOP" ? "DOP" : "USD";
    if (c.currency && c.currency !== "USD" && c.currency !== "DOP") {
      warn(c.entityType === "QUOTE" ? "quote_lines" : "shipment_charges", c.id, label,
        `Moneda ${c.currency} no soportada; se importó como USD`);
    }
    const taxed = (c.taxRate ?? 0) > 0;
    const sort = Math.round(c.sortOrder ?? 0);
    const expense = (c.expenseAmount ?? 0) > 0 ? round2(c.expenseAmount ?? 0) : 0;
    // En cotizaciones el costo es total por línea, así que no condiciona la cantidad
    const { qty, price, unitCost, collapsed } =
      qtyAndPrice(c.qty, c.rate, c.amount, c.entityType === "SHIPMENT" ? expense : 0);
    const expenseCurrency = c.expenseCurrency === "DOP" ? "DOP" : "USD";

    if (c.entityType === "QUOTE") {
      if (!importedQuotes.has(c.entityId)) continue; // la cotización no se importa → su cargo tampoco
      const typeCode = chargeTypeOf(c.code, quoteDirection.get(c.entityId) ?? "import");
      quote_lines.push({
        externalId: c.id,
        quoteRef: c.entityId,
        cost: expense > 0 ? { amount: expense, currency: expenseCurrency } : null,
        record: {
          service: description,
          charge_type_code: typeCode,
          item_description: typeCode === "otro" || description !== label ? description : null,
          qty,
          unit_price: price,
          currency,
          taxable: taxed,
          sort_order: sort,
        },
      });
      continue;
    }

    // SHIPMENT
    const s = shipmentById.get(c.entityId);
    if (!s) continue;
    if (masterIds.has(c.entityId)) {
      skippedMasterCharges++;
      continue; // Clickargo no tiene cargos a nivel de master consolidado
    }
    if (!importedShipments.has(c.entityId)) continue;
    const direction = serviceTypeOf(s.mode, s.operationType).direction;
    const qt = (c.qtyType ?? "").toUpperCase();
    const unit: ShipmentChargeRow["record"]["unit"] =
      collapsed ? "flat" : qt === "PER_CBM" ? "cbm" : qt === "PER_KG" || qt === "CHARGEABLE_WEIGHT" ? "kg" : "flat";
    shipment_charges.push({
      externalId: c.id,
      shipmentRef: c.entityId,
      cost: expense > 0 ? { unitCost, currency: expenseCurrency } : null,
      record: {
        charge_type_id: chargeTypeOf(c.code, direction),
        description,
        quantity: qty,
        unit,
        unit_price: price,
        currency,
        tax_rate: taxed ? 0.18 : 0,
        sort_order: sort,
      },
    });
  }

  if (skippedMasterCharges > 0) {
    warn("shipment_charges", "masters", "Masters consolidados",
      `${skippedMasterCharges} cargos están en el master consolidado y no en sus houses; Clickargo no tiene cargos de master, no se importaron`);
  }

  return { accounts, masters, quotes, shipments, quote_lines, shipment_charges, issues };
}
