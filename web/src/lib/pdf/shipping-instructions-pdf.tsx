import "server-only";
import { Document, Page, View, Text, Image } from "@react-pdf/renderer";
import { buildStyles } from "./theme";
import type { ShippingInstructionsData } from "./types";

function fmt(v: string | null | undefined): string { return v ?? "—"; }
function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("es-DO", { year: "numeric", month: "short", day: "numeric" });
}

const FREIGHT_LABELS: Record<string, string> = {
  prepaid: "Prepagado (Freight Prepaid)",
  collect: "Por cobrar (Freight Collect)",
};

export function ShippingInstructionsPdf({ data }: { data: ShippingInstructionsData }) {
  const S = buildStyles(data.template);
  const { branding, template } = data;

  return (
    <Document
      title={`Instrucciones de Embarque ${data.shipmentNumber}`}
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
            <Text style={S.docTitle}>INSTRUCCIONES DE EMBARQUE</Text>
            <Text style={S.docNumber}>{data.shipmentNumber}</Text>
            <Text style={S.fieldLabel}>Fecha: {fmtDate(new Date().toISOString())}</Text>
          </View>
        </View>

        {/* Shipper / Consignee / Notify */}
        <View style={[S.section, S.row2]}>
          <View style={S.col}>
            <Text style={S.sectionLabel}>Embarcador (Shipper)</Text>
            <Text style={S.fieldValueBold}>{fmt(data.shipperName)}</Text>
            {data.shipperAddress && <Text style={S.fieldLabel}>{data.shipperAddress}</Text>}
          </View>
          <View style={S.col}>
            <Text style={S.sectionLabel}>Consignatario (Consignee)</Text>
            <Text style={S.fieldValueBold}>{fmt(data.consigneeName)}</Text>
            {data.consigneeAddress && <Text style={S.fieldLabel}>{data.consigneeAddress}</Text>}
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
            { label: "No. de embarque",   value: data.shipmentNumber },
            { label: "No. de BL",         value: data.blNumber },
            { label: "No. de booking",    value: data.bookingNumber },
            { label: "Buque / Vuelo",     value: data.vessel },
            { label: "Viaje No.",         value: data.voyage },
            { label: "Puerto de origen (POL)", value: data.originPort },
            { label: "Puerto de destino (POD)", value: data.destPort },
            { label: "ETD",               value: fmtDate(data.etd) },
            { label: "Incoterm",          value: data.incoterm },
            { label: "Flete",             value: data.freightTerms ? FREIGHT_LABELS[data.freightTerms] : null },
          ].map(({ label, value }) => (
            <View key={label} style={{ width: "25%", paddingRight: 8, marginBottom: 8 }}>
              <Text style={S.fieldLabel}>{label}</Text>
              <Text style={S.fieldValue}>{fmt(value)}</Text>
            </View>
          ))}
        </View>

        <View style={S.divider} />

        {/* Contenedores */}
        {data.containers.length > 0 && (
          <View style={S.section}>
            <Text style={S.sectionLabel}>Contenedores</Text>
            <View style={S.table}>
              <View style={S.tableHeader}>
                <Text style={[S.tableHeaderCell, { flex: 1.5 }]}>Tipo</Text>
                <Text style={[S.tableHeaderCell, { flex: 2 }]}>Número</Text>
                <Text style={[S.tableHeaderCell, { flex: 1.5 }]}>Precinto</Text>
              </View>
              {data.containers.map((c, i) => (
                <View key={i} style={[S.tableRow, i % 2 === 1 ? S.tableRowAlt : {}]}>
                  <Text style={[S.tableCell, { flex: 1.5 }]}>{fmt(c.type)}</Text>
                  <Text style={[S.tableCell, { flex: 2 }]}>{fmt(c.number)}</Text>
                  <Text style={[S.tableCell, { flex: 1.5 }]}>{fmt(c.seal)}</Text>
                </View>
              ))}
            </View>
          </View>
        )}

        {/* Descripción de mercancía */}
        <View style={[S.section, S.row2]}>
          <View style={S.col}>
            <Text style={S.sectionLabel}>Descripción de la mercancía</Text>
            <Text style={S.fieldValue}>{fmt(data.cargoDescription)}</Text>
          </View>
          <View style={S.col}>
            <Text style={S.sectionLabel}>Marcas y números</Text>
            <Text style={S.fieldValue}>{fmt(data.marksAndNumbers)}</Text>
          </View>
        </View>

        <View style={[S.section, { flexDirection: "row", flexWrap: "wrap", gap: 0 }]}>
          {[
            { label: "Bultos",   value: data.packages?.toString() },
            { label: "Peso (KG)", value: data.weightKg != null ? Number(data.weightKg).toLocaleString("es-DO", { maximumFractionDigits: 2 }) : null },
            { label: "Volumen (CBM)", value: data.volumeCbm != null ? Number(data.volumeCbm).toLocaleString("es-DO", { maximumFractionDigits: 3 }) : null },
          ].map(({ label, value }) => (
            <View key={label} style={{ width: "33%", paddingRight: 8, marginBottom: 8 }}>
              <Text style={S.fieldLabel}>{label}</Text>
              <Text style={S.fieldValue}>{fmt(value)}</Text>
            </View>
          ))}
        </View>

        {data.specialInstructions && (
          <View style={[S.section, { marginTop: 8 }]}>
            <Text style={S.sectionLabel}>Instrucciones especiales</Text>
            <Text style={S.notes}>{data.specialInstructions}</Text>
          </View>
        )}

        {template.terms_text && (
          <View style={[S.section, { marginTop: 8 }]}>
            <Text style={S.sectionLabel}>Notas</Text>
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
