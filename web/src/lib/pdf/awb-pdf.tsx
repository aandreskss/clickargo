import "server-only";
import { Document, Page, View, Text, Image } from "@react-pdf/renderer";
import { buildStyles } from "./theme";
import type { AwbPdfData } from "./types";

function fmt(v: string | null | undefined): string {
  return v ?? "—";
}

function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("es-DO", {
    year: "numeric", month: "short", day: "numeric",
  });
}

const FREIGHT_LABELS: Record<string, string> = {
  prepaid: "Prepagado (Freight Prepaid)",
  collect: "Por cobrar (Freight Collect)",
};

export function AwbPdf({ data }: { data: AwbPdfData }) {
  const S = buildStyles(data.template);
  const { branding, template, isHawb } = data;
  const title = isHawb ? "HOUSE AIR WAYBILL (HAWB)" : "AIR WAYBILL (AWB)";

  return (
    <Document
      title={`${title} ${data.awbNumber}`}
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
            <Text style={S.docNumber}>{data.awbNumber}</Text>
          </View>
        </View>

        {/* Shipper / Consignee */}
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
            <Text style={S.sectionLabel}>Notificar a (Also Notify)</Text>
            <Text style={S.fieldValueBold}>{data.notifyPartyName}</Text>
          </View>
        )}

        <View style={S.divider} />

        {/* Ruta aérea */}
        <View style={[S.section, { flexDirection: "row", flexWrap: "wrap", gap: 0 }]}>
          {[
            { label: "Aeropuerto de origen",  value: data.originPort },
            { label: "Aeropuerto de destino", value: data.destPort },
            { label: "Aerolínea",             value: data.airline },
            { label: "Vuelo No.",             value: data.flightNumber },
            { label: "ETD",                   value: fmtDate(data.etd) },
            { label: "ETA",                   value: fmtDate(data.eta) },
            { label: "Flete",                 value: data.freightTerms ? FREIGHT_LABELS[data.freightTerms] : null },
          ].map(({ label, value }) => (
            <View key={label} style={{ width: "33%", paddingRight: 8, marginBottom: 8 }}>
              <Text style={S.fieldLabel}>{label}</Text>
              <Text style={S.fieldValue}>{fmt(value)}</Text>
            </View>
          ))}
        </View>

        <View style={S.divider} />

        {/* Descripción y carga */}
        <View style={[S.section, S.row2]}>
          <View style={S.col}>
            <Text style={S.sectionLabel}>Descripción de la mercancía</Text>
            <Text style={S.fieldValue}>{fmt(data.cargoDescription)}</Text>
          </View>
          <View style={S.col}>
            <Text style={S.sectionLabel}>Datos de la carga</Text>
            <Text style={S.fieldLabel}>
              Bultos: <Text style={S.fieldValueBold}>{data.packages ?? "—"}</Text>
            </Text>
            <Text style={S.fieldLabel}>
              Peso bruto:{" "}
              <Text style={S.fieldValueBold}>
                {data.weightKg != null
                  ? `${Number(data.weightKg).toLocaleString("es-DO", { maximumFractionDigits: 2 })} KG`
                  : "—"}
              </Text>
            </Text>
            {data.volumeCbm != null && (
              <Text style={S.fieldLabel}>
                Volumen:{" "}
                <Text style={S.fieldValueBold}>
                  {Number(data.volumeCbm).toLocaleString("es-DO", { maximumFractionDigits: 3 })} CBM
                </Text>
              </Text>
            )}
          </View>
        </View>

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
