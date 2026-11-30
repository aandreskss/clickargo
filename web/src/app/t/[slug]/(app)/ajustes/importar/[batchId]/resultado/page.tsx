import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { tenantFromHost } from "@/lib/tenant";
import { revertImport } from "@/app/actions/import";
import { decode } from "@/lib/messages";
import { Card, Button, Badge, Notice, Stepper } from "@/components/ui";
import { tenantBase } from "@/lib/tenant-url";

const WIZARD_STEPS = [
  { label: "Archivo" },
  { label: "Columnas" },
  { label: "Preview" },
  { label: "Confirmar" },
  { label: "Resultado" },
];

export default async function ResultadoPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string; batchId: string }>;
  searchParams: Promise<{ ok?: string; error?: string }>;
}) {
  const { batchId } = await params;
  const sp          = await searchParams;
  const supabase    = await createClient();
  const tenant      = await tenantFromHost();
  const base        = await tenantBase();

  const { data: batch } = await supabase
    .from("import_batches")
    .select("*")
    .eq("id", batchId)
    .eq("tenant_id", tenant.id)
    .maybeSingle();

  if (!batch) redirect("/ajustes/importar");

  // Filas con error para mostrar / exportar
  const { data: errorRows } = await supabase
    .from("import_rows")
    .select("row_number, message")
    .eq("batch_id", batchId)
    .eq("status", "error")
    .order("row_number")
    .limit(100);

  const entityLabel: Record<string, string> = {
    accounts: "Cuentas", quotes: "Cotizaciones", shipments: "Embarques",
  };
  const entityHref: Record<string, string> = {
    accounts:  `${base}/cuentas`,
    quotes:    `${base}/cotizaciones`,
    shipments: `${base}/embarques`,
  };
  const statusLabel: Record<string, string> = {
    previewed: "Pendiente",
    imported:  "Importado",
    reverted:  "Revertido",
    failed:    "Error",
  };

  const canRevert = batch.status === "imported";

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-[var(--color-text)]">Importar — Resultado</h1>
        <p className="mt-1 text-sm text-[var(--color-text-muted)]">
          {entityLabel[batch.entity]} · {batch.file_name}
        </p>
      </div>

      <Stepper steps={WIZARD_STEPS} current={4} />

      <Notice error={decode(sp.error)} info={decode(sp.ok)} />

      {/* Estado del lote */}
      <Card>
        <div className="flex items-center gap-3 mb-4">
          <Badge color={
            batch.status === "imported"  ? "success" :
            batch.status === "reverted"  ? "default" :
            batch.status === "failed"    ? "danger"  :
            "warning"
          }>
            {statusLabel[batch.status] ?? batch.status}
          </Badge>
          <span className="text-sm text-[var(--color-text-muted)]">
            {new Date(batch.created_at as string).toLocaleString("es-DO")}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          {[
            { label: "Total filas",  value: batch.row_count    },
            { label: "Creados",      value: batch.created_count  },
            { label: "Saltados",     value: batch.skipped_count },
            { label: "Con error",    value: batch.error_count   },
          ].map((k) => (
            <div key={k.label} className="text-center">
              <p className="text-2xl font-bold text-[var(--color-text)]">{k.value ?? 0}</p>
              <p className="text-xs text-[var(--color-text-muted)]">{k.label}</p>
            </div>
          ))}
        </div>
      </Card>

      {/* Errores */}
      {errorRows && errorRows.length > 0 && (
        <Card>
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold text-[var(--color-text)]">
              Filas con error ({batch.error_count})
            </h2>
            <a
              href={`/api/import/${batchId}/errores`}
              className="text-xs text-[var(--color-primary)] hover:underline"
            >
              Descargar CSV de errores
            </a>
          </div>
          <div className="divide-y divide-[var(--color-border)] text-sm">
            {errorRows.map((e) => (
              <div key={e.row_number} className="flex items-start gap-3 py-2">
                <Badge color="danger">Fila {e.row_number}</Badge>
                <span className="text-[var(--color-text-muted)]">{e.message}</span>
              </div>
            ))}
            {batch.error_count > 100 && (
              <p className="pt-2 text-xs text-[var(--color-text-muted)]">
                Descarga el CSV de errores para ver todos.
              </p>
            )}
          </div>
        </Card>
      )}

      {/* Acciones */}
      <Card>
        <div className="flex flex-wrap gap-3">
          <a
            href={`${base}/ajustes/importar`}
            className="rounded-[var(--radius)] border border-[var(--color-border)] px-4 py-2 text-sm text-[var(--color-text-muted)] hover:bg-[var(--color-surface-muted)]"
          >
            Nueva importación
          </a>

          {entityHref[batch.entity] && (
            <a
              href={entityHref[batch.entity]}
              className="rounded-[var(--radius)] border border-[var(--color-primary)] px-4 py-2 text-sm text-[var(--color-primary)] hover:bg-[var(--color-surface-muted)]"
            >
              Ver {entityLabel[batch.entity]}
            </a>
          )}

          {canRevert && (
            <form action={revertImport} className="ml-auto">
              <input type="hidden" name="batchId" value={batchId} />
              <Button variant="danger" type="submit">
                Deshacer esta importación
              </Button>
            </form>
          )}
        </div>
      </Card>
    </div>
  );
}
