import { describe, expect, it } from "vitest";
import {
  LinbisBackupSchema,
  isoDate,
  qtyAndPrice,
  serviceTypeOf,
  transformLinbisBackup,
  type LinbisBackup,
} from "./linbis-json";

// Datos ficticios con la misma forma que devuelve Linbis (no son datos reales)
function backup(): LinbisBackup {
  return LinbisBackupSchema.parse({
    source: "linbis",
    version: 1,
    exportedAt: "2026-11-30T15:00:00.000Z",
    accounts: [
      { id: "acc_cli", name: "CLIENTE DEMO SRL", type: "CUSTOMER", taxId: "1-31-96808-2", taxIdType: "RNC",
        email: "ops@demo.do, cuentas@demo.do", paymentTerm: { name: "21 DIAS" },
        addresses: [{ line1: "Av. 27 de Febrero 100", city: "Santo Domingo", countryCode: "DO" }],
        roles: [{ role: "CUSTOMER" }, { role: "CONSIGNEE" }], createdAt: "2026-10-22T12:00:00.000Z" },
      { id: "acc_nav", name: "NAVIERA DEMO", type: "CARRIER", taxId: "123", taxIdType: "RNC",
        paymentTerm: { name: "10 DIAS" } },
      { id: "acc_ag", name: "AGENTE ORIGEN", type: "AGENT", email: "no-es-correo" },
      { id: "acc_x", name: "=HYPERLINK(\"x\")", type: "PROSPECT" },
    ],
    quotes: [
      { id: "q1", quoteNumber: "BXCT0001", status: "CONVERTED", mode: "OCEAN", operationType: "IMPORT",
        customerId: "acc_cli", currencyId: "USD", originPortId: "CNSHA", destinationPortId: "DOCAU",
        validTo: "2026-12-14T00:00:00.000Z", totalSell: 8000, totalCost: 6000, profitMargin: 25,
        internalNotes: "margen negociado" },
      { id: "q2", quoteNumber: "BXCT0002", status: "DRAFT", mode: "OCEAN", operationType: "CROSS_TRADE",
        customerId: "acc_cli", currencyId: "EUR" },
      { id: "q3", quoteNumber: "BXCT0003", status: "DRAFT", mode: "AIR", operationType: "IMPORT",
        customerId: "no_existe" },
    ],
    shipments: [
      { id: "m1", shipmentNumber: "BXTGM0037", shipmentClass: "MASTER", shipmentType: "CONSOLIDATION",
        mode: "OCEAN", operationType: "IMPORT", flowStageCode: "AT_ORIGIN", mblNumber: "AMLU1020263778C",
        oceanCarrierId: "acc_nav", originPortId: "USMIA", destinationPortId: "cm_haina",
        etd: "2026-12-02T00:00:00.000Z", shipperId: "acc_ag", consigneeId: "acc_cli" },
      { id: "h1", shipmentNumber: "BXTGM0037-1", shipmentClass: "HOUSE", shipmentType: "CONSOLIDATION",
        masterId: "m1", mode: "OCEAN", operationType: "IMPORT", flowStageCode: "AT_ORIGIN",
        hblNumber: "BXTGSDQ02367", billToId: "acc_cli", shipperId: "acc_ag", consigneeId: "acc_cli",
        forwardingAgentId: "acc_ag", oceanCarrierId: "acc_nav", pieces: 0, grossWeightKg: 1200.5,
        freightTerms: "COLLECT", incotermId: "FOB", sourceQuoteId: "q1", totalCost: 900, profit: 300,
        originPortId: "USMIA", destinationPortId: "cm_dajabon" },
      { id: "d1", shipmentNumber: "BXTGM0040", shipmentClass: "MASTER", shipmentType: "DIRECT",
        mode: "OCEAN", operationType: "EXPORT", flowStageCode: "BOOKED", mblNumber: "MBL-DIRECT-1",
        shipperId: "acc_cli", consigneeId: "acc_ag", notifyPartyId: "fuera_del_respaldo",
        freightTerms: "PREPAID" },
      { id: "s_bad", shipmentNumber: "BXTGM0099", shipmentClass: "MASTER", shipmentType: "DIRECT",
        mode: "AIR", operationType: "IMPORT", shipperId: "zzz" },
    ],
    ports: {
      USMIA: { id: "USMIA", name: "Miami", countryId: "US", type: "MULTIMODAL" },
      cm_haina: { id: "cm_haina", name: "RIO HAINA", countryId: "DO", type: "OCEAN" },
      cm_dajabon: { id: "cm_dajabon", name: "DAJABON", countryId: "DO", type: "INLAND" },
    },
  });
}

