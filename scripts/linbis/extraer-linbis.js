/*
 * Extractor de respaldo Linbis → Clickargo (SOLO LECTURA)
 * ------------------------------------------------------------------
 * Qué hace: lee cuentas, cotizaciones, embarques (masters y houses), los cargos
 * de cada cotización y embarque (venta y costo) y los puertos que usan, con las mismas consultas GET que hace la pantalla de
 * Linbis, y descarga un archivo linbis-respaldo-AAAA-MM-DD.json.
 *
 * Qué NO hace: no crea, edita ni borra nada en Linbis. Solo usa los
 * procedimientos de lectura account.list, quote.list, shipment.list,
 * charge.list y port.search. No envía datos a ningún otro sitio.
 *
 * El respaldo es "ligero": de los ~400 campos que Linbis devuelve por embarque
 * solo guarda los que usa el importador (ver CAMPOS). Así pesa ~200 KB en vez
 * de >1 MB, cabe en el límite de subida (4 MB) y viajan menos datos de clientes.
 * Los decimales que Linbis manda como texto ("1200.50") se convierten a número.
 *
 * Cómo usarlo:
 *   1. Inicia sesión en https://cargo.linbis.com con la cuenta de la empresa.
 *   2. Abre la consola del navegador (F12 → Consola).
 *   3. Pega este archivo completo y pulsa Enter.
 *   4. Sube el JSON descargado en Clickargo → Ajustes → Importar → "Respaldo de Linbis".
 *
 * El archivo contiene datos reales de clientes: guárdalo en fixtures/linbis/
 * (está en .gitignore) o bórralo después de importar. Nunca lo subas al repo.
 */
