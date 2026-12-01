"use server";

/**
 * Importación de un respaldo JSON completo de Linbis (scripts/linbis/extraer-linbis.js).
 * Flujo: subir → vista previa (lotes 'previewed') → confirmar → (opcional) deshacer.
 * Usa la sesión del usuario (RLS), nunca service_role. Solo dueño/administrador.
 */
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { tenantFromHost } from "@/lib/tenant";
import { errUrl, okUrl } from "@/lib/messages";
import { tenantBase } from "@/lib/tenant-url";
import { handleActionError } from "@/lib/action-error";
import {
  LINBIS_SOURCE,
  LinbisBackupSchema,
  transformLinbisBackup,
  type AccountRow,
  type EntityKey,
  type MasterRow,
  type QuoteLineRow,
  type QuoteRow,
  type ShipmentChargeRow,
  type ShipmentRow,
} from "@/lib/import/linbis-json";

// Debe coincidir con experimental.serverActions.bodySizeLimit en next.config.ts
const MAX_FILE_BYTES = 4 * 1024 * 1024;
const ORDER: EntityKey[] = ["accounts", "masters", "quotes", "shipments", "quote_lines", "shipment_charges"];
/** Entidades con external_source/external_id propios (las líneas de cargo no los tienen). */
const PARENT_ENTITIES = new Set<EntityKey>(["accounts", "masters", "quotes", "shipments"]);
/** Tabla destino de cada entidad del respaldo. */
const TABLE: Record<EntityKey, string> = {
  accounts: "accounts", masters: "masters", quotes: "quotes", shipments: "shipments",
  quote_lines: "quote_lines", shipment_charges: "shipment_charges",
};
const CHUNK = 100;

type SupabaseClient = Awaited<ReturnType<typeof createClient>>;
type AnyRow = AccountRow | MasterRow | QuoteRow | ShipmentRow | QuoteLineRow | ShipmentChargeRow;
type IdMaps = Record<"accounts" | "masters" | "quotes" | "shipments", Map<string, string>>;

const GroupIdSchema = z.string().uuid();

async function requireOwnerOrAdmin(supabase: SupabaseClient, tenantId: string) {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: m } = await supabase
    .from("memberships")
    .select("role")
    .eq("tenant_id", tenantId)
    .eq("user_id", user.id)
    .eq("is_active", true)
    .maybeSingle();
  return m && ["owner", "admin"].includes(m.role as string) ? user : null;
}

// ── 1. Subir y preparar vista previa ────────────────────────────────────────────

export async function uploadLinbisBackup(formData: FormData) {
  const base = `${await tenantBase()}/ajustes/importar`;
  const supabase = await createClient();
  const tenant = await tenantFromHost();
  const user = await requireOwnerOrAdmin(supabase, tenant.id);
  if (!user) redirect(errUrl(base, "import_sin_permiso"));

  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) redirect(errUrl(base, "import_sin_datos"));
  if (file.size > MAX_FILE_BYTES) redirect(errUrl(base, "import_archivo_muy_grande"));
  if (!file.name.toLowerCase().endsWith(".json")) redirect(errUrl(base, "import_json_tipo_invalido"));

  let parsed;
  try {
    const json: unknown = JSON.parse(new TextDecoder("utf-8").decode(await file.arrayBuffer()));
    parsed = LinbisBackupSchema.safeParse(json);
  } catch {
    redirect(errUrl(base, "import_json_formato_invalido"));
  }
  if (!parsed.success) redirect(errUrl(base, "import_json_formato_invalido"));

  const result = transformLinbisBackup(parsed.data);
  const groupId = crypto.randomUUID();

  try {
    for (const entity of ORDER) {
      const rows = result[entity] as AnyRow[];
      const failed = result.issues.filter((i) => i.entity === entity && i.level === "error");
      if (!PARENT_ENTITIES.has(entity) && rows.length === 0 && failed.length === 0) continue;
      const { data: batch, error } = await supabase
        .from("import_batches")
        .insert({
          tenant_id: tenant.id,
          group_id: groupId,
          source: "linbis_json",
          entity,
          file_name: file.name.slice(0, 200),
          status: "previewed",
          row_count: rows.length + failed.length,
          error_count: failed.length,
          duplicate_action: "skip",
          created_by: user.id,
        })
        .select("id")
        .single();
      if (error || !batch) throw error ?? new Error("batch insert");

      const warningsBy = new Map<string, string[]>();
      for (const i of result.issues) {
        if (i.entity === entity && i.level === "warning") {
          warningsBy.set(i.externalId, [...(warningsBy.get(i.externalId) ?? []), i.message]);
        }
      }

      const importRows = [
        ...rows.map((r, idx) => ({
          batch_id: batch.id,
          row_number: idx + 1,
          status: "pending" as const,
          external_id: r.externalId,
          message: warningsBy.get(r.externalId)?.join(" · ") ?? null,
          raw_data: r,
        })),
        ...failed.map((f, idx) => ({
          batch_id: batch.id,
          row_number: rows.length + idx + 1,
          status: "error" as const,
          external_id: f.externalId,
          message: `${f.number}: ${f.message}`,
          raw_data: null,
        })),
      ];
      for (let i = 0; i < importRows.length; i += CHUNK) {
        const { error: rowsErr } = await supabase.from("import_rows").insert(importRows.slice(i, i + CHUNK));
        if (rowsErr) throw rowsErr;
      }

      await supabase.rpc("log_import_event", {
        _batch_id: batch.id,
        _event: "linbis_json_uploaded",
        _meta: { entity, rows: rows.length, errors: failed.length },
      });
    }
  } catch (err) {
    handleActionError(err, { tenant: tenant.id, action: "uploadLinbisBackup" });
    redirect(errUrl(base, "import_error_generico"));
  }

  redirect(`${base}/linbis/${groupId}`);
}

