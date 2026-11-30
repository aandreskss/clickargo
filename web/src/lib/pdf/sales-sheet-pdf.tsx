import "server-only";
import { Document, Page, View, Text, Image } from "@react-pdf/renderer";
import { buildStyles } from "./theme";
import { calcLineTotal } from "@/lib/money";
import type { SalesSheetData } from "./types";

function fmtMoney(n: number, currency: string): string {
  return new Intl.NumberFormat("es-DO", { style: "currency", currency }).format(n);
}
function fmt(v: string | null | undefined): string { return v ?? "—"; }
function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("es-DO", { year: "numeric", month: "short", day: "numeric" });
}

const MODE_LABELS: Record<string, string> = {
  ocean: "Marítimo", air: "Aéreo",
};
const DIR_LABELS: Record<string, string> = {
  import: "Importación", export: "Exportación",
};

export function SalesSheetPdf({ data }: { data: SalesSheetData }) {
  const S = buildStyles(data.template);
  const { branding, template } = data;

  return (
    <Document
      title={`Sales Sheet / Cotización ${data.shipmentNumber}`}
      author={branding.name}
      creator="Clickargo SaaS"
    >
      <Page size="A4" style={S.page}>
        {/* Encabezado */}
        <View style={S.header}>
          {template.show_logo && branding.logo_base64 && (
            <Image style={S.logo} src={branding.logo_base64} />
          )}
          <View style={S.tenantInfo}>
            <Text style={S.tenantName}>{branding.name}</Text>
            {branding.tax_id    && <Text style={S.tenantMeta}>RNC: {branding.tax_id}</Text>}
            {branding.address   && <Text style={S.tenantMeta}>{branding.address}</Text>}
            {branding.contact_email && <Text style={S.tenantMeta}>{branding.contact_email}</Text>}
          </View>
          <View>
            <Text style={S.docTitle}>SALES SHEET</Text>
            <Text style={S.docNumber}>{data.shipmentNumber}</Text>
            <Text style={S.fieldLabel}>Fecha: {fmtDate(new Date().toISOString())}</Text>
          </View>
        </View>

        {/* Cliente y servicio */}
        <View style={[S.section, S.row2]}>
          <View style={S.col}>
            <Text style={S.sectionLabel}>Cliente</Text>
            <Text style={S.fieldValueBold}>{data.clientName}</Text>
          </View>
          <View style={S.col}>
            <Text style={S.sectionLabel}>Servicio</Text>
            <Text style={S.fieldValue}>
              {[MODE_LABELS[data.mode], DIR_LABELS[data.direction]].filter(Boolean).join(" / ")}
            </Text>
            <Text style={S.fieldLabel}>
              {[data.originPort, data.destPort].filter(Boolean).join(" → ")}
            </Text>
            {data.incoterm && <Text style={S.fieldLabel}>Incoterm: {data.incoterm}</Text>}
          </View>
        </View>

        {(data.vessel || data.etd || data.eta) && (
          <View style={[S.section, { flexDirection: "row", flexWrap: "wrap", gap: 0 }]}>
            {data.vessel && (
              <View style={{ width: "40%", paddingRight: 8, marginBottom: 6 }}>
                <Text style={S.fieldLabel}>Buque / Vuelo</Text>
                <Text style={S.fieldValue}>{data.vessel}</Text>
              </View>
            )}
            {data.etd && (
              <View style={{ width: "30%", paddingRight: 8, marginBottom: 6 }}>
                <Text style={S.fieldLabel}>ETD</Text>
                <Text style={S.fieldValue}>{fmtDate(data.etd)}</Text>
              </View>
            )}
            {data.eta && (
              <View style={{ width: "30%", paddingRight: 8, marginBottom: 6 }}>
                <Text style={S.fieldLabel}>ETA</Text>
                <Text style={S.fieldValue}>{fmtDate(data.eta)}</Text>
              </View>
            )}
          </View>
        )}

        <View style={S.divider} />

        {/* Tabla de cargos */}
        <Text style={S.sectionLabel}>Cargos y servicios</Text>
        <View style={S.table}>
          <View style={S.tableHeader}>
            <Text style={[S.tableHeaderCell, S.colDesc]}>Descripción</Text>
            <Text style={[S.tableHeaderCell, S.colNum, { textAlign: "right" }]}>Cant.</Text>
            <Text style={[S.tableHeaderCell, S.colMoney, { textAlign: "right" }]}>Precio</Text>
            <Text style={[S.tableHeaderCell, S.colMoney, { textAlign: "right" }]}>ITBIS</Text>
            <Text style={[S.tableHeaderCell, S.colMoney, { textAlign: "right" }]}>Total</Text>
          </View>
          {data.lines.map((line, i) => {
            const { subtotal, tax, total } = calcLineTotal(line.quantity, line.unitPrice, line.taxRate);
            return (
              <View key={i} style={[S.tableRow, i % 2 === 1 ? S.tableRowAlt : {}]}>
                <Text style={[S.tableCell, S.colDesc]}>{line.description}</Text>
                <Text style={[S.tableCellRight, S.colNum]}>
                  {line.quantity.toLocaleString("es-DO")}
                </Text>
                <Text style={[S.tableCellRight, S.colMoney]}>
                  {fmtMoney(line.unitPrice, line.currency)}
                </Text>
                <Text style={[S.tableCellMuted, S.colMoney]}>
                  {line.taxRate > 0 ? fmtMoney(tax, line.currency) : "—"}
                </Text>
                <Text style={[S.tableCellRight, S.colMoney]}>
                  {fmtMoney(total, line.currency)}
                </Text>
              </View>
            );
          })}
        </View>

        {/* Totales — usan los valores pre-calculados en servidor con calcGroupTotals() */}
        <View style={S.totalsBox}>
          <View style={S.totalRow}>
            <Text style={S.totalLabel}>Subtotal</Text>
            <Text style={S.totalValue}>{fmtMoney(data.subtotal, data.currency)}</Text>
          </View>
          <View style={S.totalRow}>
            <Text style={S.totalLabel}>ITBIS (18%)</Text>
            <Text style={S.totalValue}>{fmtMoney(data.tax, data.currency)}</Text>
          </View>
          <View style={S.totalBold}>
            <Text style={S.totalLabelBold}>Total</Text>
            <Text style={S.totalValueBold}>{fmtMoney(data.total, data.currency)}</Text>
          </View>
        </View>

        {data.notes && (
          <View style={[S.section, { marginTop: 16 }]}>
            <Text style={S.sectionLabel}>Notas</Text>
            <Text style={S.notes}>{data.notes}</Text>
          </View>
        )}

        {template.terms_text && (
          <View style={[S.section, { marginTop: 8 }]}>
            <Text style={S.sectionLabel}>Términos y condiciones</Text>
            <Text style={S.notes}>{template.terms_text}</Text>
          </View>
        )}

        <View style={S.footer}>
          <Text style={S.footerText}>
            {template.footer_text || `${branding.name} · Generado con Clickargo`}
          </Text>
        </View>
      </Page>
    </Document>
  );
}
