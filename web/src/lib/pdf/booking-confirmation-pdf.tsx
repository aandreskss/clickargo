import "server-only";
import { Document, Page, View, Text, Image } from "@react-pdf/renderer";
import { buildStyles } from "./theme";
import type { BookingConfirmationData } from "./types";

function fmt(v: string | null | undefined): string { return v ?? "—"; }
function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("es-DO", { year: "numeric", month: "short", day: "numeric" });
}

export function BookingConfirmationPdf({ data }: { data: BookingConfirmationData }) {
  const S = buildStyles(data.template);
  const { branding, template } = data;

  return (
    <Document
      title={`Confirmación de Booking ${data.shipmentNumber}`}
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
            <Text style={S.docTitle}>CONFIRMACIÓN DE BOOKING</Text>
            <Text style={S.docNumber}>{data.shipmentNumber}</Text>
            <Text style={S.fieldLabel}>Fecha: {fmtDate(new Date().toISOString())}</Text>
          </View>
        </View>

        {/* Destinatario */}
        <View style={S.section}>
          <Text style={S.sectionLabel}>Para</Text>
          <Text style={S.fieldValueBold}>{data.clientName}</Text>
          {data.clientEmail && <Text style={S.fieldLabel}>{data.clientEmail}</Text>}
        </View>

        <View style={S.divider} />

        {/* Detalles del booking */}
        <View style={[S.section, { flexDirection: "row", flexWrap: "wrap", gap: 0 }]}>
          {[
            { label: "No. de booking",    value: data.bookingNumber },
            { label: "No. de embarque",   value: data.shipmentNumber },
            { label: "Buque / Vuelo",     value: data.vessel },
            { label: "Viaje / Vuelo No.", value: data.voyage },
            { label: "Puerto de origen (POL)", value: data.originPort },
            { label: "Puerto de destino (POD)", value: data.destPort },
            { label: "ETD (estimada)",    value: fmtDate(data.etd) },
            { label: "ETA (estimada)",    value: fmtDate(data.eta) },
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
            <Text style={S.sectionLabel}>Contenedores confirmados</Text>
            <View style={S.table}>
              <View style={S.tableHeader}>
                <Text style={[S.tableHeaderCell, { flex: 2 }]}>Tipo</Text>
                <Text style={[S.tableHeaderCell, { flex: 3 }]}>Número de contenedor</Text>
              </View>
              {data.containers.map((c, i) => (
                <View key={i} style={[S.tableRow, i % 2 === 1 ? S.tableRowAlt : {}]}>
                  <Text style={[S.tableCell, { flex: 2 }]}>{c.type}</Text>
                  <Text style={[S.tableCell, { flex: 3 }]}>{c.number ?? "Por asignar"}</Text>
                </View>
              ))}
            </View>
          </View>
        )}

        {/* Resumen de carga */}
        <View style={S.section}>
          <Text style={S.sectionLabel}>Descripción de la mercancía</Text>
          <Text style={S.fieldValue}>{fmt(data.cargoDescription)}</Text>
          <View style={[S.row2, { marginTop: 6 }]}>
            <Text style={[S.fieldLabel, { flex: 1 }]}>
              Bultos: <Text style={S.fieldValueBold}>{data.packages ?? "—"}</Text>
            </Text>
            <Text style={[S.fieldLabel, { flex: 1 }]}>
              Peso: <Text style={S.fieldValueBold}>
                {data.weightKg != null ? `${Number(data.weightKg).toLocaleString("es-DO", { maximumFractionDigits: 2 })} KG` : "—"}
              </Text>
            </Text>
          </View>
        </View>

        {template.terms_text && (
          <View style={[S.section, { marginTop: 8 }]}>
            <Text style={S.sectionLabel}>Notas y condiciones</Text>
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