// ── 2. Confirmar ────────────────────────────────────────────────────────────────

/** Mapa id de Linbis → uuid de Clickargo para una entidad, incluyendo registros ya importados antes. */
async function existingIds(supabase: SupabaseClient, tenantId: string, entity: EntityKey, ids: string[]) {
  const map = new Map<string, string>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await supabase
      .from(TABLE[entity])
      .select("id, external_id")
      .eq("tenant_id", tenantId)
      .eq("external_source", LINBIS_SOURCE)
      .in("external_id", ids.slice(i, i + 200));
    for (const r of (data ?? []) as Array<{ id: string; external_id: string }>) map.set(r.external_id, r.id);
  }
  return map;
}

/** uuid de los padres (cotización/embarque) que ya tienen líneas: no se les agregan las de Linbis. */
async function parentsWithLines(supabase: SupabaseClient, table: "quote_lines" | "shipment_charges", parentIds: string[]) {
  const col = table === "quote_lines" ? "quote_id" : "shipment_id";
  const set = new Set<string>();
  for (let i = 0; i < parentIds.length; i += 200) {
    const { data } = await supabase.from(table).select(col).in(col, parentIds.slice(i, i + 200));
    for (const r of (data ?? []) as Array<Record<string, string>>) set.add(r[col]);
  }
  return set;
}

function buildRecord(entity: EntityKey, row: AnyRow, ids: IdMaps): { record: Record<string, unknown> } | { error: string } {
  const acc = (ref: string | null) => (ref ? ids.accounts.get(ref) ?? null : null);
  switch (entity) {
    case "accounts":
      return { record: { ...(row as AccountRow).record } };
    case "masters": {
      const m = row as MasterRow;
      return { record: { ...m.record, carrier_account_id: acc(m.carrierRef) } };
    }
    case "quotes": {
      const q = row as QuoteRow;
      const accountId = acc(q.accountRef);
      return accountId ? { record: { ...q.record, account_id: accountId } } : { error: "Cliente no importado" };
    }
    case "shipments": {
      const s = row as ShipmentRow;
      const accountId = acc(s.accountRef);
      if (!accountId) return { error: "Cliente no importado" };
      return {
        record: {
          ...s.record,
          account_id: accountId,
          shipper_account_id: acc(s.refs.shipper),
          consignee_account_id: acc(s.refs.consignee),
          notify_party_account_id: acc(s.refs.notify),
          carrier_account_id: acc(s.refs.carrier),
          origin_agent_account_id: acc(s.refs.originAgent),
          master_id: s.refs.master ? ids.masters.get(s.refs.master) ?? null : null,
          quote_id: s.refs.quote ? ids.quotes.get(s.refs.quote) ?? null : null,
        },
      };
    }
    case "quote_lines": {
      const l = row as QuoteLineRow;
      const quoteId = ids.quotes.get(l.quoteRef);
      return quoteId ? { record: { ...l.record, quote_id: quoteId } } : { error: "La cotización no se importó" };
    }
    case "shipment_charges": {
      const c = row as ShipmentChargeRow;
      const shipmentId = ids.shipments.get(c.shipmentRef);
      return shipmentId ? { record: { ...c.record, shipment_id: shipmentId } } : { error: "El embarque no se importó" };
    }
  }
}

