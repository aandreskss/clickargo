"use server";

import { revalidatePath }  from "next/cache";
import { redirect }        from "next/navigation";
import { createClient }    from "@/lib/supabase/server";
import { tenantFromHost }  from "@/lib/tenant";
import { tenantBase }      from "@/lib/tenant-url";
import { errUrl, okUrl }   from "@/lib/messages";

const str     = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const num     = (f: FormData, k: string) => { const v = Number(str(f, k)); return isNaN(v) ? null : v; };
const UUID_RE = /^[0-9a-f-]{36}$/i;

function naviBase(base: string) {
  return `${base}/ajustes/navieras`;
}

// ── Guardar plantilla de naviera ─────────────────────────────────────────────

export async function saveCarrierChargeTemplate(formData: FormData) {
  const base    = await tenantBase();
  const back    = naviBase(base);
  const tenant  = await tenantFromHost();
  if (!tenant) redirect("/");

  const id         = str(formData, "id");
  const carrierId  = str(formData, "carrier_id") || null;
  const operation  = str(formData, "operation");
  const name       = str(formData, "name");

  const VALID_OPS = ["importacion", "exportacion", "transbordo", "general"] as const;
  if (!VALID_OPS.includes(operation as typeof VALID_OPS[number]))
    redirect(errUrl(back, "tipo_invalido"));
  if (!name)
    redirect(errUrl(back, "nombre_obligatorio"));
  if (carrierId && !UUID_RE.test(carrierId))
    redirect(errUrl(back, "id_invalido"));

  const supabase = await createClient();

  if (id && UUID_RE.test(id)) {
    const { error } = await supabase
      .from("carrier_charge_templates")
      .update({ carrier_id: carrierId, operation, name })
      .eq("id", id)
      .eq("tenant_id", tenant.id);

    if (error) redirect(errUrl(back, "error_generico"));
    revalidatePath(back);
    redirect(okUrl(back, "plantilla_naviera_guardada"));
  }

  const { error } = await supabase
    .from("carrier_charge_templates")
    .insert({
      tenant_id:  tenant.id,
      carrier_id: carrierId,
      operation,
      name,
    });

  if (error) redirect(errUrl(back, "error_generico"));
  revalidatePath(back);
  redirect(okUrl(back, "plantilla_naviera_guardada"));
}

// ── Eliminar plantilla de naviera ────────────────────────────────────────────

export async function deleteCarrierChargeTemplate(formData: FormData) {
  const base   = await tenantBase();
  const back   = naviBase(base);
  const tenant = await tenantFromHost();
  if (!tenant) redirect("/");

  const id = str(formData, "id");
  if (!id || !UUID_RE.test(id)) redirect(errUrl(back, "id_invalido"));

  const supabase = await createClient();
  const { error } = await supabase
    .from("carrier_charge_templates")
    .delete()
    .eq("id", id)
    .eq("tenant_id", tenant.id);

  if (error) redirect(errUrl(back, "error_generico"));
  revalidatePath(back);
  redirect(okUrl(back, "plantilla_naviera_eliminada"));
}

// ── Guardar línea de plantilla ───────────────────────────────────────────────

export async function saveCarrierChargeTemplateLine(formData: FormData) {
  const base       = await tenantBase();
  const back       = naviBase(base);
  const tenant     = await tenantFromHost();
  if (!tenant) redirect("/");

  const id          = str(formData, "id");
  const templateId  = str(formData, "template_id");
  const description = str(formData, "description");
  const currency    = str(formData, "currency") || "USD";
  const unitPrice   = num(formData, "unit_price");
  const quantity    = num(formData, "quantity") ?? 1;
  const sortOrder   = num(formData, "sort_order") ?? 0;

  if (!UUID_RE.test(templateId))
    redirect(errUrl(back, "id_invalido"));
  if (!description)
    redirect(errUrl(back, "nombre_obligatorio"));
  if (!["USD", "DOP"].includes(currency))
    redirect(errUrl(back, "tipo_invalido"));
  if (quantity <= 0)
    redirect(errUrl(back, "cantidad_invalida"));

  const supabase = await createClient();

  if (id && UUID_RE.test(id)) {
    const { error } = await supabase
      .from("carrier_charge_template_lines")
      .update({ description, currency, unit_price: unitPrice, quantity, sort_order: sortOrder })
      .eq("id", id)
      .eq("tenant_id", tenant.id);

    if (error) redirect(errUrl(back, "error_generico"));
    revalidatePath(back);
    redirect(okUrl(back, "linea_plantilla_guardada"));
  }

  const { error } = await supabase
    .from("carrier_charge_template_lines")
    .insert({
      tenant_id:   tenant.id,
      template_id: templateId,
      description,
      currency,
      unit_price:  unitPrice,
      quantity,
      sort_order:  sortOrder,
    });

  if (error) redirect(errUrl(back, "error_generico"));
  revalidatePath(back);
  redirect(okUrl(back, "linea_plantilla_guardada"));
}

