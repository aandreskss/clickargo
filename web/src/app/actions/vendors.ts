"use server";

import { redirect }       from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient }   from "@/lib/supabase/server";
import { tenantFromHost } from "@/lib/tenant";
import { tenantBase }     from "@/lib/tenant-url";
import { errUrl, okUrl }  from "@/lib/messages";
import {
  VendorSchema,
  DeactivateVendorSchema,
} from "@/lib/schemas/vendor.schema";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const UUID_RE = /^[0-9a-f-]{36}$/i;

// ── Helper: verificar rol owner/admin/manager ────────────────────────────────

async function requireVendorAccess(supabase: Awaited<ReturnType<typeof createClient>>, tenantId: string) {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const { data: m } = await supabase
    .from("memberships").select("role")
    .eq("tenant_id", tenantId).eq("user_id", user.id).maybeSingle();
  if (!["owner","admin","manager"].includes(m?.role ?? "")) return null;
  return m;
}

// ── Crear / actualizar vendedor ──────────────────────────────────────────────

export async function saveVendor(formData: FormData) {
  const base = await tenantBase();
  const back = `${base}/ajustes/comercial`;

  const tenant  = await tenantFromHost();
  if (!tenant) redirect("/");
  const supabase = await createClient();

  if (!await requireVendorAccess(supabase, tenant.id))
    redirect(errUrl(back, "sin_permiso_ajustes"));

  const rawId = str(formData, "id");
  const result = VendorSchema.safeParse({
    id:                         rawId || undefined,
    name:                       str(formData, "name"),
    contact_name:               str(formData, "contact_name") || null,
    contact_email:              str(formData, "contact_email") || null,
    contact_phone:              str(formData, "contact_phone") || null,
    vendor_type:                str(formData, "vendor_type") || "external",
    membership_id:              str(formData, "membership_id") || null,
    commission_rate:            str(formData, "commission_rate") || "0",
    admin_charge_rate_override: str(formData, "admin_charge_rate_override") || null,
    notes:                      str(formData, "notes") || null,
  });

  if (!result.success) redirect(errUrl(back, "error_generico"));
  const d = result.data;

  // Validar que membership_id pertenece al mismo tenant
  if (d.membership_id) {
    const { data: mem } = await supabase
      .from("memberships").select("id")
      .eq("id", d.membership_id).eq("tenant_id", tenant.id).maybeSingle();
    if (!mem) redirect(errUrl(back, "id_invalido"));
  }

  if (d.id && UUID_RE.test(d.id)) {
    const { error } = await supabase
      .from("vendors")
      .update({
        name:                       d.name,
        contact_name:               d.contact_name ?? null,
        contact_email:              d.contact_email || null,
        contact_phone:              d.contact_phone ?? null,
        vendor_type:                d.vendor_type,
        membership_id:              d.membership_id ?? null,
        commission_rate:            d.commission_rate,
        admin_charge_rate_override: d.admin_charge_rate_override ?? null,
        notes:                      d.notes ?? null,
      })
      .eq("id", d.id)
      .eq("tenant_id", tenant.id);
    if (error) redirect(errUrl(back, "error_generico"));
  } else {
    const { error } = await supabase
      .from("vendors")
      .insert({
        tenant_id:                  tenant.id,
        name:                       d.name,
        contact_name:               d.contact_name ?? null,
        contact_email:              d.contact_email || null,
        contact_phone:              d.contact_phone ?? null,
        vendor_type:                d.vendor_type,
        membership_id:              d.membership_id ?? null,
        commission_rate:            d.commission_rate,
        admin_charge_rate_override: d.admin_charge_rate_override ?? null,
        notes:                      d.notes ?? null,
      });
    if (error) redirect(errUrl(back, "error_generico"));
  }

  revalidatePath(back);
  redirect(okUrl(back, "vendedor_guardado"));
}

// ── Desactivar vendedor (nunca DELETE si tiene embarques) ────────────────────

export async function deactivateVendor(formData: FormData) {
  const base = await tenantBase();
  const back = `${base}/ajustes/comercial`;

  const result = DeactivateVendorSchema.safeParse({ id: str(formData, "id") });
  if (!result.success) redirect(errUrl(back, "id_invalido"));

  const tenant  = await tenantFromHost();
  if (!tenant) redirect("/");
  const supabase = await createClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect(errUrl(back, "sin_permiso_ajustes"));

  const { data: mem } = await supabase
    .from("memberships").select("role")
    .eq("tenant_id", tenant.id).eq("user_id", user.id).maybeSingle();
  if (!["owner","admin"].includes(mem?.role ?? ""))
    redirect(errUrl(back, "sin_permiso_ajustes"));

  const { error } = await supabase
    .from("vendors")
    .update({ active: false })
    .eq("id", result.data.id)
    .eq("tenant_id", tenant.id);

  if (error) redirect(errUrl(back, "error_generico"));
  revalidatePath(back);
  redirect(okUrl(back, "vendedor_desactivado"));
}
