import { NextRequest, NextResponse } from "next/server";
import ExcelJS from "exceljs";
import { createClient } from "@/lib/supabase/server";
import { checkLimit, reportsLimiter } from "@/lib/rate-limit";
import { ReportFiltersSchema, REPORT_NAMES, COST_REPORTS } from "@/lib/schemas/report.schema";
import type { ReportName } from "@/lib/schemas/report.schema";

// ── Formula injection protection ─────────────────────────────────────────────
function sc(value: string | number | boolean | null | undefined): string {
  const str = value == null ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(str)) return `'${str.replace(/"/g, '""')}`;
  return str.replace(/"/g, '""');
}
function csvRow(cells: (string | number | boolean | null | undefined)[]): string {
  return cells.map((c) => `"${sc(c)}"`).join(",");
}

// ── View mapping ──────────────────────────────────────────────────────────────
const VIEW_MAP: Record<ReportName, string> = {
  "embarques-por-etapa":       "report_embarques_por_mes",
  puntualidad:                 "report_puntualidad",
  "embudo-cotizaciones":       "report_embudo",
  rentabilidad:                "report_rentabilidad",
  "ventas-mensuales":          "report_ventas_mensuales",
  comisiones:                  "report_comisiones",
  cxc:                         "report_cxc",
  cxp:                         "report_cxp",
  "embarques-por-cliente":     "report_embarques_por_cliente",
  "tramites-aduaneros":        "report_tramites_aduaneros",
  "comparativa-servicios":     "report_comparativa_servicios",
  "prefacturas-por-estado":    "report_prefacturas_por_estado",
};

// ── Column headers ────────────────────────────────────────────────────────────
const COLS: Record<ReportName, string[]> = {
  "embarques-por-etapa":    ["Mes", "Etapa", "Modo", "Dirección", "Tipo servicio", "Conteo"],
  puntualidad:              ["Número", "Naviera", "Modo", "ETA", "ATA", "Etapa", "Días retraso", "Entregado tarde", "ETA vencida"],
  "embudo-cotizaciones":    ["Mes", "Tipo servicio", "Estado efectivo", "Vendedor"],
  rentabilidad:             ["Embarque", "Mes", "Cliente", "Modo", "Tipo servicio", "Venta", "Costo", "Margen", "Margen %"],
  "ventas-mensuales":       ["Mes", "Vendedor", "Total USD", "Total DOP", "Num. Facturas"],
  comisiones:               ["Mes", "Vendedor", "Comisión %", "Venta USD", "Comisión USD"],
  cxc:                      ["Núm. Prefactura", "Cliente", "Moneda", "Total", "Fecha Envío", "Días Crédito", "Fecha Vencimiento", "Días Vencido", "Bucket"],
  cxp:                      ["Proveedor", "Mes", "Moneda", "Costo Total", "Num. Embarques"],
  "embarques-por-cliente":  ["Mes", "Cliente", "Modo", "Dirección", "Tipo servicio", "Conteo", "Entregados"],
  "tramites-aduaneros":     ["Embarque", "Mes", "Dirección", "HBL emitido por", "Declaración Núm.", "Liquidación Núm.", "Campos completos", "Campos total"],
  "comparativa-servicios":  ["Mes", "Modo", "Dirección", "Tipo servicio", "Total", "Completados", "Entregados tarde", "Avg días retraso"],
  "prefacturas-por-estado": ["Mes", "Estado", "Moneda", "Cantidad", "Total Moneda"],
};

// ── Row serializers ───────────────────────────────────────────────────────────
type R = Record<string, unknown>;

