"use server";

import { redirect }       from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient }   from "@/lib/supabase/server";
import { tenantFromHost } from "@/lib/tenant";
import { tenantBase }     from "@/lib/tenant-url";
import { errUrl, okUrl }  from "@/lib/messages";
import {
  CostSheetLineSchema,
  DeleteCostSheetLineSchema,
  CloseCostSheetSchema,
  ReopenCostSheetSchema,
  ReimbursableSchema,
  DeleteReimbursableSchema,
  TenantFinancialConfigSchema,
  VendorCommissionConfigSchema,
  SubmitForApprovalSchema,
  ApproveCostSheetSchema,
  ReturnCostSheetSchema,
  RemoveAdminChargeSchema,
  CreateQuoteCostSheetSchema,
  DeleteQuoteCostSheetLineSchema,
} from "@/lib/schemas/cost-sheet.schema";
import { calcFinancialCosts } from "@/lib/cost-sheet-math";

const str  = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const num  = (f: FormData, k: string) => Number(str(f, k)) || 0;
const UUID_RE = /^[0-9a-f-]{36}$/i;

// ── Helper: verificar can_see_costs ──────────────────────────────────────────

async function requireCostAccess(supabase: Awaited<ReturnType<typeof createClient>>, tenantId: string) {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;

  const { data: m } = await supabase
    .from("memberships")
    .select("can_see_costs, role")
    .eq("tenant_id", tenantId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (!m?.can_see_costs) return null;
  return m;
}

// ── Crear o abrir hoja de costos ─────────────────────────────────────────────

export async function createOrGetCostSheet(formData: FormData) {
  const base       = await tenantBase();
  const shipmentId = str(formData, "shipment_id");
  if (!UUID_RE.test(shipmentId)) redirect(errUrl(`${base}/embarques`, "id_invalido"));

  const back = `${base}/embarques/${shipmentId}?tab=cargos`;

  const tenant  = await tenantFromHost();
  if (!tenant) redirect("/");
  const supabase = await createClient();

  const m = await requireCostAccess(supabase, tenant.id);
  if (!m) redirect(errUrl(back, "sin_permiso_ver_costos"));

  // Upsert: ON CONFLICT (tenant_id, shipment_id) no hace nada
  const { error } = await supabase.from("cost_sheets").upsert(
    {
      tenant_id:   tenant.id,
      shipment_id: shipmentId,
    },
    { onConflict: "tenant_id,shipment_id", ignoreDuplicates: true },
  );

  if (error) redirect(errUrl(back, "error_generico"));
  revalidatePath(back);
  redirect(okUrl(back, "hoja_creada"));
}

// ── Agregar / actualizar línea de gasto ─────────────────────────────────────

export async function upsertCostSheetLine(formData: FormData) {
  const base       = await tenantBase();
  const shipmentId = str(formData, "shipment_id");
  const lineId     = str(formData, "id") || undefined;
  if (!UUID_RE.test(shipmentId)) redirect(errUrl(`${base}/embarques`, "id_invalido"));

  const back = `${base}/embarques/${shipmentId}?tab=cargos`;

  const tenant  = await tenantFromHost();
  if (!tenant) redirect("/");
  const supabase = await createClient();

  const m = await requireCostAccess(supabase, tenant.id);
  if (!m) redirect(errUrl(back, "sin_permiso_ver_costos"));
  if (!["owner","admin","manager","finance"].includes(m.role)) redirect(errUrl(back, "sin_permiso_hoja"));

  const result = CostSheetLineSchema.safeParse({
    cost_sheet_id:    str(formData, "cost_sheet_id"),
    line_type:        str(formData, "line_type") || "expense",
    cost_type:        str(formData, "cost_type") || "real",
    charge_type_code: str(formData, "charge_type_code") || null,
    description:      str(formData, "description"),
    vendor_account_id: str(formData, "vendor_account_id") || null,
    vendor_invoice_ref: str(formData, "vendor_invoice_ref") || null,
    qty:              str(formData, "qty") || "1",
    unit_cost:        str(formData, "unit_cost"),
    currency:         str(formData, "currency") || "USD",
    expense_date:     str(formData, "expense_date") || null,
    payment_status:   str(formData, "payment_status") || "pending",
    paid_at:          str(formData, "paid_at") || null,
    paid_ref:         str(formData, "paid_ref") || null,
    rule_ref:         str(formData, "rule_ref") || null,
    notes:            str(formData, "notes") || null,
    sort_order:       str(formData, "sort_order") || "0",
  });

  if (!result.success) redirect(errUrl(back, "error_generico"));
  const d = result.data;

  if (lineId && UUID_RE.test(lineId)) {
    const { error } = await supabase
      .from("cost_sheet_lines")
      .update({
        line_type:          d.line_type,
        cost_type:          d.cost_type,
        charge_type_code:   d.charge_type_code ?? null,
        description:        d.description,
        vendor_account_id:  d.vendor_account_id ?? null,
        vendor_invoice_ref: d.vendor_invoice_ref ?? null,
        qty:                d.qty,
        unit_cost:          d.unit_cost,
        currency:           d.currency,
        expense_date:       d.expense_date ?? null,
        payment_status:     d.payment_status,
        paid_at:            d.paid_at ?? null,
        paid_ref:           d.paid_ref ?? null,
        rule_ref:           d.rule_ref ?? null,
        notes:              d.notes ?? null,
        sort_order:         d.sort_order,
      })
      .eq("id", lineId)
      .eq("tenant_id", tenant.id);
    if (error) redirect(errUrl(back, error.message === "La hoja de costos está cerrada. Reábrela para editar sus líneas." ? "hoja_cerrada_bloqueada" : "error_generico"));
    revalidatePath(back);
    redirect(okUrl(back, "hoja_linea_actualizada"));
  } else {
    const { error } = await supabase.from("cost_sheet_lines").insert({
      tenant_id:          tenant.id,
      cost_sheet_id:      d.cost_sheet_id,
      line_type:          d.line_type,
      cost_type:          d.cost_type,
      charge_type_code:   d.charge_type_code ?? null,
      description:        d.description,
      vendor_account_id:  d.vendor_account_id ?? null,
      vendor_invoice_ref: d.vendor_invoice_ref ?? null,
      qty:                d.qty,
      unit_cost:          d.unit_cost,
      currency:           d.currency,
      expense_date:       d.expense_date ?? null,
      payment_status:     d.payment_status,
      paid_at:            d.paid_at ?? null,
      paid_ref:           d.paid_ref ?? null,
      rule_ref:           d.rule_ref ?? null,
      notes:              d.notes ?? null,
      sort_order:         d.sort_order,
    });
    if (error) redirect(errUrl(back, error.message?.includes("cerrada") ? "hoja_cerrada_bloqueada" : "error_generico"));
    revalidatePath(back);
    redirect(okUrl(back, "hoja_linea_guardada"));
  }
}

// ── Eliminar línea de gasto ──────────────────────────────────────────────────

export async function deleteCostSheetLine(formData: FormData) {
  const base = await tenantBase();
  const result = DeleteCostSheetLineSchema.safeParse({
    id:          str(formData, "id"),
    shipment_id: str(formData, "shipment_id"),
  });
  if (!result.success) redirect(errUrl(`${base}/embarques`, "id_invalido"));

  const { id, shipment_id } = result.data;
  const back = `${base}/embarques/${shipment_id}?tab=cargos`;

  const tenant  = await tenantFromHost();
  if (!tenant) redirect("/");
  const supabase = await createClient();

  const m = await requireCostAccess(supabase, tenant.id);
  if (!m) redirect(errUrl(back, "sin_permiso_ver_costos"));
  if (!["owner","admin","manager","finance"].includes(m.role)) redirect(errUrl(back, "sin_permiso_hoja"));

  const { error } = await supabase
    .from("cost_sheet_lines")
    .delete()
    .eq("id", id)
    .eq("tenant_id", tenant.id);

  if (error) redirect(errUrl(back, error.message?.includes("cerrada") ? "hoja_cerrada_bloqueada" : "error_generico"));
  revalidatePath(back);
  redirect(okUrl(back, "hoja_linea_eliminada"));
}

// ── Aplicar costos financieros automáticos ───────────────────────────────────

export async function applyFinancialCosts(formData: FormData) {
  const base       = await tenantBase();
  const shipmentId = str(formData, "shipment_id");
  const costSheetId = str(formData, "cost_sheet_id");
  const mainVendorPaymentUsd = num(formData, "main_vendor_payment_usd");
  const saleTotalUsd = num(formData, "sale_total_usd");

  if (!UUID_RE.test(shipmentId)) redirect(errUrl(`${base}/embarques`, "id_invalido"));
  const back = `${base}/embarques/${shipmentId}?tab=cargos`;

  const tenant  = await tenantFromHost();
  if (!tenant) redirect("/");
  const supabase = await createClient();

  const m = await requireCostAccess(supabase, tenant.id);
  if (!m) redirect(errUrl(back, "sin_permiso_ver_costos"));
  if (!["owner","admin","manager","finance"].includes(m.role)) redirect(errUrl(back, "sin_permiso_hoja"));

  // Verificar tipo de vendedor del embarque (pct_facturacion solo para externos)
  const { data: shipmentData } = await supabase
    .from("shipments")
    .select("vendor_id")
    .eq("id", shipmentId)
    .maybeSingle();

  let isExternalVendor = false;
  if (shipmentData?.vendor_id) {
    const { data: vendorData } = await supabase
      .from("vendors")
      .select("vendor_type")
      .eq("id", shipmentData.vendor_id)
      .maybeSingle();
    isExternalVendor = vendorData?.vendor_type === "external";
  }

  // Cargar reglas financieras del tenant
  const { data: rules } = await supabase
    .from("tenant_financial_config")
    .select("rule_key, enabled, rate, fixed_amount, currency")
    .eq("tenant_id", tenant.id)
    .eq("enabled", true);

  if (!rules || rules.length === 0) {
    redirect(errUrl(back, "config_financiera_guardada"));
  }

  // Excluir pct_facturacion si el vendedor no es externo
  const applicableRules = rules.filter(
    r => r.rule_key !== "pct_facturacion" || isExternalVendor
  );

  const autoLines = calcFinancialCosts(saleTotalUsd, mainVendorPaymentUsd, applicableRules);

  if (autoLines.length === 0) {
    redirect(errUrl(back, "config_financiera_guardada"));
  }

  // Eliminar líneas financieras anteriores (para re-aplicar)
  await supabase
    .from("cost_sheet_lines")
    .delete()
    .eq("cost_sheet_id", costSheetId)
    .eq("tenant_id", tenant.id)
    .eq("line_type", "financial_cost");

  // Insertar nuevas líneas financieras
  const { error } = await supabase.from("cost_sheet_lines").insert(
    autoLines.map(l => ({
      tenant_id:     tenant.id,
      cost_sheet_id: costSheetId,
      line_type:     l.line_type as "financial_cost",
      description:   l.description,
      unit_cost:     l.unit_cost,
      qty:           l.qty,
      currency:      l.currency,
      rule_ref:      l.rule_ref,
    }))
  );

  if (error) redirect(errUrl(back, "error_generico"));
  revalidatePath(back);
  redirect(okUrl(back, "hoja_costos_financieros"));
}

// ── Cerrar hoja de costos ────────────────────────────────────────────────────

export async function closeCostSheet(formData: FormData) {
  const base = await tenantBase();
  const result = CloseCostSheetSchema.safeParse({
    id:          str(formData, "id"),
    shipment_id: str(formData, "shipment_id"),
    close_notes: str(formData, "close_notes") || null,
  });
  if (!result.success) redirect(errUrl(`${base}/embarques`, "id_invalido"));

  const { id, shipment_id, close_notes } = result.data;
  const back = `${base}/embarques/${shipment_id}?tab=cargos`;

  const tenant  = await tenantFromHost();
  if (!tenant) redirect("/");
  const supabase = await createClient();

  const m = await requireCostAccess(supabase, tenant.id);
  if (!m) redirect(errUrl(back, "sin_permiso_ver_costos"));
  if (!["owner","admin"].includes(m.role)) redirect(errUrl(back, "sin_permiso_hoja"));

  const { data: { user } } = await supabase.auth.getUser();

  const { error } = await supabase
    .from("cost_sheets")
    .update({
      status:      "closed",
      closed_by:   user!.id,
      closed_at:   new Date().toISOString(),
      close_notes: close_notes ?? null,
    })
    .eq("id", id)
    .eq("tenant_id", tenant.id);

  if (error) redirect(errUrl(back, "error_generico"));
  revalidatePath(back);
  redirect(okUrl(back, "hoja_cerrada"));
}

// ── Reabrir hoja de costos ───────────────────────────────────────────────────

export async function reopenCostSheet(formData: FormData) {
  const base = await tenantBase();
  const result = ReopenCostSheetSchema.safeParse({
    id:          str(formData, "id"),
    reason:      str(formData, "reason"),
    shipment_id: str(formData, "shipment_id"),
  });
  if (!result.success) redirect(errUrl(`${base}/embarques`, "id_invalido"));

  const { id, shipment_id } = result.data;
  const back = `${base}/embarques/${shipment_id}?tab=cargos`;

  const tenant  = await tenantFromHost();
  if (!tenant) redirect("/");
  const supabase = await createClient();

  const m = await requireCostAccess(supabase, tenant.id);
  if (!m) redirect(errUrl(back, "sin_permiso_ver_costos"));
  if (!["owner","admin"].includes(m.role)) redirect(errUrl(back, "sin_permiso_hoja"));

  const { error } = await supabase
    .from("cost_sheets")
    .update({
      status:    "draft",
      closed_by: null,
      closed_at: null,
    })
    .eq("id", id)
    .eq("tenant_id", tenant.id);

  if (error) redirect(errUrl(back, "error_generico"));
  revalidatePath(back);
  redirect(okUrl(back, "hoja_reabierta"));
}

// ── Agregar reembolsable ─────────────────────────────────────────────────────

export async function upsertReimbursable(formData: FormData) {
  const base       = await tenantBase();
  const shipmentId = str(formData, "shipment_id");
  if (!UUID_RE.test(shipmentId)) redirect(errUrl(`${base}/embarques`, "id_invalido"));

  const back = `${base}/embarques/${shipmentId}?tab=cargos`;

  const tenant  = await tenantFromHost();
  if (!tenant) redirect("/");
  const supabase = await createClient();

  const m = await requireCostAccess(supabase, tenant.id);
  if (!m) redirect(errUrl(back, "sin_permiso_ver_costos"));
  if (!["owner","admin","manager","finance"].includes(m.role)) redirect(errUrl(back, "sin_permiso_hoja"));

  const result = ReimbursableSchema.safeParse({
    shipment_id:       shipmentId,
    reimbursable_type: str(formData, "reimbursable_type"),
    description:       str(formData, "description"),
    vendor_account_id: str(formData, "vendor_account_id") || null,
    amount:            str(formData, "amount"),
    currency:          str(formData, "currency") || "USD",
    expense_date:      str(formData, "expense_date") || null,
    notes:             str(formData, "notes") || null,
    sort_order:        str(formData, "sort_order") || "0",
  });

  if (!result.success) redirect(errUrl(back, "error_generico"));
  const d = result.data;

  const { error } = await supabase.from("shipment_reimbursables").insert({
    tenant_id:         tenant.id,
    shipment_id:       d.shipment_id,
    reimbursable_type: d.reimbursable_type,
    description:       d.description,
    vendor_account_id: d.vendor_account_id ?? null,
    amount:            d.amount,
    currency:          d.currency,
    expense_date:      d.expense_date ?? null,
    notes:             d.notes ?? null,
    sort_order:        d.sort_order,
  });

  if (error) redirect(errUrl(back, "error_generico"));
  revalidatePath(back);
  redirect(okUrl(back, "reembolsable_guardado"));
}

// ── Eliminar reembolsable ────────────────────────────────────────────────────

export async function deleteReimbursable(formData: FormData) {
  const base = await tenantBase();
  const result = DeleteReimbursableSchema.safeParse({
    id:          str(formData, "id"),
    shipment_id: str(formData, "shipment_id"),
  });
  if (!result.success) redirect(errUrl(`${base}/embarques`, "id_invalido"));

  const { id, shipment_id } = result.data;
  const back = `${base}/embarques/${shipment_id}?tab=cargos`;

  const tenant  = await tenantFromHost();
  if (!tenant) redirect("/");
  const supabase = await createClient();

  const m = await requireCostAccess(supabase, tenant.id);
  if (!m) redirect(errUrl(back, "sin_permiso_ver_costos"));
  if (!["owner","admin","manager","finance"].includes(m.role)) redirect(errUrl(back, "sin_permiso_hoja"));

  const { error } = await supabase
    .from("shipment_reimbursables")
    .delete()
    .eq("id", id)
    .eq("tenant_id", tenant.id);

  if (error) redirect(errUrl(back, "error_generico"));
  revalidatePath(back);
  redirect(okUrl(back, "reembolsable_eliminado"));
}

// ── Ajustes: guardar regla financiera del tenant ─────────────────────────────

export async function saveTenantFinancialConfig(formData: FormData) {
  const base = await tenantBase();
  const back = `${base}/ajustes/finanzas`;

  const tenant  = await tenantFromHost();
  if (!tenant) redirect("/");
  const supabase = await createClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect(errUrl(back, "error_generico"));

  const { data: mem } = await supabase
    .from("memberships").select("role")
    .eq("tenant_id", tenant.id).eq("user_id", user.id).maybeSingle();
  if (!["owner","admin"].includes(mem?.role ?? "")) redirect(errUrl(back, "sin_permiso_ajustes"));

  const result = TenantFinancialConfigSchema.safeParse({
    rule_key:     str(formData, "rule_key"),
    enabled:      formData.get("enabled") === "1",
    rate:         str(formData, "rate") || null,
    fixed_amount: str(formData, "fixed_amount") || null,
    currency:     str(formData, "currency") || null,
    label:        str(formData, "label"),
  });

  if (!result.success) redirect(errUrl(back, "error_generico"));
  const d = result.data;

  const { error } = await supabase
    .from("tenant_financial_config")
    .upsert(
      {
        tenant_id:    tenant.id,
        rule_key:     d.rule_key,
        enabled:      d.enabled,
        rate:         d.rate ?? null,
        fixed_amount: d.fixed_amount ?? null,
        currency:     d.currency ?? null,
        label:        d.label,
      },
      { onConflict: "tenant_id,rule_key" }
    );

  if (error) redirect(errUrl(back, "error_generico"));
  revalidatePath(back);
  redirect(okUrl(back, "config_financiera_guardada"));
}

// ── Ajustes: guardar comisión de vendedor ────────────────────────────────────

export async function saveVendorCommissionConfig(formData: FormData) {
  const base = await tenantBase();
  const back = `${base}/ajustes/finanzas`;

  const tenant  = await tenantFromHost();
  if (!tenant) redirect("/");
  const supabase = await createClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect(errUrl(back, "error_generico"));

  const { data: mem } = await supabase
    .from("memberships").select("role")
    .eq("tenant_id", tenant.id).eq("user_id", user.id).maybeSingle();
  if (!["owner","admin"].includes(mem?.role ?? "")) redirect(errUrl(back, "sin_permiso_ajustes"));

  const result = VendorCommissionConfigSchema.safeParse({
    membership_id:   str(formData, "membership_id"),
    commission_type: str(formData, "commission_type") || "pct_profit",
    rate:            str(formData, "rate"),
    currency:        str(formData, "currency") || null,
    trigger_event:   str(formData, "trigger_event") || "on_close",
  });

  if (!result.success) redirect(errUrl(back, "error_generico"));
  const d = result.data;

  const { error } = await supabase
    .from("vendor_commission_config")
    .upsert(
      {
        tenant_id:       tenant.id,
        membership_id:   d.membership_id,
        commission_type: d.commission_type,
        rate:            d.rate,
        currency:        d.currency ?? null,
        trigger_event:   d.trigger_event,
      },
      { onConflict: "tenant_id,membership_id" }
    );

  if (error) redirect(errUrl(back, "error_generico"));
  revalidatePath(back);
  redirect(okUrl(back, "comision_guardada"));
}

// ── Enviar hoja a aprobación (draft → pending_approval) ─────────────────────

export async function submitForApproval(formData: FormData) {
  const base = await tenantBase();
  const result = SubmitForApprovalSchema.safeParse({
    id:          str(formData, "id"),
    shipment_id: str(formData, "shipment_id"),
  });
  if (!result.success) redirect(errUrl(`${base}/embarques`, "id_invalido"));

  const { id, shipment_id } = result.data;
  const back = `${base}/embarques/${shipment_id}?tab=cargos`;

  const tenant  = await tenantFromHost();
  if (!tenant) redirect("/");
  const supabase = await createClient();

  const m = await requireCostAccess(supabase, tenant.id);
  if (!m) redirect(errUrl(back, "sin_permiso_ver_costos"));

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect(errUrl(back, "error_generico"));

  const { error } = await supabase
    .from("cost_sheets")
    .update({
      status:       "pending_approval",
      submitted_by: user.id,
      submitted_at: new Date().toISOString(),
    })
    .eq("id", id)
    .eq("tenant_id", tenant.id)
    .eq("status", "draft"); // solo desde draft

  if (error) redirect(errUrl(back, "error_generico"));

  // Registrar en el log de aprobaciones
  await supabase.from("cost_sheet_approvals").insert({
    tenant_id:     tenant.id,
    cost_sheet_id: id,
    action:        "submitted",
    by_user_id:    user.id,
  });

  revalidatePath(back);
  redirect(okUrl(back, "hoja_enviada_aprobacion"));
}

// ── Aprobar hoja (pending_approval → closed) ─────────────────────────────────

export async function approveCostSheet(formData: FormData) {
  const base = await tenantBase();
  const result = ApproveCostSheetSchema.safeParse({
    id:          str(formData, "id"),
    shipment_id: str(formData, "shipment_id"),
    comment:     str(formData, "comment") || null,
  });
  if (!result.success) redirect(errUrl(`${base}/embarques`, "id_invalido"));

  const { id, shipment_id, comment } = result.data;
  const back = `${base}/embarques/${shipment_id}?tab=cargos`;

  const tenant  = await tenantFromHost();
  if (!tenant) redirect("/");
  const supabase = await createClient();

  const m = await requireCostAccess(supabase, tenant.id);
  if (!m) redirect(errUrl(back, "sin_permiso_ver_costos"));

  // Verificar can_approve_cost_sheets
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect(errUrl(back, "error_generico"));

  const { data: mem } = await supabase
    .from("memberships").select("can_approve_cost_sheets")
    .eq("tenant_id", tenant.id).eq("user_id", user.id).maybeSingle();
  if (!mem?.can_approve_cost_sheets) redirect(errUrl(back, "sin_permiso_aprobar"));

  // Cargar hoja para verificar allow_self_approval
  const { data: sheet } = await supabase
    .from("cost_sheets").select("submitted_by, status")
    .eq("id", id).eq("tenant_id", tenant.id).maybeSingle();

  if (!sheet || sheet.status !== "pending_approval")
    redirect(errUrl(back, "hoja_no_aprobable"));

  // Verificar auto-aprobación
  const { data: cfg } = await supabase
    .from("tenant_commercial_config").select("allow_self_approval")
    .eq("tenant_id", tenant.id).maybeSingle();

  const allowSelf = cfg?.allow_self_approval ?? false;
  if (!allowSelf && sheet.submitted_by === user.id)
    redirect(errUrl(back, "hoja_autoaprobacion_bloqueada"));

  const { error } = await supabase
    .from("cost_sheets")
    .update({
      status:    "closed",
      closed_by: user.id,
      closed_at: new Date().toISOString(),
      close_notes: comment ?? null,
    })
    .eq("id", id)
    .eq("tenant_id", tenant.id);

  if (error) redirect(errUrl(back, "error_generico"));

  await supabase.from("cost_sheet_approvals").insert({
    tenant_id:     tenant.id,
    cost_sheet_id: id,
    action:        "approved",
    by_user_id:    user.id,
    comment:       comment ?? null,
  });

  revalidatePath(back);
  redirect(okUrl(back, "hoja_aprobada"));
}

// ── Devolver hoja (pending_approval → returned) ──────────────────────────────

export async function returnCostSheet(formData: FormData) {
  const base = await tenantBase();
  const result = ReturnCostSheetSchema.safeParse({
    id:          str(formData, "id"),
    shipment_id: str(formData, "shipment_id"),
    comment:     str(formData, "comment"),
  });
  if (!result.success) redirect(errUrl(`${base}/embarques`, "id_invalido"));

  const { id, shipment_id, comment } = result.data;
  const back = `${base}/embarques/${shipment_id}?tab=cargos`;

  const tenant  = await tenantFromHost();
  if (!tenant) redirect("/");
  const supabase = await createClient();

  const m = await requireCostAccess(supabase, tenant.id);
  if (!m) redirect(errUrl(back, "sin_permiso_ver_costos"));

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect(errUrl(back, "error_generico"));

  const { data: mem } = await supabase
    .from("memberships").select("can_approve_cost_sheets")
    .eq("tenant_id", tenant.id).eq("user_id", user.id).maybeSingle();
  if (!mem?.can_approve_cost_sheets) redirect(errUrl(back, "sin_permiso_aprobar"));

  const { error } = await supabase
    .from("cost_sheets")
    .update({
      status:           "returned",
      returned_comment: comment,
    })
    .eq("id", id)
    .eq("tenant_id", tenant.id)
    .eq("status", "pending_approval");

  if (error) redirect(errUrl(back, "error_generico"));

  await supabase.from("cost_sheet_approvals").insert({
    tenant_id:     tenant.id,
    cost_sheet_id: id,
    action:        "returned",
    by_user_id:    user.id,
    comment,
  });

  revalidatePath(back);
  redirect(okUrl(back, "hoja_devuelta"));
}

// ── Eliminar cargo administrativo (pct_facturacion) con motivo ───────────────

export async function removeCostSheetAdminCharge(formData: FormData) {
  const base = await tenantBase();
  const result = RemoveAdminChargeSchema.safeParse({
    id:          str(formData, "id"),
    shipment_id: str(formData, "shipment_id"),
    reason:      str(formData, "reason"),
  });
  if (!result.success) redirect(errUrl(`${base}/embarques`, "id_invalido"));

  const { id, shipment_id } = result.data;
  const back = `${base}/embarques/${shipment_id}?tab=cargos`;

  const tenant  = await tenantFromHost();
  if (!tenant) redirect("/");
  const supabase = await createClient();

  const m = await requireCostAccess(supabase, tenant.id);
  if (!m) redirect(errUrl(back, "sin_permiso_ver_costos"));
  if (!["owner","admin"].includes(m.role)) redirect(errUrl(back, "sin_permiso_hoja"));

  const { error } = await supabase
    .from("cost_sheet_lines")
    .delete()
    .eq("id", id)
    .eq("tenant_id", tenant.id)
    .like("rule_ref", "pct_facturacion%");

  if (error) redirect(errUrl(back, "error_generico"));
  revalidatePath(back);
  redirect(okUrl(back, "hoja_cargo_admin_eliminado"));
}

// ── Hoja de costos estimados en cotizaciones ─────────────────────────────────

export async function createOrGetQuoteCostSheet(formData: FormData) {
  const base = await tenantBase();
  const result = CreateQuoteCostSheetSchema.safeParse({ quote_id: str(formData, "quote_id") });
  if (!result.success) redirect(errUrl(`${base}/cotizaciones`, "id_invalido"));

  const { quote_id } = result.data;
  const back = `${base}/cotizaciones/${quote_id}`;

  const tenant  = await tenantFromHost();
  if (!tenant) redirect("/");
  const supabase = await createClient();

  const m = await requireCostAccess(supabase, tenant.id);
  if (!m) redirect(errUrl(back, "sin_permiso_ver_costos"));

  const { error } = await supabase.from("cost_sheets").upsert(
    { tenant_id: tenant.id, quote_id },
    { onConflict: "tenant_id,quote_id", ignoreDuplicates: true },
  );

  if (error) redirect(errUrl(back, "error_generico"));
  revalidatePath(back);
  redirect(okUrl(back, "hoja_creada"));
}

export async function upsertQuoteCostSheetLine(formData: FormData) {
  const base    = await tenantBase();
  const quoteId = str(formData, "quote_id");
  const lineId  = str(formData, "id") || undefined;
  if (!UUID_RE.test(quoteId)) redirect(errUrl(`${base}/cotizaciones`, "id_invalido"));

  const back = `${base}/cotizaciones/${quoteId}`;

  const tenant  = await tenantFromHost();
  if (!tenant) redirect("/");
  const supabase = await createClient();

  const m = await requireCostAccess(supabase, tenant.id);
  if (!m) redirect(errUrl(back, "sin_permiso_ver_costos"));
  if (!["owner","admin","manager","finance"].includes(m.role)) redirect(errUrl(back, "sin_permiso_hoja"));

  const result = CostSheetLineSchema.safeParse({
    cost_sheet_id:    str(formData, "cost_sheet_id"),
    line_type:        str(formData, "line_type") || "expense",
    cost_type:        "estimated",
    charge_type_code: str(formData, "charge_type_code") || null,
    description:      str(formData, "description"),
    vendor_account_id: str(formData, "vendor_account_id") || null,
    vendor_invoice_ref: str(formData, "vendor_invoice_ref") || null,
    qty:              str(formData, "qty") || "1",
    unit_cost:        str(formData, "unit_cost"),
    currency:         str(formData, "currency") || "USD",
    expense_date:     null,
    payment_status:   "pending",
    paid_at:          null,
    paid_ref:         null,
    rule_ref:         null,
    notes:            str(formData, "notes") || null,
    sort_order:       str(formData, "sort_order") || "0",
  });

  if (!result.success) redirect(errUrl(back, "error_generico"));
  const d = result.data;

  if (lineId && UUID_RE.test(lineId)) {
    const { error } = await supabase
      .from("cost_sheet_lines")
      .update({
        line_type:          d.line_type,
        cost_type:          "estimated",
        description:        d.description,
        vendor_account_id:  d.vendor_account_id ?? null,
        vendor_invoice_ref: d.vendor_invoice_ref ?? null,
        qty:                d.qty,
        unit_cost:          d.unit_cost,
        currency:           d.currency,
        notes:              d.notes ?? null,
        sort_order:         d.sort_order,
      })
      .eq("id", lineId)
      .eq("tenant_id", tenant.id);
    if (error) redirect(errUrl(back, "error_generico"));
  } else {
    const { error } = await supabase.from("cost_sheet_lines").insert({
      tenant_id:          tenant.id,
      cost_sheet_id:      d.cost_sheet_id,
      line_type:          d.line_type,
      cost_type:          "estimated",
      description:        d.description,
      vendor_account_id:  d.vendor_account_id ?? null,
      vendor_invoice_ref: d.vendor_invoice_ref ?? null,
      qty:                d.qty,
      unit_cost:          d.unit_cost,
      currency:           d.currency,
      notes:              d.notes ?? null,
      sort_order:         d.sort_order,
    });
    if (error) redirect(errUrl(back, "error_generico"));
  }

  revalidatePath(back);
  redirect(okUrl(back, "hoja_linea_guardada"));
}

export async function deleteQuoteCostSheetLine(formData: FormData) {
  const base = await tenantBase();
  const result = DeleteQuoteCostSheetLineSchema.safeParse({
    id:       str(formData, "id"),
    quote_id: str(formData, "quote_id"),
  });
  if (!result.success) redirect(errUrl(`${base}/cotizaciones`, "id_invalido"));

  const { id, quote_id } = result.data;
  const back = `${base}/cotizaciones/${quote_id}`;

  const tenant  = await tenantFromHost();
  if (!tenant) redirect("/");
  const supabase = await createClient();

  const m = await requireCostAccess(supabase, tenant.id);
  if (!m) redirect(errUrl(back, "sin_permiso_ver_costos"));
  if (!["owner","admin","manager","finance"].includes(m.role)) redirect(errUrl(back, "sin_permiso_hoja"));

  const { error } = await supabase
    .from("cost_sheet_lines")
    .delete()
    .eq("id", id)
    .eq("tenant_id", tenant.id);

  if (error) redirect(errUrl(back, "error_generico"));
  revalidatePath(back);
  redirect(okUrl(back, "hoja_linea_eliminada"));
}