describe("transformLinbisBackup", () => {
  const r = transformLinbisBackup(backup());
  const issue = (id: string) => r.issues.filter((i) => i.externalId === id).map((i) => i.message).join(" | ");

  it("cuentas: tipo, RNC, plazo, dirección y fórmulas", () => {
    const [cli, nav, ag, x] = r.accounts;
    expect(cli.record).toMatchObject({
      kind: "customer", tax_id: "131968082", tax_id_type: "RNC", credit_days: 21,
      address: "Av. 27 de Febrero 100, Santo Domingo, DO",
    });
    expect(cli.record.email).toBe("ops@demo.do");
    expect((cli.record.data.linbis as { other_emails: string[] }).other_emails).toEqual(["cuentas@demo.do"]);
    expect(issue("acc_cli")).toBe("");
    expect(nav.record.tax_id_type).toBeNull();        // RNC inválido → sin tipo (el trigger lo rechazaría)
    expect(nav.record.credit_days).toBe(0);
    expect(issue("acc_nav")).toMatch(/9 u 11 dígitos/);
    expect(issue("acc_nav")).toMatch(/10 DIAS/);
    expect(ag.record.email).toBeNull();
    expect(x.record.kind).toBe("other");
    expect(x.record.name.startsWith("'")).toBe(true);
  });

  it("masters: solo consolidaciones, con MBL y alias de puerto", () => {
    expect(r.masters).toHaveLength(1);
    expect(r.masters[0]).toMatchObject({
      externalId: "m1", carrierRef: "acc_nav",
      record: { master_number: "AMLU1020263778C", stage_key: "at_origin", origin_port_id: "USMIA",
        destination_port_id: "DOHAI", etd: "2026-12-02" },
    });
  });

  it("cotizaciones: servicio, estado, moneda y sin costos", () => {
    expect(r.quotes.map((q) => q.record.number)).toEqual(["BXCT0001", "BXCT0002"]);
    const q1 = r.quotes[0];
    expect(q1.record).toMatchObject({ service_type: "mar_import", status: "converted", origin: "CNSHA",
      destination: "DOCAU", valid_until: "2026-12-14" });
    const json = JSON.stringify(q1);
    expect(json).not.toMatch(/6000|profit|margen negociado/);
    expect(r.quotes[1].record).toMatchObject({ service_type: "mar_export", currency: "USD" });
    expect(issue("q2")).toMatch(/CROSS_TRADE/);
    expect(issue("q2")).toMatch(/EUR/);
    expect(r.issues.find((i) => i.externalId === "q3")?.level).toBe("error");
  });

  it("embarques: house con master, direct como embarque, sin costos", () => {
    expect(r.shipments.map((s) => s.record.number)).toEqual(["BXTGM0037-1", "BXTGM0040"]);
    const h = r.shipments[0];
    expect(h).toMatchObject({
      accountRef: "acc_cli",
      refs: { master: "m1", quote: "q1", originAgent: "acc_ag", carrier: "acc_nav" },
      record: { direction: "import", service_type: "mar_import", bl_number: "BXTGSDQ02367",
        packages: null, weight_kg: 1200.5, freight_terms: "collect", incoterm: "FOB",
        destination_port_id: null },
    });
    expect(JSON.stringify(h)).not.toMatch(/"profit"|totalCost|900/);
    expect(issue("h1")).toMatch(/DAJABON/);

    const d = r.shipments[1];
    expect(d).toMatchObject({ accountRef: "acc_cli",
      refs: { master: null, notify: null, originAgent: null },
      record: { direction: "export", bl_number: "MBL-DIRECT-1", stage_key: "booked", freight_terms: "prepaid" } });
    expect(issue("d1")).toMatch(/Notificar a/);

    expect(r.issues.find((i) => i.externalId === "s_bad")?.level).toBe("error");
  });
});

