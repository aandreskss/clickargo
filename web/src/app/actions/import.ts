"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { tenantFromHost } from "@/lib/tenant";
import { errUrl, okUrl, type MsgKey } from "@/lib/messages";
import { parseCsv } from "@/lib/import/csv-parser";
import { applyMapping } from "@/lib/import/field-mapper";
import { validateRows } from "@/lib/import/validator";
import { MappingSchema } from "@/lib/schemas/import.schema";
import type { ImportEntity, MappedRow, ParsedRow } from "@/lib/import/types";
import { handleActionError } from "@/lib/action-error";
import { tenantBase } from "@/lib/tenant-url";

const MAX_FILE_BYTES = 4 * 1024 * 1024; // 4 MB — igual a serverActions.bodySizeLimit

type SupabaseClient = Awaited<ReturnType<typeof createClient>>;

async function requireOwnerOrAdmin(supabase: SupabaseClient, tenantId: string, userId: string) {
  const { data: m } = await supabase
    .from("memberships")
    .select("role")
    .eq("tenant_id", tenantId)
    .eq("user_id", userId)
    .eq("is_active", true)
    .maybeSingle();
  return m && ["owner", "admin"].includes(m.role as string);
}

/** Inserta un registro en la entidad destino y devuelve el id creado (null si duplicado/error). */
async function insertRecord(
  supabase: SupabaseClient,
  entity: ImportEntity,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  record: any,
): Promise<string | null> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data } = await (supabase.from(entity as any) as any)
    .insert(record)
    .select("id")
    .maybeSingle();
  return (data as { id: string } | null)?.id ?? null;
}

// ── uploadCsv ─────────────────────────────────────────────────────────────────

export async function uploadCsv(formData: FormData) {
  const base = await tenantBase();
  const BASE = `${base}/ajustes/importar`;
  const supabase = await createClient();
  const tenant   = await tenantFromHost();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const ok = await requireOwnerOrAdmin(supabase, tenant.id, user.id);
  if (!ok) redirect(errUrl(BASE, "import_sin_permiso"));

  const entity    = formData.get("entity") as ImportEntity | null;
  const file      = formData.get("file") as File | null;
  const dupAction = (formData.get("duplicate_action") as string) || "skip";

  if (!entity || !["accounts", "quotes", "shipments"].includes(entity)) {
    redirect(errUrl(BASE, "import_error_generico"));
  }
  if (!file || file.size === 0) redirect(errUrl(BASE, "import_error_generico"));
  if (file.size > MAX_FILE_BYTES) redirect(errUrl(BASE, "import_archivo_muy_grande"));
  if (!file.name.toLowerCase().endsWith(".csv")) redirect(errUrl(BASE, "import_tipo_invalido"));

  const buffer = await file.arrayBuffer();
  const text   = new TextDecoder("utf-8").decode(buffer);

  let rows: ParsedRow[];
  try {
    rows = parseCsv(text);
  } catch (err) {
    handleActionError(err, { tenant: tenant.id, action: "uploadCsv" });
    redirect(errUrl(BASE, "import_demasiadas_filas"));
  }

  if (rows.length === 0) redirect(errUrl(BASE, "import_sin_datos"));

  const { data: batch, error: batchErr } = await supabase
    .from("import_batches")
    .insert({
      tenant_id:        tenant.id,
      source:           "linbis_csv",
      entity,
      file_name:        file.name,
      status:           "previewed",
      row_count:        rows.length,
      duplicate_action: dupAction === "update" ? "update" : "skip",
      created_by:       user.id,
    })
    .select("id")
    .single();

  if (batchErr || !batch) redirect(errUrl(BASE, "import_error_generico"));

  const CHUNK = 200;
  for (let i = 0; i < rows.length; i += CHUNK) {
    const chunk = rows.slice(i, i + CHUNK).map((r) => ({
      batch_id:   batch.id,
      row_number: r.rowNumber,
      status:     "pending" as const,
      raw_data:   r.raw,
    }));
    await supabase.from("import_rows").insert(chunk);
  }

  await supabase.rpc("log_import_event", {
    _batch_id: batch.id,
    _event:    "csv_uploaded",
    _meta:     { entity, row_count: rows.length, file_name: file.name },
  });

  revalidatePath(BASE);
  redirect(`${BASE}/${batch.id}/mapeo`);
}