/** Inserta los costos (tabla protegida por can_see_costs) de las líneas recién creadas. */
async function insertCosts(
  supabase: SupabaseClient,
  tenantId: string,
  entity: "quote_lines" | "shipment_charges",
  created: Array<{ id: string; row: AnyRow }>,
) {
  const rows = created.flatMap(({ id, row }): Array<Record<string, unknown>> => {
    if (entity === "quote_lines") {
      const cost = (row as QuoteLineRow).cost;
      return cost ? [{ tenant_id: tenantId, quote_line_id: id, cost: cost.amount, currency: cost.currency, notes: "Importado de Linbis" }] : [];
    }
    const cost = (row as ShipmentChargeRow).cost;
    return cost ? [{ tenant_id: tenantId, shipment_charge_id: id, unit_cost: cost.unitCost, currency: cost.currency }] : [];
  });
  const table = entity === "quote_lines" ? "quote_line_costs" : "shipment_charge_costs";
  for (let i = 0; i < rows.length; i += CHUNK) {
    const { error } = await supabase.from(table).insert(rows.slice(i, i + CHUNK));
    if (error) throw error;
  }
}

/** Actualiza import_rows en paralelo acotado. */
async function markRows(
  supabase: SupabaseClient,
  updates: Array<{ id: string; status: "ok" | "skipped" | "error"; message?: string | null; created_record_id?: string }>,
) {
  for (let i = 0; i < updates.length; i += 20) {
    await Promise.all(updates.slice(i, i + 20).map(({ id, ...u }) =>
      supabase.from("import_rows").update(u).eq("id", id)));
  }
}

