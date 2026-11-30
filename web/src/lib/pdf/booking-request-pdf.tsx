import "server-only";
import { Document, Page, View, Text, Image } from "@react-pdf/renderer";
import { buildStyles } from "./theme";
import type { BookingRequestData } from "./types";

function fmt(v: string | null | undefined): string { return v ?? "—"; }
function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("es-DO", { year: "numeric", month: "short", day: "numeric" });
}
function fmtNum(n: number | null | undefined): string {
  if (n == null) return "—";
  return n.toLocaleString("es-DO", { maximumFractionDigits: 3 });
}

const MODE_LABELS: Record<string, string> = {
  ocean: "Marítimo",
  air:   "Aéreo",
};

export function BookingRequestPdf({ data }: { data: BookingRequestData }) {
  const S = buildStyles(data.template);
  const { branding, template } = data;

  return (
    <Document
      title={`Solicitud de Booking ${data.shipmentNumber}`}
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
            <Text style={S.docTitle}>SOLICITUD DE BOOKING</Text>
            <Text style={S.docNumber}>{data.shipmentNumber}</Text>
            <Text style={S.fieldLabel}>Fecha: {fmtDate(new Date().toISOString())}</Text>
          </View>
        </View>

        {/* Destinatario y referencia */}
        <View style={[S.section, S.row2]}>
          <View style={S.col}>
            <Text style={S.sectionLabel}>Para (Naviera / Aerolínea)</Text>
            <Text style={S.fieldValueBold}>{fmt(data.carrierName)}</Text>
          </View>
          <View style={S.col}>
            <Text style={S.sectionLabel}>De (Agente de carga)</Text>
            <Text style={S.fieldValueBold}>{branding.name}</Text>
            {branding.contact_email && <Text style={S.fieldLabel}>{branding.contact_email}</Text>}
          </View>
        </View>

        <View style={S.divider} />

        {/* Detalles del booking */}
        <View style={[S.section, { flexDirection: "row", flexWrap: "wrap", gap: 0 }]}>
          {[
            { label: "No. de embarque",   value: data.shipmentNumber },
            { label: "No. de booking",    value: data.bookingNumber },
            { label: "Modalidad",         value: MODE_LABELS[data.mode] ?? data.mode },
            { label: "Puerto de origen",  value: data.originPort },
            { label: "Puerto de destino", value: data.destPort },
            { label: "ETD (estimada)",    value: fmtDate(data.etd) },
          ].map(({ label, value }) => (
            <View key={label} style={{ width: "33%", paddingRight: 8, marginBottom: 8 }}>
              <Text style={S.fieldLabel}>{label}</Text>
              <Text style={S.fieldValue}>{fmt(value)}</Text>
            </View>
          ))}
        </View>

        <View style={S.divider} />

        {/* Contenedores (si marítimo FCL) */}
        {data.containers.length > 0 && (
          <View style={S.section}>
            <Text style={S.sectionLabel}>Equipos solicitados</Text>
            <View style={S.table}>
              <View style={S.tableHeader}>
                <Text style={[S.tableHeaderCell, { flex: 3 }]}>Tipo de contenedor</Text>
                <Text style={[S.tableHeaderCell, { flex: 1, textAlign: "right" }]}>Cantidad</Text>
              </View>
              {data.containers.map((c, i) => (
                <View key={i} style={[S.tableRow, i % 2 === 1 ? S.tableRowAlt : {}]}>
                  <Text style={[S.tableCell, { flex: 3 }]}>{c.type}</Text>
                  <Text style={[S.tableCellRight, { flex: 1 }]}>{c.quantity}</Text>
                </View>
              ))}
            </View>
          </View>
        )}

        {/* Descripción de carga */}
        <View style={[S.section, S.row2]}>
          <View style={S.col}>
            <Text style={S.sectionLabel}>Descripción de la mercancía</Text>
            <Text style={S.fieldValue}>{fmt(data.cargoDescription)}</Text>
          </View>
          <View style={S.col}>
            <Text style={S.sectionLabel}>Totales de carga</Text>
            <Text style={S.fieldLabel}>Bultos: <Text style={S.fieldValueBold}>{data.packages ?? "—"}</Text></Text>
            <Text style={S.fieldLabel}>
              Peso: <Text style={S.fieldValueBold}>{data.weightKg != null ? `${fmtNum(data.weightKg)} KG` : "—"}</Text>
            </Text>
            <Text style={S.fieldLabel}>
              Volumen: <Text style={S.fieldValueBold}>{data.volumeCbm != null ? `${fmtNum(data.volumeCbm)} CBM` : "—"}</Text>
            </Text>
          </View>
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
