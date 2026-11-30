import { renderToBuffer } from "@react-pdf/renderer";
import type { DocumentProps } from "@react-pdf/renderer";
import React from "react";
import { createClient }     from "@/lib/supabase/server";
import { tenantFromHost }   from "@/lib/tenant";
import { CostSheetPdf }     from "@/lib/pdf/cost-sheet-pdf";
import { getTenantBranding, getDocumentTemplate } from "@/lib/pdf/pdf-data";
import { calcProfit }       from "@/lib/cost-sheet-math";
import type { CostSheetPdfData } from "@/lib/pdf/cost-sheet-pdf";

const UUID_RE = /^[0-9a-f-]{36}$/i;

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ shipmentId: string }> },
) {
  const { shipmentId } = await params;
  if (!UUID_RE.test(shipmentId)) {
    return Response.json({ error: "id inválido" }, { status: 400 });
  }

  const tenant = await tenantFromHost();
  if (!tenant) return Response.json({ error: "tenant no encontrado" }, { status: 403 });

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return Response.json({ error: "no autenticado" }, { status: 401 });

  // Verificar can_see_costs
  const { data: membership } = await supabase
    .from("memberships")
    .select("can_see_costs, role")
    .eq("tenant_id", tenant.id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (!membership?.can_see_costs) {
    return Response.json({ error: "sin permiso para ver costos" }, { status: 403 });
  }

  // Cargar datos del embarque
  const { data: ship } = await supabase
    .from("shipments")
    .select("id, number, service_type, account_id, exchange_rate")
    .eq("id", shipmentId)
    .maybeSingle();

  if (!ship) return Response.json({ error: "embarque no encontrado" }, { status: 404 });

  // Cargar hoja de costos
  const { data: cs } = await supabase
    .from("cost_sheets")
    .select("id, status, closed_at")
    .eq("shipment_id", shipmentId)
    .eq("tenant_id", tenant.id)
    .maybeSingle();

  if (!cs) return Response.json({ error: "hoja de costos no encontrada" }, { status: 404 });

  const [
    { data: saleCharges },
    { data: expenseLines },
    { data: reimbursables },
    { data: account },
    branding,
    template,
  ] = await Promise.all([
    supabase.from("shipment_charges")
      .select("description, quantity, unit_price, currency, tax_rate")
      .eq("shipment_id", shipmentId),
    supabase.from("cost_sheet_lines")
      .select("description, qty, unit_cost, currency, line_type, payment_status")
      .eq("cost_sheet_id", cs.id)
      .eq("tenant_id", tenant.id)
      .order("sort_order"),
    supabase.from("shipment_reimbursables")
      .select("reimbursable_type, description, amount, currency")
      .eq("shipment_id", shipmentId)
      .eq("tenant_id", tenant.id)
      .order("sort_order"),
    ship.account_id
      ? supabase.from("accounts").select("name").eq("id", ship.account_id).maybeSingle()
      : Promise.resolve({ data: null }),
    getTenantBranding(supabase, tenant.id, (tenant as unknown as { logo_url?: string | null }).logo_url ?? null),
    getDocumentTemplate(supabase, tenant.id, "arrival_notice"),  // reusa el template de empresa
  ]);

  const rate = (ship.exchange_rate as number | null) ?? 1;

  const saleLinesCalc = (saleCharges ?? []).map((c) => ({
    qty:        Number(c.quantity),
    unit_price: Number(c.unit_price),
    currency:   c.currency as "USD" | "DOP",
  }));
  const expenseLinesCalc = (expenseLines ?? []).map((l) => ({
    qty:       Number(l.qty),
    unit_cost: Number(l.unit_cost),
    currency:  l.currency as "USD" | "DOP",
  }));

  const profit = calcProfit(saleLinesCalc, [], expenseLinesCalc, rate);

  const pdfData: CostSheetPdfData = {
    tenant:   { name: branding.name, tax_id: branding.tax_id, logo_url: branding.logo_base64 },
    template,
    shipment: {
      number:       ship.number,
      account_name: (account as { name: string } | null)?.name ?? "—",
      service_type: ship.service_type ?? "—",
      exchange_rate: rate !== 1 ? rate : null,
    },
    saleLines: (saleCharges ?? []).map((c) => ({
      description: c.description,
      qty:         Number(c.quantity),
      unit_price:  Number(c.unit_price),
      currency:    c.currency,
      tax_rate:    Number(c.tax_rate),
    })),
    expenseLines: (expenseLines ?? []).map((l) => ({
      description:    l.description,
      qty:            Number(l.qty),
      unit_cost:      Number(l.unit_cost),
      currency:       l.currency,
      line_type:      l.line_type,
      payment_status: l.payment_status,
    })),
    reimbursables: (reimbursables ?? []).map((r) => ({
      reimbursable_type: r.reimbursable_type,
      description:       r.description,
      amount:            Number(r.amount),
      currency:          r.currency,
    })),
    profit,
    status:    cs.status,
    closed_at: cs.closed_at,
  };

  const buffer = await renderToBuffer(
    React.createElement(CostSheetPdf, { data: pdfData }) as unknown as React.ReactElement<DocumentProps>
  );

  // Registrar en security_events (reutilizamos log_report_export como proxy)
  await supabase.rpc("log_report_export", {
    _tenant: tenant.id,
    _report: "hoja_costos_pdf",
    _format: "pdf",
  });

  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type":        "application/pdf",
      "Content-Disposition": `attachment; filename="hoja-costos-${ship.number}.pdf"`,
      "Cache-Control":       "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