// ── saveMapping ───────────────────────────────────────────────────────────────

export async function saveMapping(formData: FormData) {
  const base = await tenantBase();
  const BASE = `${base}/ajustes/importar`;
  const supabase = await createClient();
  const tenant   = await tenantFromHost();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const ok = await requireOwnerOrAdmin(supabase, tenant.id, user.id);
  if (!ok) redirect(errUrl(BASE, "import_sin_permiso"));

  const batchId     = formData.get("batchId") as string;
  const rawMapping: Record<string, string | null> = {};
  for (const [key, value] of formData.entries()) {
    if (key.startsWith("map_")) {
      rawMapping[key.slice(4)] = (value as string) || null;
    }
  }

  const parsed = MappingSchema.safeParse({ batchId, mapping: rawMapping });
  if (!parsed.success) redirect(errUrl(BASE, "import_error_generico"));

  const { data: batch } = await supabase
    .from("import_batches")
    .select("id")
    .eq("id", parsed.data.batchId)
    .eq("tenant_id", tenant.id)
    .maybeSingle();

  if (!batch) redirect(errUrl(BASE, "import_lote_no_encontrado"));

  await supabase
    .from("import_batches")
    .update({ column_mapping: parsed.data.mapping })
    .eq("id", batch.id);

  revalidatePath(`${BASE}/${batch.id}/preview`);
  redirect(`${BASE}/${batch.id}/preview`);
}

// ── previewImport ─────────────────────────────────────────────────────────────
// Función de servidor (no Server Action) para usar desde la página de preview.

export interface ImportStats {
  created:   number;
  skipped:   number;
  errors:    number;
  total:     number;
  errorRows: Array<{ rowNumber: number; message: string }>;
}

export async function previewImport(batchId: string, tenantId: string): Promise<ImportStats> {
  const supabase = await createClient();

  const { data: batch } = await supabase
    .from("import_batches")
    .select("*")
    .eq("id", batchId)
    .eq("tenant_id", tenantId)
    .maybeSingle();

  if (!batch) throw new Error("batch not found");

  const mapping = (batch.column_mapping ?? {}) as Record<string, string | null>;
  const entity  = batch.entity as ImportEntity;

  const { data: importRows } = await supabase
    .from("import_rows")
    .select("row_number, raw_data")
    .eq("batch_id", batchId)
    .order("row_number");

  const rawRows = (importRows ?? []).map((r) => ({
    rowNumber: r.row_number as number,
    raw:       (r.raw_data ?? {}) as Record<string, string>,
  }));

  const mappedRows: MappedRow[] = applyMapping(rawRows, mapping);
  const validated               = validateRows(entity, mappedRows);

  const validRows   = validated.filter((v) => v.status === "ok");
  const externalIds = validRows.map((v) => v.externalId).filter((id): id is string => !!id);

  let existingIds = new Set<string>();
  if (externalIds.length > 0) {
    const { data: existing } = await supabase
      .from(entity)
      .select("external_id")
      .eq("tenant_id", tenantId)
      .eq("external_source", "linbis_csv")
      .in("external_id", externalIds);
    existingIds = new Set(
      (existing ?? []).map((e) => (e as Record<string, string>).external_id)
    );
  }

  const stats: ImportStats = { created: 0, skipped: 0, errors: 0, total: rawRows.length, errorRows: [] };
  for (const v of validated) {
    if (v.status === "error") {
      stats.errors++;
      stats.errorRows.push({ rowNumber: v.rowNumber, message: v.message ?? "Error desconocido" });
    } else if (v.externalId && existingIds.has(v.externalId)) {
      stats.skipped++;
    } else {
      stats.created++;
    }
  }
  return stats;
}

