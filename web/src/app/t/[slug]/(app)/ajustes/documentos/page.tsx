import { createClient }  from "@/lib/supabase/server";
import { tenantFromHost } from "@/lib/tenant";
import { decode }         from "@/lib/messages";
import {
  saveDocumentTemplate,
  setCurrentVersion,
  uploadDocxTemplate,
} from "@/app/actions/document-templates";
import { PageHeader, Card, Button, Notice, Tabs, Table, Td, EmptyState, Badge } from "@/components/ui";

function ajustesTabs(slug: string) {
  return [
    { value: "empresa",        label: "Empresa",        href: `/t/${slug}/ajustes/empresa`        },
    { value: "numeracion",     label: "Numeración",     href: `/t/${slug}/ajustes/numeracion`     },
    { value: "equipo",         label: "Equipo",         href: `/t/${slug}/ajustes/equipo`         },
    { value: "cargos",         label: "Cargos",         href: `/t/${slug}/ajustes/cargos`         },
    { value: "finanzas",       label: "Finanzas",       href: `/t/${slug}/ajustes/finanzas`       },
    { value: "integracion",    label: "Integración",    href: `/t/${slug}/ajustes/integracion`    },
    { value: "plantillas",     label: "Plantillas",     href: `/t/${slug}/ajustes/plantillas`     },
    { value: "notificaciones", label: "Notificaciones", href: `/t/${slug}/ajustes/notificaciones` },
    { value: "importar",       label: "Importar",       href: `/t/${slug}/ajustes/importar`       },
    { value: "almacenes",      label: "Almacenes",      href: `/t/${slug}/ajustes/almacenes`      },
    { value: "navieras",       label: "Navieras",       href: `/t/${slug}/ajustes/navieras`       },
    { value: "documentos",     label: "Documentos",     href: `/t/${slug}/ajustes/documentos`     },
    { value: "catalogo",       label: "Catálogo",       href: `/t/${slug}/ajustes/catalogo`       },
    { value: "comercial",      label: "Comercial",      href: `/t/${slug}/ajustes/comercial`      },
  ];
}

const KIND_LABELS: Record<string, string> = {
  quote:                  "Cotización",
  arrival_notice:         "Aviso de llegada",
  pre_invoice:            "Prefactura",
  bl:                     "BL",
  hbl:                    "HBL",
  awb:                    "AWB",
  hawb:                   "HAWB",
  booking_request:        "Solicitud de booking",
  booking_confirmation:   "Confirmación de booking",
  sales_sheet:            "Sales sheet",
  shipping_instructions:  "Instrucciones de embarque",
};

const KIND_OPTIONS = Object.entries(KIND_LABELS).map(([value, label]) => ({ value, label }));