export async function confirmLinbisImport(formData: FormData) {
  const root = `${await tenantBase()}/ajustes/importar`;
  const supabase = await createClient();
  const tenant = await tenantFromHost();
  const user = await requireOwnerOrAdmin(supabase, tenant.id);
  if (!user) redirect(errUrl(root, "import_sin_permiso"));

  const groupParsed = GroupIdSchema.safeParse(formData.get("groupId"));
  if (!groupParsed.success) redirect(errUrl(root, "import_lote_no_encontrado"));
  const groupId = groupParsed.data;
  const base = `${root}/linbis/${groupId}`;

  const { data: batches } = await supabase
    .from("import_batches")
    .select("id, entity, status, error_count")
    .eq("tenant_id", tenant.id)
    .eq("group_id", groupId);
  if (!batches || batches.length === 0) redirect(errUrl(root, "import_lote_no_encontrado"));

  const ids: IdMaps = {
    accounts: new Map<string, string>(),
    masters: new Map<string, string>(),
    quotes: new Map<string, string>(),
    shipments: new Map<string, string>(),
  };

  try {
    for (const entity of ORDER) {
      const batch = batches.find((b) => b.entity === entity);
      if (!batch || batch.status !== "previewed") continue;

      const { data: pending } = await supabase
        .from("import_rows")
        .select("id, external_id, raw_data")
        .eq("batch_id", batch.id)
        .eq("status", "pending")
        .order("row_number");
      const rows = (pending ?? []) as Array<{ id: string; external_id: string; raw_data: AnyRow }>;

      let created = 0, skipped = 0, errors = batch.error_count ?? 0;
      const updates: Parameters<typeof markRows>[1] = [];
      const toInsert: Array<{ rowId: string; externalId: string; row: AnyRow; record: Record<string, unknown> }> = [];

      // Duplicados: los padres por external_id; las líneas, si su padre ya tiene líneas
      let skipRow: (r: (typeof rows)[number]) => string | null = () => null;
      if (PARENT_ENTITIES.has(entity)) {
        const already = await existingIds(supabase, tenant.id, entity, rows.map((r) => r.external_id));
        for (const [k, v] of already) ids[entity as keyof IdMaps].set(k, v);
        skipRow = (r) => (already.has(r.external_id) ? "Ya existía (importado antes)" : null);
      } else {
        const isQuote = entity === "quote_lines";
        const parentMap = isQuote ? ids.quotes : ids.shipments;
        const parentOf = (r: AnyRow) => parentMap.get(isQuote ? (r as QuoteLineRow).quoteRef : (r as ShipmentChargeRow).shipmentRef);
        const withLines = await parentsWithLines(
          supabase,
          isQuote ? "quote_lines" : "shipment_charges",
          [...new Set(rows.map((r) => parentOf(r.raw_data)).filter((x): x is string => !!x))],
        );
        skipRow = (r) => {
          const p = parentOf(r.raw_data);
          return p && withLines.has(p) ? (isQuote ? "La cotización ya tenía líneas" : "El embarque ya tenía cargos") : null;
        };
      }

      for (const r of rows) {
        const why = skipRow(r);
        if (why) {
          skipped++;
          updates.push({ id: r.id, status: "skipped", message: why });
          continue;
        }
        const built = buildRecord(entity, r.raw_data, ids);
        if ("error" in built) {
          errors++;
          updates.push({ id: r.id, status: "error", message: built.error });
          continue;
        }
        const extra = PARENT_ENTITIES.has(entity)
          ? { external_source: LINBIS_SOURCE, external_id: r.external_id }
          : {};
        toInsert.push({
          rowId: r.id,
          externalId: r.external_id,
          row: r.raw_data,
          record: { ...built.record, ...extra, tenant_id: tenant.id, ...(entity === "quote_lines" ? {} : { created_by: user.id }) },
        });
      }

      const newlyCreated: Array<{ id: string; row: AnyRow }> = [];
      const onCreated = (item: (typeof toInsert)[number], id: string) => {
        created++;
        if (PARENT_ENTITIES.has(entity)) ids[entity as keyof IdMaps].set(item.externalId, id);
        newlyCreated.push({ id, row: item.row });
        updates.push({ id: item.rowId, status: "ok", created_record_id: id });
      };

      // En bloques (RETURNING conserva el orden del INSERT); si un bloque falla, fila por fila
      for (let i = 0; i < toInsert.length; i += CHUNK) {
        const chunk = toInsert.slice(i, i + CHUNK);
        const { data, error } = await supabase.from(TABLE[entity]).insert(chunk.map((c) => c.record)).select("id");
        if (!error && data && data.length === chunk.length) {
          chunk.forEach((item, k) => onCreated(item, (data[k] as { id: string }).id));
          continue;
        }
        for (const item of chunk) {
          const one = await supabase.from(TABLE[entity]).insert(item.record).select("id").single();
          if (one.error || !one.data) {
            errors++;
            updates.push({ id: item.rowId, status: "error", message: (one.error?.message ?? "Error al insertar").slice(0, 300) });
          } else {
            onCreated(item, one.data.id as string);
          }
        }
      }

      if (entity === "quote_lines" || entity === "shipment_charges") {
        await insertCosts(supabase, tenant.id, entity, newlyCreated);
      }

      await markRows(supabase, updates);

      await supabase
        .from("import_batches")
        .update({ status: "imported", created_count: created, skipped_count: skipped, error_count: errors })
        .eq("id", batch.id);

      await supabase.rpc("log_import_event", {
        _batch_id: batch.id,
        _event: "import_run",
        _meta: { entity, created, skipped, errors, source: "linbis_json" },
      });
    }
  } catch (err) {
    handleActionError(err, { tenant: tenant.id, action: "confirmLinbisImport" });
    redirect(errUrl(base, "import_error_generico"));
  }

  revalidatePath(base);
  redirect(okUrl(base, "import_json_importado"));
}

// ── 3. Deshacer todo el respaldo ────────────────────────────────────────────────

export async function revertLinbisImport(formData: FormData) {
  const root = `${await tenantBase()}/ajustes/importar`;
  const supabase = await createClient();
  const tenant = await tenantFromHost();
  const user = await requireOwnerOrAdmin(supabase, tenant.id);
  if (!user) redirect(errUrl(root, "import_sin_permiso"));

  const groupParsed = GroupIdSchema.safeParse(formData.get("groupId"));
  if (!groupParsed.success) redirect(errUrl(root, "import_lote_no_encontrado"));
  const base = `${root}/linbis/${groupParsed.data}`;

  const { error } = await supabase.rpc("revert_import_group", { _group_id: groupParsed.data });
  if (error) {
    handleActionError(error, { tenant: tenant.id, action: "revertLinbisImport" });
    redirect(errUrl(base, error.message?.includes("foreign key") ? "import_json_no_revertible" : "import_error_generico"));
  }

  revalidatePath(base);
  redirect(okUrl(base, "import_json_revertido"));
}
