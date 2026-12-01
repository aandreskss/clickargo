import { NextRequest, NextResponse } from "next/server";
import Docxtemplater from "docxtemplater";
import PizZip       from "pizzip";
import { createClient }      from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { tenantFromHost }    from "@/lib/tenant";

const UUID_RE = /^[0-9a-f-]{36}$/i;

// ── Helpers de escape para contenido del documento ───────────────────────────

function safeText(value: unknown): string {
  const str = value == null ? "" : String(value);
  // Escapa caracteres que podrían ser peligrosos en contexto de documentos
  return str.replace(/[<>&"]/g, (c) => ({
    "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;",
  }[c] ?? c));
}

// ── Cargar datos del embarque para llenar la plantilla ───────────────────────

async function loadShipmentData(
  supabase: Awaited<ReturnType<typeof createClient>>,
  shipmentId: string,
  tenantId: string,
) {
  const [{ data: ship }, { data: charges }] = await Promise.all([
    supabase
      .from("shipments")
      .select(`
        id, number, service_type, status, exchange_rate,
        pol, pod, etd, eta, commodity_description, gross_weight_kg,
        accounts!shipments_account_id_fkey(name, tax_id, address),
        masters(mbl_number, carrier_name)
      `)
      .eq("id", shipmentId)
      .eq("tenant_id", tenantId)
      .maybeSingle(),
    supabase
      .from("shipment_charges")
      .select("description, quantity, unit_price, currency, tax_rate")
      .eq("shipment_id", shipmentId),
  ]);

  if (!ship) return null;

  const account = (ship.accounts as unknown as { name: string; tax_id?: string; address?: string } | null);
  const master  = Array.isArray(ship.masters)
    ? (ship.masters[0] as { mbl_number?: string; carrier_name?: string } | undefined)
    : (ship.masters as { mbl_number?: string; carrier_name?: string } | null | undefined);

  return {
    numero_embarque:   safeText(ship.number),
    tipo_servicio:     safeText(ship.service_type),
    estado:            safeText(ship.status),
    tasa_cambio:       safeText(ship.exchange_rate ?? 1),
    puerto_origen:     safeText(ship.pol),
    puerto_destino:    safeText(ship.pod),
    fecha_salida:      safeText(ship.etd),
    fecha_llegada:     safeText(ship.eta),
    descripcion_carga: safeText(ship.commodity_description),
    peso_bruto_kg:     safeText(ship.gross_weight_kg),
    cliente:           safeText(account?.name),
    rfc_cliente:       safeText(account?.tax_id),
    direccion_cliente: safeText(account?.address),
    numero_mbl:        safeText(master?.mbl_number),
    naviera:           safeText(master?.carrier_name),
    cargos: (charges ?? []).map((c) => ({
      descripcion:  safeText(c.description),
      cantidad:     safeText(c.quantity),
      precio:       safeText(c.unit_price),
      moneda:       safeText(c.currency),
      impuesto:     safeText(c.tax_rate),
      total:        safeText(Number(c.quantity) * Number(c.unit_price)),
    })),
  };
}

// ── GET — genera el documento desde la versión de plantilla ──────────────────

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ versionId: string }> },
) {
  const { versionId } = await params;
  if (!UUID_RE.test(versionId)) {
    return NextResponse.json({ error: "id inválido" }, { status: 400 });
  }

  const tenant = await tenantFromHost();
  if (!tenant) return NextResponse.json({ error: "tenant no encontrado" }, { status: 403 });

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "no autenticado" }, { status: 401 });

  // Verificar membresía
  const { data: membership } = await supabase
    .from("memberships")
    .select("role")
    .eq("tenant_id", tenant.id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (!membership) return NextResponse.json({ error: "sin permiso" }, { status: 403 });

  // Cargar template_version
  const { data: version } = await supabase
    .from("template_versions")
    .select("id, template_id, version_number, blocks, docx_path, field_markers, document_templates(kind, name)")
    .eq("id", versionId)
    .eq("tenant_id", tenant.id)
    .maybeSingle();

  if (!version) return NextResponse.json({ error: "versión no encontrada" }, { status: 404 });

  const shipmentId = req.nextUrl.searchParams.get("shipment_id") ?? "";
  const inline     = req.nextUrl.searchParams.get("inline") === "1";

  const templateInfo = Array.isArray(version.document_templates)
    ? (version.document_templates[0] as { kind: string; name: string } | undefined)
    : (version.document_templates as { kind: string; name: string } | null | undefined);
  const docName = templateInfo?.name ?? "documento";

  // ── Ruta A: .docx template con docxtemplater ─────────────────────────────
  if (version.docx_path) {
    const admin = createAdminClient();
    const { data: fileData, error: dlErr } = await admin.storage
      .from("document-templates")
      .download(version.docx_path);

    if (dlErr || !fileData) {
      return NextResponse.json({ error: "archivo no encontrado" }, { status: 404 });
    }

    const arrayBuffer = await fileData.arrayBuffer();
    const zip         = new PizZip(Buffer.from(arrayBuffer));

    let data: Record<string, unknown> = {};
    if (shipmentId && UUID_RE.test(shipmentId)) {
      const shipData = await loadShipmentData(supabase, shipmentId, tenant.id);
      if (shipData) data = shipData as Record<string, unknown>;
    }

    let outputBuffer: Uint8Array;
    try {
      const doc = new Docxtemplater(zip, {
        paragraphLoop: true,
        linebreaks:    true,
        // Error handler: reporta campos no encontrados sin lanzar excepción
        errorLogging:  false,
      });
      doc.setData(data);
      doc.render();
      outputBuffer = doc.getZip().generate({ type: "uint8array" });
    } catch {
      return NextResponse.json({ error: "error al procesar la plantilla" }, { status: 500 });
    }

    await supabase.rpc("log_report_export", {
      _tenant: tenant.id,
      _report: "plantilla_docx",
      _format: "docx",
    });

    const disposition = inline
      ? `inline; filename="${docName}-v${version.version_number}.docx"`
      : `attachment; filename="${docName}-v${version.version_number}.docx"`;

    return new NextResponse(Buffer.from(outputBuffer), {
      headers: {
        "Content-Type":        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "Content-Disposition": disposition,
        "Cache-Control":       "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  // ── Ruta B: bloques JSONB → respuesta JSON (el cliente puede renderizar) ──
  // La generación de PDF a partir de bloques requiere react-pdf y un componente
  // específico por tipo de documento. Para M3, se devuelve el JSON de bloques
  // para que el preview del editor los muestre directamente.
  return NextResponse.json({
    version_id:     version.id,
    version_number: version.version_number,
    blocks:         version.blocks,
    field_markers:  version.field_markers,
  });
}