function toRow(report: ReportName, r: R): (string | number | null)[] {
  switch (report) {
    case "embarques-por-etapa":
      return [r.mes as string, r.stage_key as string, r.mode as string, r.direction as string, r.service_type as string, r.conteo as number];
    case "puntualidad":
      return [r.number as string, r.naviera as string, r.mode as string, r.eta as string, r.ata as string, r.stage_key as string, r.dias_retraso as number, r.entregado_tarde ? "Sí" : "No", r.eta_vencida ? "Sí" : "No"];
    case "embudo-cotizaciones":
      return [r.mes as string, r.service_type as string, r.effective_status as string, r.vendedor as string];
    case "rentabilidad":
      return [r.embarque as string, r.mes as string, r.cliente as string, r.mode as string, r.service_type as string, r.venta as number, r.costo as number, r.margen as number, r.margen_pct as number];
    case "ventas-mensuales":
      return [r.mes as string, r.vendedor as string, r.total_usd as number, r.total_dop as number, r.num_facturas as number];
    case "comisiones":
      return [r.mes as string, r.vendedor as string, r.commission_rate as number, r.venta_usd as number, r.comision_usd as number];
    case "cxc":
      return [r.number as string, r.cliente as string, r.currency as string, r.total as number, r.sent_at as string, r.credit_days as number, r.fecha_vencimiento as string, r.dias_vencido as number, r.bucket as string];
    case "cxp":
      return [r.proveedor as string, r.mes as string, r.currency as string, r.total_costo as number, r.num_embarques as number];
    case "embarques-por-cliente":
      return [r.mes as string, r.cliente as string, r.mode as string, r.direction as string, r.service_type as string, r.conteo as number, r.entregados as number];
    case "tramites-aduaneros":
      return [r.number as string, r.mes as string, r.direction as string, r.hbl_issued_by as string, r.declaracion_num as string, r.liquidacion_num as string, r.campos_completos as number, r.campos_total as number];
    case "comparativa-servicios":
      return [r.mes as string, r.mode as string, r.direction as string, r.service_type as string, r.total as number, r.completados as number, r.entregados_tarde as number, r.avg_dias_retraso as number];
    case "prefacturas-por-estado":
      return [r.mes as string, r.status as string, r.currency as string, r.cantidad as number, r.total_moneda as number];
  }
}