describe("cargos", () => {
  function withCharges() {
    const raw = JSON.parse(JSON.stringify(backup()));
    raw.charges = [
      // cotización q1 (import): flete con costo, verificación con ITBIS
      { id: "c1", entityType: "QUOTE", entityId: "q1", code: "OCEAN", name: "Ocean Freight", description: "Ocean Freight",
        qtyType: "FLAT", qty: "2", rate: "1500", amount: "3000", currency: "USD", taxRate: "0",
        expenseAmount: "2400", expenseCurrency: "USD", sortOrder: 0 },
      { id: "c2", entityType: "QUOTE", entityId: "q1", code: "VER", name: "Verificacion", description: "Verificacion",
        qtyType: "FLAT", qty: "1", rate: "85", amount: "85", currency: "USD", taxRate: "18", sortOrder: 1 },
      // THC en importación → destino; código desconocido → otro con descripción
      { id: "c3", entityType: "QUOTE", entityId: "q1", code: "THC", name: "Terminal Handling Charge", description: "THC",
        qty: "1", rate: "120", amount: "120", currency: "USD", taxRate: "0", sortOrder: 2 },
      { id: "c4", entityType: "QUOTE", entityId: "q1", code: "VUCE", name: "VUCE", description: "VUCE",
        qty: "1", rate: "15", amount: "15", currency: "USD", sortOrder: 3 },
      // cotización que no se importa → su cargo tampoco
      { id: "c5", entityType: "QUOTE", entityId: "q3", code: "AIR", amount: "10", qty: "1", rate: "10", currency: "USD" },
      // house h1: mínimo aplicado (qty × rate ≠ amount) → 1 × amount, unidad flat
      { id: "c6", entityType: "SHIPMENT", entityId: "h1", code: "CFS", name: "CFS", description: "CFS",
        qtyType: "PER_CBM", qty: "2", rate: "35", amount: "150", currency: "USD", taxRate: "18",
        expenseAmount: "90", expenseCurrency: "USD", sortOrder: 0 },
      // house h1: por kg sin mínimo, costo por unidad
      { id: "c7", entityType: "SHIPMENT", entityId: "h1", code: "AIR", name: "Air Freight", description: "Air Freight",
        qtyType: "CHARGEABLE_WEIGHT", qty: "100", rate: "2.5", amount: "250", currency: "USD", taxRate: "0",
        expenseAmount: "200", sortOrder: 1 },
      // cargo en master consolidado → no se importa (aviso)
      { id: "c8", entityType: "SHIPMENT", entityId: "m1", code: "OCEAN", qty: "1", rate: "900", amount: "900", currency: "USD" },
    ];
    return transformLinbisBackup(LinbisBackupSchema.parse(raw));
  }

  it("líneas de cotización: catálogo, ITBIS, costo total y descripción", () => {
    const r = withCharges();
    expect(r.quote_lines.map((l) => l.externalId)).toEqual(["c1", "c2", "c3", "c4"]);
    const [flete, ver, thc, vuce] = r.quote_lines;
    expect(flete).toMatchObject({ quoteRef: "q1", cost: { amount: 2400, currency: "USD" },
      record: { charge_type_code: "flete", qty: 2, unit_price: 1500, taxable: false, item_description: null } });
    expect(ver.record).toMatchObject({ charge_type_code: "verificacion", taxable: true });
    expect(ver.cost).toBeNull();
    expect(thc.record.charge_type_code).toBe("thc_destino");
    expect(vuce.record).toMatchObject({ charge_type_code: "otro", item_description: "VUCE" });
  });

  it("cargos de embarque: mínimo aplicado, unidad, costo por unidad y masters", () => {
    const r = withCharges();
    expect(r.shipment_charges.map((c) => c.externalId)).toEqual(["c6", "c7"]);
    const [cfs, air] = r.shipment_charges;
    expect(cfs).toMatchObject({ shipmentRef: "h1", cost: { unitCost: 90 },
      record: { charge_type_id: "cfs", quantity: 1, unit_price: 150, unit: "flat", tax_rate: 0.18 } });
    expect(air).toMatchObject({ cost: { unitCost: 2 },
      record: { charge_type_id: "flete", quantity: 100, unit_price: 2.5, unit: "kg", tax_rate: 0 } });
    expect(r.issues.some((i) => i.entity === "shipment_charges" && /master consolidado/.test(i.message))).toBe(true);
  });

  it("qtyAndPrice cuadra venta y costo al centavo con Linbis", () => {
    expect(qtyAndPrice(3, 33.333, 100)).toMatchObject({ qty: 1, price: 100, collapsed: true });
    expect(qtyAndPrice(4, 2.5, 10, 7.01)).toMatchObject({ qty: 1, price: 10, unitCost: 7.01, collapsed: true });
    expect(qtyAndPrice(4, 2.5, 10, 6)).toMatchObject({ qty: 4, price: 2.5, unitCost: 1.5, collapsed: false });
    expect(qtyAndPrice(0, 50, 50)).toMatchObject({ qty: 1, price: 50 });
  });

  it("respaldos sin cargos siguen siendo válidos", () => {
    const r = transformLinbisBackup(backup());
    expect(r.quote_lines).toEqual([]);
    expect(r.shipment_charges).toEqual([]);
  });
});

