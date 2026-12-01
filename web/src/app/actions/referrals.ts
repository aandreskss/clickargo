"use server";

import { redirect }       from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient }   from "@/lib/supabase/server";
import { tenantFromHost } from "@/lib/tenant";
import { tenantBase }     from "@/lib/tenant-url";
import { errUrl, okUrl }  from "@/lib/messages";
import {
  ReferralSchema,
  DeactivateReferralSchema,
  ReferralClientLinkSchema,
  RemoveReferralClientLinkSchema,
  ReferralPaymentSchema,
  MarkReferralPaymentPaidSchema,
} from "@/lib/schemas/referral.schema";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const UUID_RE = /^[0-9a-f-]{36}$/i;

// ── Helper: verificar can_see_referrals ──────────────────────────────────────

async function requireReferralAccess(supabase: Awaited<ReturnType<typeof createClient>>, tenantId: string) {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const { data: m } = await supabase
    .from("memberships").select("can_see_referrals, role")
    .eq("tenant_id", tenantId).eq("user_id", user.id).maybeSingle();
  if (!m?.can_see_referrals) return null;
  return m;
}

// ── Crear / actualizar referido ──────────────────────────────────────────────

export async function saveReferral(formData: FormData) {
  const base = await tenantBase();
  const back = `${base}/ajustes/comercial`;

  const tenant  = await tenantFromHost();
  if (!tenant) redirect("/");
  const supabase = await createClient();

  const m = await requireReferralAccess(supabase, tenant.id);
  if (!m) redirect(errUrl(back, "sin_permiso_ver_costos"));
  if (!["owner","admin","manager"].includes(m.role)) redirect(errUrl(back, "sin_permiso_ajustes"));

  const rawId = str(formData, "id");
  const result = ReferralSchema.safeParse({
    id:            rawId || undefined,
    name:          str(formData, "name"),
    contact_name:  str(formData, "contact_name") || null,
    contact_email: str(formData, "contact_email") || null,
    contact_phone: str(formData, "contact_phone") || null,
    payment_type:  str(formData, "payment_type"),
    rate:          str(formData, "rate") || null,
    fixed_amount:  str(formData, "fixed_amount") || null,
    currency:      str(formData, "currency") || null,
    notes:         str(formData, "notes") || null,
  });

  if (!result.success) redirect(errUrl(back, "error_generico"));
  const d = result.data;

  if (d.id && UUID_RE.test(d.id)) {
    const { error } = await supabase
      .from("referrals")
      .update({
        name:          d.name,
        contact_name:  d.contact_name ?? null,
        contact_email: d.contact_email || null,
        contact_phone: d.contact_phone ?? null,
        payment_type:  d.payment_type,
        rate:          d.rate ?? null,
        fixed_amount:  d.fixed_amount ?? null,
        currency:      d.currency ?? null,
        notes:         d.notes ?? null,
      })
      .eq("id", d.id)
      .eq("tenant_id", tenant.id);
    if (error) redirect(errUrl(back, "error_generico"));
  } else {
    const { error } = await supabase
      .from("referrals")
      .insert({
        tenant_id:     tenant.id,
        name:          d.name,
        contact_name:  d.contact_name ?? null,
        contact_email: d.contact_email || null,
        contact_phone: d.contact_phone ?? null,
        payment_type:  d.payment_type,
        rate:          d.rate ?? null,
        fixed_amount:  d.fixed_amount ?? null,
        currency:      d.currency ?? null,
        notes:         d.notes ?? null,
      });
    if (error) redirect(errUrl(back, "error_generico"));
  }

  revalidatePath(back);
  redirect(okUrl(back, "referido_guardado"));
}

// ── Desactivar referido ──────────────────────────────────────────────────────

export async function deactivateReferral(formData: FormData) {
  const base = await tenantBase();
  const back = `${base}/ajustes/comercial`;

  const result = DeactivateReferralSchema.safeParse({ id: str(formData, "id") });
  if (!result.success) redirect(errUrl(back, "id_invalido"));

  const tenant  = await tenantFromHost();
  if (!tenant) redirect("/");
  const supabase = await createClient();

  const m = await requireReferralAccess(supabase, tenant.id);
  if (!m) redirect(errUrl(back, "sin_permiso_ver_costos"));
  if (!["owner","admin"].includes(m.role)) redirect(errUrl(back, "sin_permiso_ajustes"));

  // Verificar que no tiene pagos pendientes
  const { count } = await supabase
    .from("referral_payments")
    .select("id", { count: "exact", head: true })
    .eq("referral_id", result.data.id)
    .eq("tenant_id", tenant.id);

  if ((count ?? 0) > 0) redirect(errUrl(back, "referido_tiene_pagos"));

  const { error } = await supabase
    .from("referrals")
    .update({ active: false })
    .eq("id", result.data.id)
    .eq("tenant_id", tenant.id);

  if (error) redirect(errUrl(back, "error_generico"));
  revalidatePath(back);
  redirect(okUrl(back, "referido_desactivado"));
}

// ── Vincular cliente a referido ──────────────────────────────────────────────

