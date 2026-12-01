import { createClient } from "@/lib/supabase/server";
import { tenantFromHost } from "@/lib/tenant";
import { decode } from "@/lib/messages";
import { uploadCsv } from "@/app/actions/import";
import { uploadLinbisBackup } from "@/app/actions/import-linbis";
import { PageHeader, Card, Button, Notice, Stepper, Tabs } from "@/components/ui";
import { tenantBase } from "@/lib/tenant-url";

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

const WIZARD_STEPS = [
  { label: "Archivo" },
  { label: "Columnas" },
  { label: "Preview" },
  { label: "Confirmar" },
  { label: "Resultado" },
];

export default async function ImportarPage({
  searchParams,
  params,
}: {
  searchParams: Promise<{ ok?: string; error?: string }>;
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const sp      = await searchParams;
  const supabase = await createClient();
  const tenant  = await tenantFromHost();
  const base = await tenantBase();

  // Últimos 5 lotes del tenant para mostrar historial
  const { data: batches } = await supabase
    .from("import_batches")
    .select("id, group_id, entity, file_name, status, row_count, created_count, skipped_count, error_count, created_at")
    .eq("tenant_id", tenant.id)
    .order("created_at", { ascending: false })
    .limit(5);

  const statusLabel: Record<string, string> = {
    previewed: "Pendiente",
    imported:  "Importado",
    reverted:  "Revertido",
    failed:    "Error",
  };
  const entityLabel: Record<string, string> = {
    accounts:  "Cuentas",
    masters:   "Masters",
    quote_lines: "Líneas de cotización",
    shipment_charges: "Cargos de embarque",
    quotes:    "Cotizaciones",
    shipments: "Embarques",
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Ajustes" />
      <Tabs tabs={ajustesTabs(slug)} active="importar" />
      <Notice error={decode(sp.error)} info={decode(sp.ok)} />

      <Card>
        <h2 className="mb-1 text-base font-semibold text-[var(--color-text)]">
          Respaldo completo de Linbis (recomendado)
        </h2>
        <p className="mb-4 text-sm text-[var(--color-text-muted)]">
          Importa en un solo paso cuentas, masters, cotizaciones y embarques con sus cargos y relaciones
          (cliente, embarcador, consignatario, naviera, master y cotización de origen). Genera el
          archivo con <code>scripts/linbis/extraer-linbis.js</code> desde la consola de Linbis; el
          extractor solo lee, no modifica nada en Linbis.
        </p>
        <form action={uploadLinbisBackup} className="flex flex-wrap items-end gap-4">
          <input
            name="file"
            type="file"
            accept=".json,application/json"
            required
            className="block flex-1 text-sm text-[var(--color-text-muted)] file:mr-3 file:rounded-[var(--radius)] file:border-0 file:bg-[var(--color-surface-muted)] file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-[var(--color-text)]"
          />
          <Button type="submit">Ver vista previa →</Button>
        </form>
        <p className="mt-2 text-xs text-[var(--color-text-muted)]">
          Nada se guarda hasta que confirmes en la vista previa. Máximo 4 MB.
        </p>
      </Card>

      <Stepper steps={WIZARD_STEPS} current={0} />

      <Card>
        <h2 className="mb-1 text-base font-semibold text-[var(--color-text)]">
          Importar desde Linbis (CSV)
        </h2>
        <p className="mb-4 text-sm text-[var(--color-text-muted)]">
          Importa cuentas, cotizaciones o embarques exportados de Linbis.
          El orden recomendado es: Cuentas → Cotizaciones → Embarques.
        </p>

        <form action={uploadCsv} className="space-y-4">
          <div>
            <label className="mb-1 block text-sm font-medium text-[var(--color-text)]">
              Entidad a importar
            </label>
            <select
              name="entity"
              required
              className="w-full rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text)]"
            >
              <option value="">Selecciona una entidad…</option>
              <option value="accounts">Cuentas (clientes, navieras, agentes)</option>
              <option value="quotes">Cotizaciones</option>
              <option value="shipments">Embarques</option>
            </select>
          </div>

          <div>
            <label className="mb-1 block text-sm font-medium text-[var(--color-text)]">
              Archivo CSV
            </label>
            <input
              name="file"
              type="file"
              accept=".csv"
              required
              className="block w-full text-sm text-[var(--color-text-muted)] file:mr-3 file:rounded-[var(--radius)] file:border-0 file:bg-[var(--color-surface-muted)] file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-[var(--color-text)]"
            />
            <p className="mt-1 text-xs text-[var(--color-text-muted)]">
              Máximo 4 MB · 50 000 filas. Solo archivos CSV de Linbis.
            </p>
          </div>

          <div>
            <label className="mb-1 block text-sm font-medium text-[var(--color-text)]">
              Duplicados
            </label>
            <select
              name="duplicate_action"
              className="rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text)]"
            >
              <option value="skip">Saltar (no sobreescribir registros existentes)</option>
            </select>
          </div>

          <div className="rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface-muted)] p-3 text-xs text-[var(--color-text-muted)] space-y-1">
            <p className="font-medium text-[var(--color-text)]">Restricciones de seguridad</p>
            <p>• El archivo se procesa en memoria y no se almacena en disco.</p>
            <p>• El contenido del CSV no se ejecuta ni evalúa.</p>
            <p>• Solo dueño/administrador puede importar datos.</p>
            <p>• Cada importación queda registrada en el log de auditoría.</p>
          </div>

          <div className="flex justify-end">
            <Button type="submit">Subir y continuar →</Button>
          </div>
        </form>
      </Card>

      {batches && batches.length > 0 && (
        <Card>
          <h2 className="mb-3 text-sm font-semibold text-[var(--color-text)]">Importaciones recientes</h2>
          <div className="divide-y divide-[var(--color-border)]">
            {batches.map((b) => (
              <div key={b.id} className="flex items-center justify-between py-2 text-sm">
                <div>
                  <span className="font-medium text-[var(--color-text)]">
                    {entityLabel[b.entity] ?? b.entity}
                  </span>
                  <span className="ml-2 text-[var(--color-text-muted)]">{b.file_name}</span>
                </div>
                <div className="flex items-center gap-4 text-xs text-[var(--color-text-muted)]">
                  <span>{statusLabel[b.status] ?? b.status}</span>
                  {b.status === "imported" && (
                    <span>
                      {b.created_count} creados · {b.skipped_count} saltados · {b.error_count} errores
                    </span>
                  )}
                  <a
                    href={b.group_id ? `${base}/ajustes/importar/linbis/${b.group_id}` : `${base}/ajustes/importar/${b.id}/resultado`}
                    className="text-[var(--color-primary)] hover:underline"
                  >
                    Ver
                  </a>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}