// ── XML builder ───────────────────────────────────────────────────────────────
function escXml(val: unknown): string {
  const s = val == null ? "" : String(val);
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function buildXml(report: ReportName, rows: R[]): string {
  const cols = COLS[report];
  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<reporte nombre="${escXml(report)}" generado="${new Date().toISOString()}">`,
  ];
  for (const r of rows) {
    const cells = toRow(report, r);
    const tags = cols.map((col, i) => {
      const tag = col.toLowerCase().replace(/[^a-z0-9]/g, "_").replace(/_+/g, "_").replace(/^_|_$/g, "");
      return `    <${tag}>${escXml(cells[i])}</${tag}>`;
    });
    lines.push("  <fila>", ...tags, "  </fila>");
  }
  lines.push("</reporte>");
  return lines.join("\n");
}

// ── XLSX builder ──────────────────────────────────────────────────────────────
const REPORT_TITLES: Record<ReportName, string> = {
  "embarques-por-etapa":    "Embarques por etapa",
  puntualidad:              "Puntualidad",
  "embudo-cotizaciones":    "Embudo de cotizaciones",
  rentabilidad:             "Rentabilidad",
  "ventas-mensuales":       "Ventas mensuales",
  comisiones:               "Comisiones",
  cxc:                      "Cuentas por cobrar",
  cxp:                      "Cuentas por pagar",
  "embarques-por-cliente":  "Embarques por cliente",
  "tramites-aduaneros":     "Trámites aduaneros",
  "comparativa-servicios":  "Comparativa de servicios",
  "prefacturas-por-estado": "Prefacturas por estado",
};

async function buildXlsx(report: ReportName, rows: R[], tenantName: string): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  wb.creator = `ClicKargo · ${tenantName}`;
  wb.created = new Date();
  const ws = wb.addWorksheet(REPORT_TITLES[report].slice(0, 31));
  const cols = COLS[report];

  ws.addRow(cols);
  const headerRow = ws.getRow(1);
  headerRow.font = { bold: true };
  headerRow.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE2E8F0" } };
  ws.views = [{ state: "frozen", ySplit: 1 }];

  for (const r of rows) {
    ws.addRow(toRow(report, r));
  }

  ws.columns = cols.map((col) => ({
    header: col,
    width: Math.max(col.length + 4, 14),
  }));

  const raw = await wb.xlsx.writeBuffer();
  return new Uint8Array(raw as ArrayBuffer);
}

// ── Main handler ──────────────────────────────────────────────────────────────
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ report: string }> },
) {
  const { report } = await params;

  if (!(REPORT_NAMES as readonly string[]).includes(report)) {
    return NextResponse.json({ error: "reporte_invalido" }, { status: 404 });
  }
  const reportName = report as ReportName;

  const sp = Object.fromEntries(request.nextUrl.searchParams);
  const parsed = ReportFiltersSchema.safeParse(sp);
  if (!parsed.success) {
    return NextResponse.json({ error: "filtros_invalidos" }, { status: 400 });
  }
  const filters = parsed.data;

  const slug = sp.slug as string | undefined;
  if (!slug) {
    return NextResponse.json({ error: "slug_requerido" }, { status: 400 });
  }

  const supabase = await createClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "no_autorizado" }, { status: 401 });
  }

  const { data: t } = await supabase.rpc("tenant_by_slug", { _slug: slug });
  const tenant = t?.[0];
  if (!tenant) {
    return NextResponse.json({ error: "tenant_no_encontrado" }, { status: 404 });
  }

  const { data: m } = await supabase
    .from("memberships")
    .select("can_see_costs, is_active")
    .eq("tenant_id", tenant.id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (!m?.is_active) {
    return NextResponse.json({ error: "sin_membresia" }, { status: 403 });
  }
  if ((COST_REPORTS as readonly string[]).includes(reportName) && !m.can_see_costs) {
    return NextResponse.json({ error: "sin_permiso_costos" }, { status: 403 });
  }

  const allowed = await checkLimit(reportsLimiter, `reports:${user.id}`);
  if (!allowed) {
    return NextResponse.json({ error: "limite_excedido" }, { status: 429 });
  }

  // ── Build query ─────────────────────────────────────────────────────────────
  let query = supabase
    .from(VIEW_MAP[reportName])
    .select("*")
    .eq("tenant_id", tenant.id)
    .limit(5000);

  const { year, month, mode, direction, vendor_id, account_id, bucket, status, currency } = filters;

  // Filtros de mes/año sobre columna "mes"
  const mesReports: ReportName[] = ["embarques-por-etapa", "embudo-cotizaciones", "rentabilidad", "ventas-mensuales", "comisiones", "embarques-por-cliente", "comparativa-servicios", "prefacturas-por-estado", "cxp"];
  if (mesReports.includes(reportName)) {
    if (year) {
      query = query.gte("mes", `${year}-01-01`).lte("mes", `${year}-12-31`);
    }
    if (year && month) {
      const pad = String(month).padStart(2, "0");
      query = query.gte("mes", `${year}-${pad}-01`).lte("mes", `${year}-${pad}-31`);
    }
  }

  if (mode && !["embudo-cotizaciones", "rentabilidad", "ventas-mensuales", "comisiones", "cxc", "cxp", "prefacturas-por-estado"].includes(reportName)) {
    query = query.eq("mode", mode);
  }
  if (direction && ["embarques-por-etapa", "embarques-por-cliente", "tramites-aduaneros", "comparativa-servicios"].includes(reportName)) {
    query = query.eq("direction", direction);
  }
  if (vendor_id && ["ventas-mensuales", "comisiones"].includes(reportName)) {
    query = query.eq("vendedor_id", vendor_id);
  }
  if (account_id && ["cxc", "embarques-por-cliente"].includes(reportName)) {
    query = query.eq("account_id", account_id);
  }
  if (bucket && reportName === "cxc") {
    query = query.eq("bucket", bucket);
  }
  if (status && reportName === "prefacturas-por-estado") {
    query = query.eq("status", status);
  }
  if (currency && ["ventas-mensuales", "cxc", "cxp", "prefacturas-por-estado"].includes(reportName)) {
    query = query.eq("currency", currency);
  }

  const { data: rows, error: qErr } = await query;
  if (qErr) {
    return NextResponse.json({ error: "error_consulta" }, { status: 500 });
  }

  const list = (rows ?? []) as R[];

  // ── Log export ──────────────────────────────────────────────────────────────
  await supabase.rpc("log_report_export", {
    _tenant: tenant.id,
    _report: reportName,
    _meta: { format: filters.format, year: year ?? null, month: month ?? null, rows: list.length },
  });

  const baseName = `reporte-${reportName}-${year ?? "todos"}`;
  const format = filters.format;

  // ── Serialize ───────────────────────────────────────────────────────────────
  if (format === "xlsx") {
    const buf: Uint8Array = await buildXlsx(reportName, list, tenant.name as string);
    return new NextResponse(buf.buffer as ArrayBuffer, {
      status: 200,
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${baseName}.xlsx"`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  if (format === "xml") {
    const xml = buildXml(reportName, list);
    return new NextResponse(xml, {
      status: 200,
      headers: {
        "Content-Type": "application/xml; charset=utf-8",
        "Content-Disposition": `attachment; filename="${baseName}.xml"`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  // Default: CSV con BOM UTF-8
  const lines: string[] = [csvRow(COLS[reportName])];
  for (const r of list) {
    lines.push(csvRow(toRow(reportName, r)));
  }
  const csv = "﻿" + lines.join("\r\n");

  return new NextResponse(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${baseName}.csv"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
