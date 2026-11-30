import "server-only";
import React from "react";
import { Page, Text, View, Document, Image } from "@react-pdf/renderer";
import type { Style } from "@react-pdf/types";
import { buildStyles } from "./theme";
import type { PdfTemplate } from "./types";
import { round2 } from "@/lib/cost-sheet-math";

export interface CostSheetPdfData {
  tenant:    { name: string; tax_id?: string | null; logo_url?: string | null };
  template:  PdfTemplate;
  shipment:  {
    number: string;
    account_name: string;
    service_type: string;
    exchange_rate?: number | null;
  };
  saleLines:    { description: string; qty: number; unit_price: number; currency: string; tax_rate: number }[];
  expenseLines: { description: string; qty: number; unit_cost: number; currency: string; line_type: string; payment_status: string }[];
  reimbursables?: { reimbursable_type: string; description: string; amount: number; currency: string }[];
  profit: { sale_usd: number; cost_usd: number; profit_usd: number; margin_pct: number | null };
  status: string;
  closed_at?: string | null;
}

function fmt(n: number, cur = "USD"): string {
  return new Intl.NumberFormat("es-DO", { style: "currency", currency: cur, minimumFractionDigits: 2 }).format(n);
}

export function CostSheetPdf({ data }: { data: CostSheetPdfData }) {
  const S = buildStyles(data.template);

  const tableRowStyle = (i: number): Style[] =>
    i % 2 === 0 ? [S.tableRow] : [S.tableRow, S.tableRowAlt];

  return (
    <Document>
      <Page size="A4" style={S.page}>
        {/* Marca de agua BORRADOR si es draft */}
        {data.status === "draft" && (
          <Text style={S.watermark}>BORRADOR</Text>
        )}

        {/* Encabezado */}
        <View style={S.header}>
          {data.tenant.logo_url && (
            <Image src={data.tenant.logo_url} style={S.logo} />
          )}
          <View style={S.tenantInfo}>
            <Text style={S.tenantName}>{data.tenant.name}</Text>
            {data.tenant.tax_id && <Text style={S.tenantMeta}>{data.tenant.tax_id}</Text>}
            <Text style={S.tenantMeta}>USO INTERNO — CONFIDENCIAL</Text>
          </View>
          <View>
            <Text style={S.docTitle}>Hoja de Costos</Text>
            <Text style={S.docNumber}>{data.shipment.number}</Text>
            {data.closed_at && (
              <Text style={S.fieldLabel}>Cerrada: {data.closed_at.slice(0, 10)}</Text>
            )}
          </View>
        </View>

        {/* Info del embarque */}
        <View style={[S.section, S.row2]}>
          <View style={S.col}>
            <Text style={S.fieldLabel}>Cliente</Text>
            <Text style={S.fieldValue}>{data.shipment.account_name}</Text>
          </View>
          <View style={S.col}>
            <Text style={S.fieldLabel}>Servicio</Text>
            <Text style={S.fieldValue}>{data.shipment.service_type}</Text>
          </View>
          {data.shipment.exchange_rate && (
            <View style={S.col}>
              <Text style={S.fieldLabel}>Tasa DOP/USD</Text>
              <Text style={S.fieldValue}>{data.shipment.exchange_rate}</Text>
            </View>
          )}
        </View>

        {/* Tabla de venta */}
        <View style={S.section}>
          <Text style={S.sectionLabel}>Cargos al cliente (venta)</Text>
          <View style={S.table}>
            <View style={S.tableHeader}>
              <Text style={[S.tableHeaderCell, { flex: 3 }]}>Descripción</Text>
              <Text style={[S.tableHeaderCell, { flex: 1, textAlign: "center" }]}>Cant.</Text>
              <Text style={[S.tableHeaderCell, { flex: 1.5, textAlign: "right" }]}>Precio unit.</Text>
              <Text style={[S.tableHeaderCell, { flex: 1, textAlign: "center" }]}>Mon.</Text>
              <Text style={[S.tableHeaderCell, { flex: 1.5, textAlign: "right" }]}>Total</Text>
            </View>
            {data.saleLines.map((l, i) => (
              <View key={i} style={tableRowStyle(i)}>
                <Text style={[S.tableCell, { flex: 3 }]}>{l.description}</Text>
                <Text style={[S.tableCell, { flex: 1, textAlign: "center" }]}>{l.qty}</Text>
                <Text style={[S.tableCellRight, { flex: 1.5 }]}>{fmt(l.unit_price, l.currency)}</Text>
                <Text style={[S.tableCell, { flex: 1, textAlign: "center" }]}>{l.currency}</Text>
                <Text style={[S.tableCellRight, { flex: 1.5 }]}>{fmt(round2(l.qty * l.unit_price), l.currency)}</Text>
              </View>
            ))}
          </View>
        </View>

        {/* Tabla de costos */}
        <View style={S.section}>
          <Text style={S.sectionLabel}>Gastos operativos (costos)</Text>
          <View style={S.table}>
            <View style={S.tableHeader}>
              <Text style={[S.tableHeaderCell, { flex: 3 }]}>Descripción</Text>
              <Text style={[S.tableHeaderCell, { flex: 1.2, textAlign: "right" }]}>Monto</Text>
              <Text style={[S.tableHeaderCell, { flex: 1, textAlign: "center" }]}>Mon.</Text>
              <Text style={[S.tableHeaderCell, { flex: 1.2, textAlign: "center" }]}>Pago</Text>
            </View>
            {data.expenseLines.map((l, i) => (
              <View key={i} style={tableRowStyle(i)}>
                <Text style={[S.tableCell, { flex: 3 }]}>{l.description}</Text>
                <Text style={[S.tableCellRight, { flex: 1.2 }]}>{fmt(round2(l.qty * l.unit_cost), l.currency)}</Text>
                <Text style={[S.tableCell, { flex: 1, textAlign: "center" }]}>{l.currency}</Text>
                <Text style={[S.tableCell, { flex: 1.2, textAlign: "center", color: l.payment_status === "paid" ? "#16a34a" : "#6b7280" }]}>
                  {l.payment_status === "paid" ? "Pagado" : "Pendiente"}
                </Text>
              </View>
            ))}
          </View>
        </View>

        {/* Resumen de ganancia */}
        <View style={{ alignSelf: "flex-end", width: 200, marginBottom: 16 }}>
          <View style={S.totalRow}>
            <Text style={S.totalLabel}>Venta total (USD)</Text>
            <Text style={S.totalValue}>{fmt(data.profit.sale_usd)}</Text>
          </View>
          <View style={S.totalRow}>
            <Text style={S.totalLabel}>Costo total (USD)</Text>
            <Text style={S.totalValue}>{fmt(data.profit.cost_usd)}</Text>
          </View>
          <View style={S.totalBold}>
            <Text style={S.totalLabelBold}>Ganancia (USD)</Text>
            <Text style={[S.totalValueBold, { color: data.profit.profit_usd >= 0 ? "#16a34a" : "#ef4444" }]}>
              {fmt(data.profit.profit_usd)}
            </Text>
          </View>
          {data.profit.margin_pct != null && (
            <View style={S.totalRow}>
              <Text style={S.totalLabel}>Margen</Text>
              <Text style={S.totalValue}>{data.profit.margin_pct}%</Text>
            </View>
          )}
        </View>

        {/* Reembolsables */}
        {data.reimbursables && data.reimbursables.length > 0 && (
          <View style={S.section}>
            <Text style={S.sectionLabel}>Reembolsables (fuera del P&amp;L)</Text>
            <View style={S.table}>
              <View style={S.tableHeader}>
                <Text style={[S.tableHeaderCell, { flex: 2 }]}>Tipo</Text>
                <Text style={[S.tableHeaderCell, { flex: 3 }]}>Descripción</Text>
                <Text style={[S.tableHeaderCell, { flex: 1.5, textAlign: "right" }]}>Monto</Text>
              </View>
              {data.reimbursables.map((r, i) => (
                <View key={i} style={tableRowStyle(i)}>
                  <Text style={[S.tableCell, { flex: 2 }]}>
                    {r.reimbursable_type === "deposit_received" ? "Depósito recibido" : "Pago en nombre del cliente"}
                  </Text>
                  <Text style={[S.tableCell, { flex: 3 }]}>{r.description}</Text>
                  <Text style={[S.tableCellRight, { flex: 1.5 }]}>{fmt(r.amount, r.currency)}</Text>
                </View>
              ))}
            </View>
          </View>
        )}

        {/* Pie */}
        <View style={S.footer} fixed>
          <Text style={S.footerText}>
            {data.tenant.name} · Documento interno confidencial · No para distribución al cliente
          </Text>
          <Text style={S.footerDisclaimer}>
            USO INTERNO — CONFIDENCIAL
          </Text>
        </View>
      </Page>
    </Document>
  );
}
