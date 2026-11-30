/*
 * Extractor de respaldo Linbis → Clickargo (SOLO LECTURA)
 * ------------------------------------------------------------------
 * Qué hace: lee cuentas, cotizaciones, embarques (masters y houses) y los
 * puertos que usan, con las mismas consultas GET que hace la pantalla de
 * Linbis, y descarga un archivo linbis-respaldo-AAAA-MM-DD.json.
 *
 * Qué NO hace: no crea, edita ni borra nada en Linbis. Solo usa los
 * procedimientos de lectura account.list, quote.list, shipment.list y
 * port.search. No envía datos a ningún otro sitio.
 *
 * Cómo usarlo:
 *   1. Inicia sesión en https://cargo.linbis.com con la cuenta de Box To Go.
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

  // Campos que no deben salir de Linbis (tokens internos, ids de tenant)
  const DROP = new Set(["securityKey", "tenantId"]);
  const clean = (rows) =>
    rows.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => !DROP.has(k))));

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
    ports[id] = hit
      ? { id, name: hit.name, countryId: hit.countryId, type: hit.type }
      : { id, name, countryId: null, type: null };
  }
  console.log(`  puertos: ${Object.keys(ports).length}`);

  const backup = {
    source: "linbis",
    version: 1,
    exportedAt: new Date().toISOString(),
    counts: { accounts: accounts.length, quotes: quotes.length, shipments: shipments.length },
    accounts: clean(accounts),
    quotes: clean(quotes),
    shipments: clean(shipments),
    ports,
  };

  const blob = new Blob([JSON.stringify(backup)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `linbis-respaldo-${backup.exportedAt.slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);

  console.log("Listo:", backup.counts);
})();