describe("utilidades", () => {
  it("isoDate no reinterpreta dd/mm", () => {
    expect(isoDate("2026-03-04T00:00:00.000Z")).toBe("2026-03-04");
    expect(isoDate("04/03/2026")).toBeNull();
    expect(isoDate(null)).toBeNull();
  });

  it("serviceTypeOf", () => {
    expect(serviceTypeOf("AIR", "IMPORT")).toMatchObject({ serviceType: "aire_import", direction: "import" });
    expect(serviceTypeOf("GROUND", "EXPORT").serviceType).toBe("transporte");
    expect(serviceTypeOf("OCEAN", "DOMESTIC").serviceType).toBe("transporte");
  });

  it("acepta decimales como texto (así los envía Linbis)", () => {
    const b = backup();
    const raw = JSON.parse(JSON.stringify(b));
    raw.shipments[1].grossWeightKg = "1200.50";
    raw.shipments[1].volumeCbm = "3.2";
    raw.quotes[0].totalSell = "8000.00";
    raw.quotes[0].pieces = "";
    const parsed = LinbisBackupSchema.parse(raw);
    expect(parsed.shipments[1].grossWeightKg).toBe(1200.5);
    expect(parsed.shipments[1].volumeCbm).toBe(3.2);
    expect(parsed.quotes[0].totalSell).toBe(8000);
    expect(parsed.quotes[0].pieces).toBeNull();
    expect(LinbisBackupSchema.safeParse({ ...raw, quotes: [{ ...raw.quotes[0], pieces: "abc" }] }).success).toBe(false);
  });

  it("rechaza archivos que no son respaldo de Linbis", () => {
    expect(LinbisBackupSchema.safeParse({ source: "otra", version: 1 }).success).toBe(false);
  });
});
