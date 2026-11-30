import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { tenantFromHost } from "@/lib/tenant";
import { previewImport } from "@/app/actions/import";
import { confirmImport } from "@/app/actions/import";
import { Card, Button, Badge, Stepper } from "@/components/ui";
import { tenantBase } from "@/lib/tenant-url";

const WIZARD_STEPS = [
  { label: "Archivo" },
  { label: "Columnas" },
  { label: "Preview" },
  { label: "Confirmar" },
  { label: "Resultado" },
];

export default async function PreviewPage({
  params,
}: {
  params: Promise<{ slug: string; batchId: string }>;
}) {
  const { batchId } = await params;
  const supabase    = await createClient();
  const tenant      = await tenantFromHost();
  const base        = await tenantBase();

  const { data: batch } = await supabase
    .from("import_batches")
    .select("entity, file_name, row_count, column_mapping")
    .eq("id", batchId)
    .eq("tenant_id", tenant.id)
    .maybeSingle();

  if (!batch) redirect("/ajustes/importar");
  if (!batch.column_mapping) redirect(`/ajustes/importar/${batchId}/mapeo`);

  const stats = await previewImport(batchId, tenant.id);

  const entityLabel: Record<string, string> = {
    accounts: "Cuentas", quotes: "Cotizaciones", shipments: "Embarques",
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-[var(--color-text)]">Importar — Preview</h1>
        <p className="mt-1 text-sm text-[var(--color-text-muted)]">
          {entityLabel[batch.entity]} · {batch.file_name} · {batch.row_count} filas
        </p>
      </div>

      <Stepper steps={WIZARD_STEPS} current={2} />

      {/* KPIs */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        {[
          { label: "Total",     value: stats.total,   color: "default" as const },
          { label: "A crear",   value: stats.created, color: "success" as const },
          { label: "A saltar",  value: stats.skipped, color: "info" as const    },
          { label: "Con error", value: stats.errors,  color: stats.errors > 0 ? "danger" as const : "default" as const },
        ].map((k) => (
          <Card key={k.label} className="text-center">
            <p className="text-2xl font-bold text-[var(--color-text)]">{k.value}</p>
            <p className="mt-1 text-xs text-[var(--color-text-muted)]">{k.label}</p>
          </Card>
        ))}
      </div>

      {/* Errores */}
      {stats.errorRows.length > 0 && (
        <Card>
          <h2 className="mb-3 text-sm font-semibold text-[var(--color-text)]">
            Primeros {Math.min(stats.errorRows.length, 20)} errores
          </h2>
          <div className="divide-y divide-[var(--color-border)] text-sm">
            {stats.errorRows.slice(0, 20).map((e) => (
              <div key={e.rowNumber} className="flex items-start gap-3 py-2">
                <Badge color="danger">Fila {e.rowNumber}</Badge>
                <span className="text-[var(--color-text-muted)]">{e.message}</span>
              </div>
            ))}
          </div>
          {stats.errorRows.length > 20 && (
            <p className="mt-2 text-xs text-[var(--color-text-muted)]">
              …y {stats.errorRows.length - 20} errores más. Corrige el mapeo y vuelve a previsualizar.
            </p>
          )}
        </Card>
      )}

      {/* Acciones */}
      <Card>
        <div className="flex flex-wrap gap-3">
          <a
            href={`${base}/ajustes/importar/${batchId}/mapeo`}
            className="rounded-[var(--radius)] border border-[var(--color-border)] px-4 py-2 text-sm text-[var(--color-text-muted)] hover:bg-[var(--color-surface-muted)]"
          >
            ← Corregir mapeo
          </a>

          {stats.created > 0 && (
            <form action={confirmImport}>
              <input type="hidden" name="batchId" value={batchId} />
              <Button type="submit">
                Importar {stats.created} registro{stats.created !== 1 ? "s" : ""} →
              </Button>
            </form>
          )}

          {stats.created === 0 && (
            <p className="text-sm text-[var(--color-text-muted)] self-center">
              No hay registros nuevos para importar con el mapeo actual.
            </p>
          )}
        </div>
      </Card>
    </div>
  );
}