// ── confirmImport ─────────────────────────────────────────────────────────────

export async function confirmImport(formData: FormData) {
  const base = await tenantBase();
  const BASE = `${base}/ajustes/importar`;
  const supabase = await createClient();
  const tenant   = await tenantFromHost();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const batchId = formData.get("batchId") as string;

  const ok = await requireOwnerOrAdmin(supabase, tenant.id, user.id);
  if (!ok) redirect(errUrl(BASE, "import_sin_permiso"));

  const { data: batch } = await supabase
    .from("import_batches")
    .select("*")
    .eq("id", batchId)
    .eq("tenant_id", tenant.id)
    .maybeSingle();

  if (!batch) redirect(errUrl(BASE, "import_lote_no_encontrado"));

  const mapping = (batch.column_mapping ?? {}) as Record<string, string | null>;
  const entity  = batch.entity as ImportEntity;

  const { data: importRows } = await supabase
    .from("import_rows")
    .select("id, row_number, raw_data")
    .eq("batch_id", batchId)
    .order("row_number");

  const rawRows = (importRows ?? []).map((r) => ({
    rowNumber: r.row_number as number,
    raw:       (r.raw_data ?? {}) as Record<string, string>,
  }));

  const mappedRows: MappedRow[] = applyMapping(rawRows, mapping);
  const validated               = validateRows(entity, mappedRows);

  const rowIdMap = new Map<number, string>(
    (importRows ?? []).map((r) => [r.row_number as number, r.id as string])
  );

  let created = 0, skipped = 0, errors = 0;

  for (const v of validated) {
    const dbRowId = rowIdMap.get(v.rowNumber);

    if (v.status === "error") {
      errors++;
      if (dbRowId) {
        await supabase
          .from("import_rows")
          .update({ status: "error", message: v.message })
          .eq("id", dbRowId);
      }
      continue;
    }

    const record: Record<string, unknown> = {
      ...v.data,
      tenant_id:       tenant.id,
      external_source: "linbis_csv",
      external_id:     v.externalId ?? null,
    };

    const createdId = await insertRecord(supabase, entity, record);

    if (!createdId) {
      skipped++;
      if (dbRowId) {
        await supabase
          .from("import_rows")
          .update({ status: "skipped", message: "Duplicado — ya existe" })
          .eq("id", dbRowId);
      }
    } else {
      created++;
      if (dbRowId) {
        await supabase
          .from("import_rows")
          .update({ status: "ok", created_record_id: createdId })
          .eq("id", dbRowId);
      }
    }
  }

  await supabase
    .from("import_batches")
    .update({ status: "imported", created_count: created, skipped_count: skipped, error_count: errors })
    .eq("id", batchId);

  await supabase.rpc("log_import_event", {
    _batch_id: batchId,
    _event:    "import_run",
    _meta:     { entity, created, skipped, errors },
  });

  revalidatePath(`${BASE}/${batchId}/resultado`);
  redirect(`${BASE}/${batchId}/resultado`);
}

// ── revertImport ──────────────────────────────────────────────────────────────

export async function revertImport(formData: FormData) {
  const tenantBasePrefix = await tenantBase();
  const BASE = `${tenantBasePrefix}/ajustes/importar`;
  const supabase = await createClient();
  const tenant   = await tenantFromHost();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  void tenant; // tenantFromHost es necesario para el contexto de subdomain

  const batchId = formData.get("batchId") as string;
  const base    = `${BASE}/${batchId}/resultado`;

  const { error } = await supabase.rpc("revert_import_batch", { _batch_id: batchId });

  if (error) {
    const msgKey: MsgKey =
      error.message?.includes("not in imported") ? "import_lote_no_importado" :
      error.message?.includes("unauthorized")    ? "import_sin_permiso" :
      "import_error_generico";
    redirect(errUrl(base, msgKey));
  }

  revalidatePath(base);
  redirect(okUrl(base, "import_lote_revertido"));
}
