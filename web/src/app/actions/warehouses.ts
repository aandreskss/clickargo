"use server";

import { revalidatePath }  from "next/cache";
import { redirect }        from "next/navigation";
import { createClient }    from "@/lib/supabase/server";
import { tenantFromHost }  from "@/lib/tenant";
import { tenantBase }      from "@/lib/tenant-url";
import { errUrl, okUrl }   from "@/lib/messages";

const str     = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const numOrNull = (f: FormData, k: string): number | null => {
  const v = str(f, k);
  if (v === "") return null;
  const n = Number(v);
  return isNaN(n) ? null : n;
};
const int     = (f: FormData, k: string, def = 0) => Math.floor(numOrNull(f, k) ?? def);
const bool    = (f: FormData, k: string) => str(f, k) === "1";
const UUID_RE = /^[0-9a-f-]{36}$/i;

function wBase(base: string) {
  return `${base}/ajustes/almacenes`;
}

// ── Guardar almacén (V2) ─────────────────────────────────────────────────────

export async function saveWarehouseV2(formData: FormData) {
  const base   = await tenantBase();
  const back   = wBase(base);
  const tenant = await tenantFromHost();
  if (!tenant) redirect("/");

  const id          = str(formData, "id");
  const name        = str(formData, "name");
  const billingUnit = str(formData, "billing_unit");
  const freeDays    = int(formData, "default_free_days", 0);
  const rate        = numOrNull(formData, "default_rate") ?? 0;
  const currency    = str(formData, "currency") || "USD";
  const notes       = str(formData, "notes") || null;

  const minDays           = int(formData, "min_days", 0);
  const advanceMonths     = int(formData, "advance_months", 0);
  const maxWeightTon      = numOrNull(formData, "max_weight_ton");
  const noticeHours       = int(formData, "notice_hours", 0);
  const surchargePct      = numOrNull(formData, "surcharge_pct") ?? 0;
  const surchargeRequiresAuth = bool(formData, "surcharge_requires_auth");
  const blockOnPendingInvoice = bool(formData, "block_on_pending_invoice");

  const VALID_UNITS = ["day", "month", "pallet", "m2", "ft3"] as const;
  if (!name) redirect(errUrl(back, "nombre_obligatorio"));
  if (!VALID_UNITS.includes(billingUnit as typeof VALID_UNITS[number]))
    redirect(errUrl(back, "tipo_invalido"));
  if (!["USD", "DOP"].includes(currency))
    redirect(errUrl(back, "tipo_invalido"));

  const payload = {
    name,
    billing_unit:              billingUnit,
    default_free_days:         freeDays,
    default_rate:              rate,
    currency,
    notes,
    min_days:                  minDays,
    advance_months:            advanceMonths,
    max_weight_ton:            maxWeightTon,
    notice_hours:              noticeHours,
    surcharge_pct:             surchargePct,
    surcharge_requires_auth:   surchargeRequiresAuth,
    block_on_pending_invoice:  blockOnPendingInvoice,
  };

  const supabase = await createClient();

  if (id && UUID_RE.test(id)) {
    const { error } = await supabase
      .from("warehouses")
      .update(payload)
      .eq("id", id)
      .eq("tenant_id", tenant.id);

    if (error) redirect(errUrl(back, "error_generico"));
    revalidatePath(back);
    redirect(okUrl(back, "almacen_guardado"));
  }

  const { error } = await supabase
    .from("warehouses")
    .insert({ tenant_id: tenant.id, ...payload });

  if (error) redirect(errUrl(back, "error_generico"));
  revalidatePath(back);
  redirect(okUrl(back, "almacen_guardado"));
}

// ── Requisito documental ─────────────────────────────────────────────────────

export async function saveWarehouseDocumentRequirement(formData: FormData) {
  const base   = await tenantBase();
  const back   = wBase(base);
  const tenant = await tenantFromHost();
  if (!tenant) redirect("/");

  const warehouseId   = str(formData, "warehouse_id");
  const documentKind  = str(formData, "document_kind");
  const required      = bool(formData, "required");
  const notes         = str(formData, "notes") || null;

  if (!UUID_RE.test(warehouseId)) redirect(errUrl(back, "id_invalido"));
  if (!documentKind)              redirect(errUrl(back, "nombre_obligatorio"));

  const supabase = await createClient();
  const { error } = await supabase
    .from("warehouse_document_requirements")
    .insert({
      tenant_id:     tenant.id,
      warehouse_id:  warehouseId,
      document_kind: documentKind,
      required,
      notes,
    });

  if (error) redirect(errUrl(back, "error_generico"));
  revalidatePath(back);
  redirect(okUrl(back, "req_doc_guardado"));
}

export async function deleteWarehouseDocumentRequirement(formData: FormData) {
  const base   = await tenantBase();
  const back   = wBase(base);
  const tenant = await tenantFromHost();
  if (!tenant) redirect("/");

  const id = str(formData, "id");
  if (!id || !UUID_RE.test(id)) redirect(errUrl(back, "id_invalido"));

  const supabase = await createClient();
  const { error } = await supabase
    .from("warehouse_document_requirements")
    .delete()
    .eq("id", id)
    .eq("tenant_id", tenant.id);

  if (error) redirect(errUrl(back, "error_generico"));
  revalidatePath(back);
  redirect(okUrl(back, "req_doc_eliminado"));
}

// ── Autorizaciones de cliente para sobrecargo ────────────────────────────────

export async function saveWarehouseClientAuth(formData: FormData) {
  const base   = await tenantBase();
  const back   = wBase(base);
  const tenant = await tenantFromHost();
  if (!tenant) redirect("/");

  const warehouseId = str(formData, "warehouse_id");
  const accountId   = str(formData, "account_id");
  const validUntil  = str(formData, "valid_until") || null;
  const notes       = str(formData, "notes") || null;

  if (!UUID_RE.test(warehouseId) || !UUID_RE.test(accountId))
    redirect(errUrl(back, "id_invalido"));

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect(errUrl(back, "sin_permiso_ajustes"));

  const { data: mem } = await supabase
    .from("memberships")
    .select("id")
    .eq("tenant_id", tenant.id)
    .eq("user_id", user.id)
    .maybeSingle();

  const { error } = await supabase
    .from("warehouse_client_authorizations")
    .upsert(
      {
        tenant_id:                  tenant.id,
        warehouse_id:               warehouseId,
        account_id:                 accountId,
        authorized_by_membership_id: mem?.id ?? null,
        valid_until:                validUntil,
        notes,
      },
      { onConflict: "warehouse_id,account_id" },
    );

  if (error) redirect(errUrl(back, "error_generico"));
  revalidatePath(back);
  redirect(okUrl(back, "autorizacion_guardada"));
}

export async function revokeWarehouseClientAuth(formData: FormData) {
  const base   = await tenantBase();
  const back   = wBase(base);
  const tenant = await tenantFromHost();
  if (!tenant) redirect("/");

  const id = str(formData, "id");
  if (!id || !UUID_RE.test(id)) redirect(errUrl(back, "id_invalido"));

  const supabase = await createClient();
  const { error } = await supabase
    .from("warehouse_client_authorizations")
    .delete()
    .eq("id", id)
    .eq("tenant_id", tenant.id);

  if (error) redirect(errUrl(back, "error_generico"));
  revalidatePath(back);
  redirect(okUrl(back, "autorizacion_revocada"));
}