// ── Eliminar línea de plantilla ──────────────────────────────────────────────

export async function deleteCarrierChargeTemplateLine(formData: FormData) {
  const base   = await tenantBase();
  const back   = naviBase(base);
  const tenant = await tenantFromHost();
  if (!tenant) redirect("/");

  const id = str(formData, "id");
  if (!id || !UUID_RE.test(id)) redirect(errUrl(back, "id_invalido"));

  const supabase = await createClient();
  const { error } = await supabase
    .from("carrier_charge_template_lines")
    .delete()
    .eq("id", id)
    .eq("tenant_id", tenant.id);

  if (error) redirect(errUrl(back, "error_generico"));
  revalidatePath(back);
  redirect(okUrl(back, "linea_plantilla_eliminada"));
}

// ── Aplicar plantilla al cost_sheet de un embarque ───────────────────────────
// Copia las líneas de la plantilla como líneas de gasto en cost_sheet_lines.
// Requiere can_see_costs.

export async function applyTemplateToShipment(formData: FormData) {
  const base       = await tenantBase();
  const back       = naviBase(base);
  const tenant     = await tenantFromHost();
  if (!tenant) redirect("/");

  const templateId = str(formData, "template_id");
  const shipmentId = str(formData, "shipment_id");

  if (!UUID_RE.test(templateId) || !UUID_RE.test(shipmentId))
    redirect(errUrl(back, "id_invalido"));

  const supabase = await createClient();

  // Verificar can_see_costs
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect(errUrl(back, "sin_permiso_ver_costos"));
  const { data: mem } = await supabase
    .from("memberships")
    .select("can_see_costs")
    .eq("tenant_id", tenant.id)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!mem?.can_see_costs) redirect(errUrl(back, "sin_permiso_ver_costos"));

  // Obtener o crear la hoja de costos del embarque
  let { data: cs } = await supabase
    .from("cost_sheets")
    .select("id, status")
    .eq("tenant_id", tenant.id)
    .eq("shipment_id", shipmentId)
    .maybeSingle();

  if (!cs) {
    const { data: newCs, error: csErr } = await supabase
      .from("cost_sheets")
      .insert({ tenant_id: tenant.id, shipment_id: shipmentId })
      .select("id, status")
      .single();
    if (csErr || !newCs) redirect(errUrl(back, "error_generico"));
    cs = newCs;
  }

  if (cs!.status === "closed") redirect(errUrl(back, "hoja_cerrada_bloqueada"));

  // Cargar líneas de la plantilla
  const { data: lines, error: linesErr } = await supabase
    .from("carrier_charge_template_lines")
    .select("description, currency, unit_price, quantity, sort_order")
    .eq("template_id", templateId)
    .eq("tenant_id", tenant.id)
    .order("sort_order");

  if (linesErr || !lines || lines.length === 0)
    redirect(errUrl(back, "lineas_obligatorias"));

  // Insertar líneas en cost_sheet_lines
  const rows = lines.map((l) => ({
    tenant_id:     tenant.id,
    cost_sheet_id: cs!.id,
    description:   l.description,
    currency:      l.currency as "USD" | "DOP",
    unit_cost:     l.unit_price ?? 0,
    qty:           l.quantity,
    line_type:     "carrier" as const,
    sort_order:    l.sort_order,
  }));

  const { error: insertErr } = await supabase
    .from("cost_sheet_lines")
    .insert(rows);

  if (insertErr) redirect(errUrl(back, "error_generico"));

  const shipmentBack = `${base}/embarques/${shipmentId}?tab=costos`;
  revalidatePath(shipmentBack);
  redirect(okUrl(shipmentBack, "plantilla_aplicada"));
}