(async () => {
  "use strict";

  if (location.hostname !== "cargo.linbis.com") {
    console.error("Abre esto desde una pestaña de cargo.linbis.com con la sesión iniciada.");
    return;
  }

  const PAGE_SIZE = 100;
  const MAX_PAGES = 200;

  // Mismos campos que LinbisBackupSchema en web/src/lib/import/linbis-json.ts
  const CAMPOS = {
    accounts: [
      "id", "accountNumber", "name", "legalName", "type", "status", "taxId", "taxIdType",
      "email", "phone", "notes", "createdAt", "paymentTerm", "addresses", "roles",
    ],
    quotes: [
      "id", "quoteNumber", "status", "mode", "operationType", "serviceType", "customerId",
      "currencyId", "originPortId", "destinationPortId", "originPortName", "destinationPortName",
      "validTo", "transitDays", "pieces", "grossWeightKg", "volumeCbm", "totalSell", "remarks",
      "descriptionOfGoods", "createdAt",
    ],
    shipments: [
      "id", "shipmentNumber", "fileNumber", "flowStageCode", "status", "mode", "operationType",
      "shipmentType", "shipmentClass", "masterId", "houseSequence", "shipperId", "consigneeId",
      "notifyPartyId", "billToId", "forwardingAgentId", "oceanCarrierId", "airlineId",
      "originPortId", "destinationPortId", "originPortName", "destinationPortName", "vesselName",
      "voyageNumber", "flightNumber", "bookingNumber", "mblNumber", "hblNumber", "mawbNumber",
      "hawbNumber", "incotermId", "freightTerms", "sourceQuoteId", "pieces", "grossWeightKg",
      "volumeCbm", "chargeableWeight", "serviceLevel", "etd", "eta", "atd", "ata", "createdAt",
    ],
  };
  const NUMEROS = new Set([
    "transitDays", "pieces", "grossWeightKg", "volumeCbm", "totalSell", "houseSequence", "chargeableWeight",
  ]);

  async function query(proc, input) {
    const url = `/api/trpc/${proc}?batch=1&input=` +
      encodeURIComponent(JSON.stringify({ 0: { json: input } }));
    const res = await fetch(url, { method: "GET", credentials: "include" });
    if (!res.ok) throw new Error(`${proc}: HTTP ${res.status}`);
    const [item] = await res.json();
    if (item.error) throw new Error(`${proc}: ${item.error.json?.message ?? "error"}`);
    return item.result.data.json;
  }

  async function listAll(proc) {
    const out = [];
    for (let page = 1; page <= MAX_PAGES; page++) {
      const data = await query(proc, { page, limit: PAGE_SIZE });
      out.push(...data.items);
      const total = data.pagination?.total ?? out.length;
      console.log(`  ${proc}: ${out.length}/${total}`);
      if (data.items.length === 0 || out.length >= total) break;
    }
    return out;
  }

  function slim(rows, keys) {
    return rows.map((r) => {
      const o = {};
      for (const k of keys) {
        let v = r[k];
        if (v === undefined || v === null) continue;
        if (NUMEROS.has(k)) {
          v = Number(v);
          if (!Number.isFinite(v)) continue;
        } else if (k === "paymentTerm") {
          v = { name: v.name ?? null };
        } else if (k === "addresses") {
          v = v.slice(0, 1).map((a) => ({
            line1: a.line1 ?? null, city: a.city ?? null, state: a.state ?? null,
            postalCode: a.postalCode ?? null, countryCode: a.countryCode ?? null,
          }));
        } else if (k === "roles") {
          v = v.map((x) => ({ role: String(x.role) }));
        } else if (typeof v !== "string") {
          v = String(v);
        }
        o[k] = v;
      }
      return o;
    });
  }

  console.log("Leyendo Linbis (solo lectura)…");
  const accounts  = await listAll("account.list");
  const quotes    = await listAll("quote.list");
  const shipments = await listAll("shipment.list");

  // Catálogo de los puertos realmente usados (id → código/nombre/país/tipo)
  const portNames = new Map();
  const remember = (id, name) => { if (id && !portNames.has(id)) portNames.set(id, name ?? id); };
  for (const s of shipments) {
    remember(s.originPortId, s.originPortName);
    remember(s.destinationPortId, s.destinationPortName);
  }
  for (const q of quotes) {
    remember(q.originPortId, q.originPortName ?? q.originPort?.name);
    remember(q.destinationPortId, q.destinationPortName ?? q.destinationPort?.name);
  }

  const ports = {};
  for (const [id, name] of portNames) {
    let hits = await query("port.search", { query: name || id }).catch(() => []);
    let hit = hits.find((p) => p.id === id);
    if (!hit && /^[A-Z]{5}$/.test(id)) {
      hits = await query("port.search", { query: id }).catch(() => []);
      hit = hits.find((p) => p.id === id);
    }
    ports[id] = {
      id,
      name: hit?.name ?? name ?? null,
      countryId: hit?.countryId ?? null,
      type: hit?.type ?? null,
    };
  }
  console.log(`  puertos: ${Object.keys(ports).length}`);

  // Cargos (venta = income*, costo = expense*). Una consulta por cotización/embarque.
  const toNum = (v) => {
    if (v === null || v === undefined || v === "") return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };
  const charges = [];
  const targets = [
    ...quotes.map((q) => ["QUOTE", q.id]),
    ...shipments.map((s) => ["SHIPMENT", s.id]),
  ];
  for (let i = 0; i < targets.length; i++) {
    const [entityType, entityId] = targets[i];
    const list = await query("charge.list", { entityType, entityId });
    for (const c of list) {
      const o = {
        id: c.id,
        entityType,
        entityId,
        code: c.chargeCode?.code ?? null,
        name: c.chargeCode?.name ?? null,
        description: c.description ?? null,
        qtyType: c.incomeChargeQtyType ?? null,
        qty: toNum(c.incomeQuantity),
        rate: toNum(c.incomeRate),
        amount: toNum(c.incomeAmount),
        currency: c.incomeCurrencyId ?? null,
        taxRate: toNum(c.incomeTaxRate),
        expenseQty: toNum(c.expenseQuantity),
        expenseAmount: toNum(c.expenseAmount),
        expenseCurrency: c.expenseCurrencyId ?? null,
        sortOrder: toNum(c.sortOrder),
      };
      charges.push(Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null)));
    }
    if ((i + 1) % 25 === 0) console.log(`  cargos: ${i + 1}/${targets.length} registros revisados`);
  }
  console.log(`  cargos: ${charges.length}`);

  const backup = {
    source: "linbis",
    version: 1,
    exportedAt: new Date().toISOString(),
    accounts: slim(accounts, CAMPOS.accounts),
    quotes: slim(quotes, CAMPOS.quotes),
    shipments: slim(shipments, CAMPOS.shipments),
    ports,
    charges,
  };

  const json = JSON.stringify(backup);
  const blob = new Blob([json], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `linbis-respaldo-${backup.exportedAt.slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);

  console.log("Listo:", {
    cuentas: backup.accounts.length,
    cotizaciones: backup.quotes.length,
    embarques: backup.shipments.length,
    cargos: backup.charges.length,
    kb: Math.round(json.length / 1024),
  });
})();