export default async function AjustesDocumentos({
  searchParams,
  params,
}: {
  searchParams: Promise<{ ok?: string; error?: string; template?: string }>;
  params:       Promise<{ slug: string }>;
}) {
  const { slug }                    = await params;
  const { ok, error, template: selectedId } = await searchParams;
  const supabase                    = await createClient();
  const tenant                      = await tenantFromHost();

  const { data: templates } = await supabase
    .from("document_templates")
    .select(`
      id, kind, name, is_default, allow_docx_upload, current_version_id,
      template_versions(id, version_number, blocks, docx_path, field_markers, created_at)
    `)
    .eq("tenant_id", tenant.id)
    .order("kind")
    .order("name");

  return (
    <div className="space-y-6">
      <PageHeader
        title="Ajustes"
        subtitle="Gestiona las plantillas de documentos y sus versiones."
      />
      <Tabs tabs={ajustesTabs(slug)} active="documentos" />
      <Notice error={decode(error)} info={decode(ok)} />

      {/* ── Nueva plantilla de documento ── */}
      <Card>
        <h2 className="mb-4 text-base font-semibold text-[var(--color-text)]">Nueva plantilla de documento</h2>
        <form action={saveDocumentTemplate} className="flex gap-3 items-end flex-wrap">
          <div className="flex-1 min-w-48">
            <label className="block mb-1 text-sm font-medium text-[var(--color-text)]">Nombre</label>
            <input name="name" required placeholder="Ej: FOR-TD-04 Instrucciones"
              className="w-full rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary)]" />
          </div>
          <div className="min-w-48">
            <label className="block mb-1 text-sm font-medium text-[var(--color-text)]">Tipo</label>
            <select name="kind" required
              className="w-full rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary)]">
              {KIND_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          </div>
          <Button type="submit">Crear plantilla</Button>
        </form>
      </Card>

      {/* ── Lista de plantillas ── */}
      {!templates || templates.length === 0 ? (
        <EmptyState
          title="Sin plantillas de documento"
          description="Crea una plantilla para empezar a versionar documentos."
        />
      ) : (
        templates.map((tpl) => {
          const versions = (tpl.template_versions ?? []) as Array<{
            id: string;
            version_number: number;
            blocks: unknown;
            docx_path: string | null;
            field_markers: string[] | null;
            created_at: string;
          }>;
          const sortedVersions = [...versions].sort((a, b) => b.version_number - a.version_number);
          const currentVersion = sortedVersions.find((v) => v.id === tpl.current_version_id);

          return (
            <Card key={tpl.id}>
              <div className="mb-4 flex items-start justify-between">
                <div>
                  <h3 className="text-base font-semibold text-[var(--color-text)]">
                    {tpl.name}
                    {tpl.is_default && (
                      <Badge color="info">Por defecto</Badge>
                    )}
                  </h3>
                  <p className="text-sm text-[var(--color-text-muted)]">
                    {KIND_LABELS[tpl.kind] ?? tpl.kind}
                    {currentVersion && ` · v${currentVersion.version_number} activa`}
                    {currentVersion?.docx_path && " · .docx"}
                  </p>
                </div>
              </div>

              {/* Subida de .docx */}
              <details className="mb-4" open={selectedId === tpl.id}>
                <summary className="cursor-pointer text-sm text-[var(--color-primary)] hover:underline">
                  Subir nueva versión (.docx)
                </summary>
                <div className="mt-3 space-y-3">
                  <p className="text-xs text-[var(--color-text-muted)]">
                    Máximo 5 MB · Solo .docx · Sin macros · Usa marcadores{" "}
                    <code className="text-xs">{`{{campo}}`}</code> en el documento
                  </p>
                  <form action={uploadDocxTemplate} encType="multipart/form-data"
                    className="flex gap-3 items-end flex-wrap">
                    <input type="hidden" name="template_id" value={tpl.id} />
                    <div className="flex-1 min-w-48">
                      <label className="block mb-1 text-sm font-medium text-[var(--color-text)]">
                        Archivo .docx
                      </label>
                      <input
                        type="file"
                        name="docx_file"
                        accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                        required
                        className="w-full text-sm text-[var(--color-text)] file:mr-3 file:rounded file:border-0 file:bg-[var(--color-primary)] file:px-3 file:py-1 file:text-sm file:text-white file:cursor-pointer"
                      />
                    </div>
                    <Button type="submit" variant="secondary">Subir y procesar</Button>
                  </form>
                </div>
              </details>

              {/* Historial de versiones */}
              {sortedVersions.length > 0 && (
                <div>
                  <h4 className="mb-2 text-sm font-medium text-[var(--color-text)]">Historial de versiones</h4>
                  <Table cols={["Versión", "Tipo", "Marcadores", "Fecha", ""]}>
                    {sortedVersions.map((v) => (
                      <tr key={v.id}>
                        <Td>
                          v{v.version_number}
                          {v.id === tpl.current_version_id && (
                            <span className="ml-2 rounded bg-green-100 px-1.5 py-0.5 text-xs text-green-700">
                              Activa
                            </span>
                          )}
                        </Td>
                        <Td>{v.docx_path ? ".docx" : "Bloques"}</Td>
                        <Td>
                          {v.field_markers && v.field_markers.length > 0
                            ? v.field_markers.map((m) => `{{${m}}}`).join(", ")
                            : "—"}
                        </Td>
                        <Td>{new Date(v.created_at).toLocaleDateString("es-DO")}</Td>
                        <Td>
                          {v.id !== tpl.current_version_id && (
                            <form action={setCurrentVersion}>
                              <input type="hidden" name="template_id" value={tpl.id} />
                              <input type="hidden" name="version_id"  value={v.id} />
                              <button type="submit" className="text-xs text-[var(--color-primary)] hover:underline">
                                Activar
                              </button>
                            </form>
                          )}
                        </Td>
                      </tr>
                    ))}
                  </Table>
                </div>
              )}
            </Card>
          );
        })
      )}
    </div>
  );
}
