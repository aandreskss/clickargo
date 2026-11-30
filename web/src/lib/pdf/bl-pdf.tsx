import "server-only";
import { Document, Page, View, Text, Image } from "@react-pdf/renderer";
import { buildStyles } from "./theme";
import type { BlPdfData } from "./types";

function fmt(v: string | null | undefined): string {
  return v ?? "—";
}

function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("es-DO", {
    year: "numeric", month: "short", day: "numeric",
  });
}

function fmtWeight(kg: number | null | undefined): string {
  if (kg == null) return "—";
  return `${Number(kg).toLocaleString("es-DO", { maximumFractionDigits: 2 })} KG`;
}

function fmtVolume(cbm: number | null | undefined): string {
  if (cbm == null) return "—";
  return `${Number(cbm).toLocaleString("es-DO", { maximumFractionDigits: 3 })} CBM`;
}

const FREIGHT_LABELS: Record<string, string> = {
  prepaid: "Prepagado (Freight Prepaid)",
  collect: "Por cobrar (Freight Collect)",
};

export function BlPdf({ data }: { data: BlPdfData }) {
  const S = buildStyles(data.template);
  const { branding, template, isHbl } = data;
  const title = isHbl ? "HOUSE BILL OF LADING" : "BILL OF LADING";
  const isFcl = data.containers.length > 0;

  return (
    <Document
      title={`${title} ${data.blNumber}`}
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
            <Text style={S.docTitle}>{title}</Text>
            <Text style={S.docNumber}>{data.blNumber}</Text>
            {data.bookingNumber && (
              <Text style={S.fieldLabel}>Booking: {data.bookingNumber}</Text>
            )}
          </View>
        </View>

        {/* Shipper / Consignee / Notify */}
        <View style={[S.section, S.row2]}>
          <View style={S.col}>
            <Text style={S.sectionLabel}>Embarcador (Shipper)</Text>
            <Text style={S.fieldValueBold}>{fmt(data.shipperName)}</Text>
            {data.shipperAddress && <Text style={S.fieldLabel}>{data.shipperAddress}</Text>}
            {data.shipperEmail   && <Text style={S.fieldLabel}>{data.shipperEmail}</Text>}
          </View>
          <View style={S.col}>
            <Text style={S.sectionLabel}>Consignatario (Consignee)</Text>
            <Text style={S.fieldValueBold}>{fmt(data.consigneeName)}</Text>
            {data.consigneeAddress && <Text style={S.fieldLabel}>{data.consigneeAddress}</Text>}
            {data.consigneeEmail   && <Text style={S.fieldLabel}>{data.consigneeEmail}</Text>}
          </View>
        </View>

        {data.notifyPartyName && (
          <View style={S.section}>
            <Text style={S.sectionLabel}>Notificar a (Notify Party)</Text>
            <Text style={S.fieldValueBold}>{data.notifyPartyName}</Text>
            {data.notifyPartyAddress && <Text style={S.fieldLabel}>{data.notifyPartyAddress}</Text>}
          </View>
        )}

        <View style={S.divider} />

        {/* Datos del buque y ruta */}
        <View style={[S.section, { flexDirection: "row", flexWrap: "wrap", gap: 0 }]}>
          {[
            { label: "Puerto de origen (POL)", value: data.originPort },
            { label: "Puerto de destino (POD)", value: data.destPort },
            { label: "Buque / Vuelo",           value: data.vessel },
            { label: "Viaje / Vuelo No.",        value: data.voyage },
            { label: "ETD",                      value: fmtDate(data.etd) },
            { label: "ETA",                      value: fmtDate(data.eta) },
            { label: "Incoterm",                 value: data.incoterm },
            { label: "Flete",                    value: data.freightTerms ? FREIGHT_LABELS[data.freightTerms] : null },
          ].map(({ label, value }) => (
            <View key={label} style={{ width: "25%", paddingRight: 8, marginBottom: 8 }}>
              <Text style={S.fieldLabel}>{label}</Text>
              <Text style={S.fieldValue}>{fmt(value)}</Text>
            </View>
          ))}
        </View>

        <View style={S.divider} />

        {/* Contenedores (FCL) */}
        {isFcl && (
          <View style={S.section}>
            <Text style={S.sectionLabel}>Contenedores</Text>
            <View style={S.table}>
              <View style={S.tableHeader}>
                <Text style={[S.tableHeaderCell, { flex: 1.5 }]}>Tipo</Text>
                <Text style={[S.tableHeaderCell, { flex: 2 }]}>Número</Text>
                <Text style={[S.tableHeaderCell, { flex: 1.5 }]}>Precinto</Text>
                <Text style={[S.tableHeaderCell, { flex: 1, textAlign: "right" }]}>Peso</Text>
              </View>
              {data.containers.map((c, i) => (
                <View key={i} style={[S.tableRow, i % 2 === 1 ? S.tableRowAlt : {}]}>
                  <Text style={[S.tableCell, { flex: 1.5 }]}>{fmt(c.type)}</Text>
                  <Text style={[S.tableCell, { flex: 2 }]}>{fmt(c.number)}</Text>
                  <Text style={[S.tableCell, { flex: 1.5 }]}>{fmt(c.seal)}</Text>
                  <Text style={[S.tableCellRight, { flex: 1 }]}>{fmtWeight(c.weightKg)}</Text>
                </View>
              ))}
            </View>
          </View>
        )}

        {/* Descripción de la mercancía */}
        <View style={[S.section, S.row2]}>
          <View style={S.col}>
            <Text style={S.sectionLabel}>Descripción de la mercancía</Text>
            <Text style={S.fieldValue}>{fmt(data.cargoDescription)}</Text>
          </View>
          <View style={S.col}>
            <Text style={S.sectionLabel}>Resumen de carga</Text>
            <Text style={S.fieldLabel}>Bultos: <Text style={S.fieldValueBold}>{data.packages ?? "—"}</Text></Text>
            <Text style={S.fieldLabel}>Peso bruto: <Text style={S.fieldValueBold}>{fmtWeight(data.weightKg)}</Text></Text>
            <Text style={S.fieldLabel}>Volumen: <Text style={S.fieldValueBold}>{fmtVolume(data.volumeCbm)}</Text></Text>
          </View>
        </View>

        {/* Términos */}
        {template.terms_text && (
          <View style={[S.section, { marginTop: 8 }]}>
            <Text style={S.sectionLabel}>Términos y condiciones</Text>
            <Text style={S.notes}>{template.terms_text}</Text>
          </View>
        )}

        {/* Pie */}
        <View style={S.footer}>
          <Text style={S.footerText}>
            {template.footer_text || `${branding.name} · Generado con Clickargo`}
          </Text>
        </View>
      </Page>
    </Document>
  );
}