export async function saveReferralClientLink(formData: FormData) {
  const base = await tenantBase();
  const back = `${base}/ajustes/comercial`;

  const result = ReferralClientLinkSchema.safeParse({
    referral_id: str(formData, "referral_id"),
    account_id:  str(formData, "account_id"),
  });
  if (!result.success) redirect(errUrl(back, "id_invalido"));

  const tenant  = await tenantFromHost();
  if (!tenant) redirect("/");
  const supabase = await createClient();

  const m = await requireReferralAccess(supabase, tenant.id);
  if (!m) redirect(errUrl(back, "sin_permiso_ver_costos"));
  if (!["owner","admin","manager"].includes(m.role)) redirect(errUrl(back, "sin_permiso_ajustes"));

  const { error } = await supabase
    .from("referral_client_links")
    .insert({
      tenant_id:   tenant.id,
      referral_id: result.data.referral_id,
      account_id:  result.data.account_id,
    });

  if (error) redirect(errUrl(back, "error_generico"));
  revalidatePath(back);
  redirect(okUrl(back, "referido_cliente_vinculado"));
}

// ── Desvincular cliente de referido ─────────────────────────────────────────

export async function removeReferralClientLink(formData: FormData) {
  const base = await tenantBase();
  const back = `${base}/ajustes/comercial`;

  const result = RemoveReferralClientLinkSchema.safeParse({
    id:          str(formData, "id"),
    referral_id: str(formData, "referral_id"),
  });
  if (!result.success) redirect(errUrl(back, "id_invalido"));

  const tenant  = await tenantFromHost();
  if (!tenant) redirect("/");
  const supabase = await createClient();

  const m = await requireReferralAccess(supabase, tenant.id);
  if (!m) redirect(errUrl(back, "sin_permiso_ver_costos"));
  if (!["owner","admin","manager"].includes(m.role)) redirect(errUrl(back, "sin_permiso_ajustes"));

  const { error } = await supabase
    .from("referral_client_links")
    .delete()
    .eq("id", result.data.id)
    .eq("tenant_id", tenant.id);

  if (error) redirect(errUrl(back, "error_generico"));
  revalidatePath(back);
  redirect(okUrl(back, "referido_cliente_desvinculado"));
}

// ── Registrar pago a referido ────────────────────────────────────────────────

export async function saveReferralPayment(formData: FormData) {
  const base = await tenantBase();
  const back = `${base}/ajustes/comercial`;

  const result = ReferralPaymentSchema.safeParse({
    referral_id:    str(formData, "referral_id"),
    shipment_id:    str(formData, "shipment_id") || null,
    amount:         str(formData, "amount"),
    currency:       str(formData, "currency") || "USD",
    paid_at:        str(formData, "paid_at") || null,
    reference:      str(formData, "reference") || null,
    notes:          str(formData, "notes") || null,
    payment_status: str(formData, "payment_status") || "pending",
  });

  if (!result.success) redirect(errUrl(back, "error_generico"));
  const d = result.data;

  const tenant  = await tenantFromHost();
  if (!tenant) redirect("/");
  const supabase = await createClient();

  const m = await requireReferralAccess(supabase, tenant.id);
  if (!m) redirect(errUrl(back, "sin_permiso_ver_costos"));
  if (!["owner","admin","manager","finance"].includes(m.role)) redirect(errUrl(back, "sin_permiso_ajustes"));

  const shipmentId = d.shipment_id && UUID_RE.test(d.shipment_id) ? d.shipment_id : null;

  const { error } = await supabase
    .from("referral_payments")
    .insert({
      tenant_id:      tenant.id,
      referral_id:    d.referral_id,
      shipment_id:    shipmentId,
      amount:         d.amount,
      currency:       d.currency,
      paid_at:        d.paid_at ?? null,
      reference:      d.reference ?? null,
      notes:          d.notes ?? null,
      payment_status: d.payment_status,
    });

  if (error) redirect(errUrl(back, "error_generico"));
  revalidatePath(back);
  redirect(okUrl(back, "pago_referido_guardado"));
}

// ── Marcar pago como pagado ──────────────────────────────────────────────────

export async function markReferralPaymentPaid(formData: FormData) {
  const base = await tenantBase();
  const back = `${base}/ajustes/comercial`;

  const result = MarkReferralPaymentPaidSchema.safeParse({
    id:        str(formData, "id"),
    paid_at:   str(formData, "paid_at"),
    reference: str(formData, "reference") || null,
  });

  if (!result.success) redirect(errUrl(back, "id_invalido"));

  const tenant  = await tenantFromHost();
  if (!tenant) redirect("/");
  const supabase = await createClient();

  const m = await requireReferralAccess(supabase, tenant.id);
  if (!m) redirect(errUrl(back, "sin_permiso_ver_costos"));
  if (!["owner","admin","finance"].includes(m.role)) redirect(errUrl(back, "sin_permiso_ajustes"));

  const { error } = await supabase
    .from("referral_payments")
    .update({
      payment_status: "paid",
      paid_at:        result.data.paid_at,
      reference:      result.data.reference ?? null,
    })
    .eq("id", result.data.id)
    .eq("tenant_id", tenant.id);

  if (error) redirect(errUrl(back, "error_generico"));
  revalidatePath(back);
  redirect(okUrl(back, "pago_referido_pagado"));
}
