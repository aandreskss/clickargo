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
  type QuoteRow,
  type ShipmentRow,
} from "@/lib/import/linbis-json";

// Debe coincidir con experimental.serverActions.bodySizeLimit en next.config.ts
const MAX_FILE_BYTES = 4 * 1024 * 1024;
const ORDER: EntityKey[] = ["accounts", "masters", "quotes", "shipments"];
const CHUNK = 100;

type SupabaseClient = Awaited<ReturnType<typeof createClient>>;
type AnyRow = AccountRow | MasterRow | QuoteRow | ShipmentRow;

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
      .from(entity)
      .select("id, external_id")
      .eq("tenant_id", tenantId)
      .eq("external_source", LINBIS_SOURCE)
      .in("external_id", ids.slice(i, i + 200));
    for (const r of (data ?? []) as Array<{ id: string; external_id: string }>) map.set(r.external_id, r.id);
  }
  return map;
}

function buildRecord(
  entity: EntityKey,
  row: AnyRow,
  ids: Record<"accounts" | "masters" | "quotes", Map<string, string>>,
): { record: Record<string, unknown> } | { error: string } {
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

  const ids = {
    accounts: new Map<string, string>(),
    masters: new Map<string, string>(),
    quotes: new Map<string, string>(),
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

      // Ya importados en una corrida anterior → se saltan pero alimentan las referencias
      const already = await existingIds(supabase, tenant.id, entity, rows.map((r) => r.external_id));
      if (entity !== "shipments") for (const [k, v] of already) ids[entity].set(k, v);

      let created = 0, skipped = 0, errors = batch.error_count ?? 0;
      const toInsert: Array<{ rowId: string; externalId: string; record: Record<string, unknown> }> = [];

      for (const r of rows) {
        if (already.has(r.external_id)) {
          skipped++;
          await supabase.from("import_rows")
            .update({ status: "skipped", message: "Ya existía (importado antes)" }).eq("id", r.id);
          continue;
        }
        const built = buildRecord(entity, r.raw_data, ids);
        if ("error" in built) {
          errors++;
          await supabase.from("import_rows").update({ status: "error", message: built.error }).eq("id", r.id);
          continue;
        }
        toInsert.push({
          rowId: r.id,
          externalId: r.external_id,
          record: {
            ...built.record,
            tenant_id: tenant.id,
            external_source: LINBIS_SOURCE,
            external_id: r.external_id,
            created_by: user.id,
          },
        });
      }

      const insertOne = async (item: (typeof toInsert)[number]) => {
        const { data, error } = await supabase.from(entity).insert(item.record).select("id").single();
        if (error || !data) {
          errors++;
          await supabase.from("import_rows")
            .update({ status: "error", message: (error?.message ?? "Error al insertar").slice(0, 300) })
            .eq("id", item.rowId);
          return;
        }
        created++;
        if (entity !== "shipments") ids[entity].set(item.externalId, data.id as string);
        await supabase.from("import_rows")
          .update({ status: "ok", created_record_id: data.id }).eq("id", item.rowId);
      };

      // En bloques; si un bloque falla, fila por fila para identificar el registro culpable
      for (let i = 0; i < toInsert.length; i += CHUNK) {
        const chunk = toInsert.slice(i, i + CHUNK);
        const { data, error } = await supabase
          .from(entity)
          .insert(chunk.map((c) => c.record))
          .select("id, external_id");
        if (error || !data) {
          for (const item of chunk) await insertOne(item);
          continue;
        }
        const byExt = new Map((data as Array<{ id: string; external_id: string }>).map((d) => [d.external_id, d.id]));
        for (const item of chunk) {
          const id = byExt.get(item.externalId);
          if (!id) continue;
          created++;
          if (entity !== "shipments") ids[entity].set(item.externalId, id);
          await supabase.from("import_rows").update({ status: "ok", created_record_id: id }).eq("id", item.rowId);
        }
      }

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
