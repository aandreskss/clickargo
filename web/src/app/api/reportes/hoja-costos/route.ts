import { NextRequest, NextResponse } from "next/server";
import ExcelJS from "exceljs";
import { createClient }   from "@/lib/supabase/server";
import { tenantFromHost } from "@/lib/tenant";
import { calcProfit }     from "@/lib/cost-sheet-math";
import { round2 }         from "@/lib/cost-sheet-math";

const UUID_RE = /^[0-9a-f-]{36}$/i;

function sc(value: string | number | null | undefined): string {
  const str = value == null ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(str)) return `'${str}`;
  return str;
}

export async function GET(req: NextRequest) {
  const shipmentId = req.nextUrl.searchParams.get("shipment_id") ?? "";
  if (!UUID_RE.test(shipmentId)) {
    return NextResponse.json({ error: "shipment_id inválido" }, { status: 400 });
  }

  const tenant = await tenantFromHost();
  if (!tenant) return NextResponse.json({ error: "tenant no encontrado" }, { status: 403 });

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "no autenticado" }, { status: 401 });

  const { data: membership } = await supabase
    .from("memberships")
    .select("can_see_costs")
    .eq("tenant_id", tenant.id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (!membership?.can_see_costs) {
    return NextResponse.json({ error: "sin permiso para ver costos" }, { status: 403 });
  }

  // Cargar datos
  const { data: ship } = await supabase
    .from("shipments")
    .select("id, number, service_type, account_id, exchange_rate")
    .eq("id", shipmentId)
    .maybeSingle();

  if (!ship) return NextResponse.json({ error: "embarque no encontrado" }, { status: 404 });

  const { data: cs } = await supabase
    .from("cost_sheets")
    .select("id, status, closed_at")
    .eq("shipment_id", shipmentId)
    .eq("tenant_id", tenant.id)
    .maybeSingle();

  const [
    { data: saleCharges },
    { data: expenseLines },
    { data: reimbursables },
    { data: account },
  ] = await Promise.all([
    supabase.from("shipment_charges")
      .select("description, quantity, unit_price, currency")
      .eq("shipment_id", shipmentId),
    cs
      ? supabase.from("cost_sheet_lines")
          .select("description, qty, unit_cost, currency, line_type, payment_status, expense_date, vendor_invoice_ref")
          .eq("cost_sheet_id", cs.id)
          .eq("tenant_id", tenant.id)
          .order("sort_order")
      : Promise.resolve({ data: [] }),
    supabase.from("shipment_reimbursables")
      .select("reimbursable_type, description, amount, currency, expense_date")
      .eq("shipment_id", shipmentId)
      .eq("tenant_id", tenant.id)
      .order("sort_order"),
    ship.account_id
      ? supabase.from("accounts").select("name").eq("id", ship.account_id).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  const rate = (ship.exchange_rate as number | null) ?? 1;

  const saleLinesCalc = (saleCharges ?? []).map((c) => ({
    qty:        Number(c.quantity),
    unit_price: Number(c.unit_price),
    currency:   c.currency as "USD" | "DOP",
  }));
  const expenseLinesCalc = (expenseLines ?? []).map((l) => ({
    qty:       Number((l as { qty: number }).qty),
    unit_cost: Number((l as { unit_cost: number }).unit_cost),
    currency:  (l as { currency: string }).currency as "USD" | "DOP",
  }));

  const profit = calcProfit(saleLinesCalc, [], expenseLinesCalc, rate);

  // Construir XLSX
  const wb = new ExcelJS.Workbook();
  wb.creator = `ClicKargo · ${tenant.name}`;
  wb.created = new Date();

  // Hoja 1: Venta
  const wsVenta = wb.addWorksheet("Venta");
  wsVenta.columns = [
    { header: "Descripción", key: "desc", width: 40 },
    { header: "Cantidad", key: "qty", width: 10 },
    { header: "Precio unit.", key: "price", width: 14 },
    { header: "Moneda", key: "cur", width: 8 },
    { header: "Total", key: "total", width: 14 },
  ];
  for (const c of saleCharges ?? []) {
    wsVenta.addRow({
      desc:  sc(c.description),
      qty:   Number(c.quantity),
      price: Number(c.unit_price),
      cur:   c.currency,
      total: round2(Number(c.quantity) * Number(c.unit_price)),
    });
  }

  // Hoja 2: Gastos
  const wsGastos = wb.addWorksheet("Gastos");
  wsGastos.columns = [
    { header: "Descripción", key: "desc", width: 40 },
    { header: "Tipo", key: "type", width: 15 },
    { header: "Cantidad", key: "qty", width: 10 },
    { header: "Costo unit.", key: "cost", width: 14 },
    { header: "Moneda", key: "cur", width: 8 },
    { header: "Total", key: "total", width: 14 },
    { header: "Estado pago", key: "pay", width: 12 },
    { header: "Fecha gasto", key: "date", width: 12 },
    { header: "Ref. factura", key: "ref", width: 20 },
  ];
  for (const l of expenseLines ?? []) {
    const line = l as { description: string; qty: number; unit_cost: number; currency: string; line_type: string; payment_status: string; expense_date: string | null; vendor_invoice_ref: string | null };
    wsGastos.addRow({
      desc:  sc(line.description),
      type:  line.line_type,
      qty:   Number(line.qty),
      cost:  Number(line.unit_cost),
      cur:   line.currency,
      total: round2(Number(line.qty) * Number(line.unit_cost)),
      pay:   line.payment_status === "paid" ? "Pagado" : "Pendiente",
      date:  line.expense_date ?? "",
      ref:   sc(line.vendor_invoice_ref),
    });
  }

  // Hoja 3: Resumen
  const wsSummary = wb.addWorksheet("Resumen");
  const clientName = (account as { name: string } | null)?.name ?? "—";
  wsSummary.addRow(["Embarque", sc(ship.number)]);
  wsSummary.addRow(["Cliente", sc(clientName)]);
  wsSummary.addRow(["Servicio", sc(ship.service_type)]);
  wsSummary.addRow(["Tasa DOP/USD", rate !== 1 ? rate : "—"]);
  wsSummary.addRow([]);
  wsSummary.addRow(["Venta total (USD)", profit.sale_usd]);
  wsSummary.addRow(["Costo total (USD)", profit.cost_usd]);
  wsSummary.addRow(["Ganancia (USD)", profit.profit_usd]);
  wsSummary.addRow(["Margen (%)", profit.margin_pct ?? "—"]);
  wsSummary.getColumn(1).width = 22;
  wsSummary.getColumn(2).width = 18;

  // Hoja 4: Reembolsables
  if (reimbursables && reimbursables.length > 0) {
    const wsReim = wb.addWorksheet("Reembolsables");
    wsReim.columns = [
      { header: "Tipo", key: "type", width: 30 },
      { header: "Descripción", key: "desc", width: 40 },
      { header: "Monto", key: "amount", width: 12 },
      { header: "Moneda", key: "cur", width: 8 },
      { header: "Fecha", key: "date", width: 12 },
    ];
    for (const r of reimbursables) {
      const reim = r as { reimbursable_type: string; description: string; amount: number; currency: string; expense_date: string | null };
      wsReim.addRow({
        type:   reim.reimbursable_type === "deposit_received" ? "Depósito recibido" : "Pago en nombre del cliente",
        desc:   sc(reim.description),
        amount: Number(reim.amount),
        cur:    reim.currency,
        date:   reim.expense_date ?? "",
      });
    }
  }

  // Registrar en security_events
  await supabase.rpc("log_report_export", {
    _tenant: tenant.id,
    _report: "hoja_costos_xlsx",
    _format: "xlsx",
  });

  const buffer = await wb.xlsx.writeBuffer();
  return new NextResponse(buffer as ArrayBuffer, {
    headers: {
      "Content-Type":        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="hoja-costos-${ship.number}.xlsx"`,
      "Cache-Control":       "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
