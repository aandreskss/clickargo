import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { tenantFromHost } from "@/lib/tenant";
import { decode } from "@/lib/messages";
import { tenantBase } from "@/lib/tenant-url";
import { confirmLinbisImport, revertLinbisImport } from "@/app/actions/import-linbis";
import { Badge, Button, Card, Notice, PageHeader } from "@/components/ui";

const ENTITY_ORDER = ["accounts", "masters", "quotes", "shipments", "quote_lines", "shipment_charges"] as const;
const ENTITY_LABEL: Record<string, string> = {
  accounts: "Cuentas",
  masters: "Masters (MBL/AWB)",
  quotes: "Cotizaciones",
  shipments: "Embarques",
  quote_lines: "Líneas de cotización",
  shipment_charges: "Cargos de embarque",
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function LinbisGroupPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string; groupId: string }>;
  searchParams: Promise<{ ok?: string; error?: string }>;
}) {
  const { groupId } = await params;
  const sp = await searchParams;
  const base = await tenantBase();
  if (!UUID.test(groupId)) redirect(`${base}/ajustes/importar`);

  const supabase = await createClient();
  const tenant = await tenantFromHost();

  const { data: batches } = await supabase
    .from("import_batches")
    .select("id, entity, file_name, status, row_count, created_count, skipped_count, error_count, created_at")
    .eq("tenant_id", tenant.id)
    .eq("group_id", groupId);
  if (!batches || batches.length === 0) redirect(`${base}/ajustes/importar`);

  const sorted = ENTITY_ORDER.map((e) => batches.find((b) => b.entity === e)).filter(
    (b): b is NonNullable<typeof b> => !!b,
  );
  const batchIds = sorted.map((b) => b.id);

  // Filas con aviso o error (las pendientes con mensaje son avisos)
  const { data: notes } = await supabase
    .from("import_rows")
    .select("batch_id, row_number, status, message, raw_data")
    .in("batch_id", batchIds)
    .not("message", "is", null)
    .order("row_number")
    .limit(400);

  const isPreview = sorted.some((b) => b.status === "previewed");
  const isImported = sorted.some((b) => b.status === "imported");
  const entityOf = new Map(sorted.map((b) => [b.id, b.entity]));

  const numberOf = (raw: unknown): string => {
    const r = raw as { record?: { number?: string; name?: string; service?: string; description?: string } } | null;
    return r?.record?.number ?? r?.record?.name ?? r?.record?.service ?? r?.record?.description ?? "";
  };

  const statusBadge = (s: string) =>
    s === "imported" ? <Badge color="success">Importado</Badge>
    : s === "reverted" ? <Badge>Deshecho</Badge>
    : s === "failed" ? <Badge color="danger">Error</Badge>
    : <Badge color="warning">Vista previa</Badge>;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Importar respaldo de Linbis"
        subtitle={`${sorted[0].file_name} · ${new Date(sorted[0].created_at as string).toLocaleString("es-DO")}`}
      />
      <Notice error={decode(sp.error)} info={decode(sp.ok)} />

      <Card>
        <h2 className="mb-3 text-sm font-semibold text-[var(--color-text)]">
          {isPreview ? "Lo que se va a importar" : "Resultado"}
        </h2>
        <div className="divide-y divide-[var(--color-border)] text-sm">
          {sorted.map((b) => (
            <div key={b.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <div className="flex items-center gap-3">
                <span className="font-medium text-[var(--color-text)]">{ENTITY_LABEL[b.entity]}</span>
                {statusBadge(b.status)}
              </div>
              <span className="text-xs text-[var(--color-text-muted)]">
                {b.status === "previewed"
                  ? `${b.row_count - b.error_count} listos · ${b.error_count} no se pueden importar`
                  : `${b.created_count} creados · ${b.skipped_count} ya existían · ${b.error_count} con error`}
              </span>
            </div>
          ))}
        </div>
      </Card>

      {notes && notes.length > 0 && (
        <Card>
          <h2 className="mb-3 text-sm font-semibold text-[var(--color-text)]">Avisos y errores ({notes.length})</h2>
          <div className="max-h-[480px] divide-y divide-[var(--color-border)] overflow-y-auto text-sm">
            {notes.map((n) => (
              <div key={`${n.batch_id}-${n.row_number}`} className="flex items-start gap-3 py-2">
                <Badge color={n.status === "error" ? "danger" : n.status === "skipped" ? "default" : "warning"}>
                  {n.status === "error" ? "Error" : n.status === "skipped" ? "Saltado" : "Aviso"}
                </Badge>
                <span className="text-[var(--color-text-muted)]">
                  <span className="font-medium text-[var(--color-text)]">
                    {ENTITY_LABEL[entityOf.get(n.batch_id) ?? ""]} {numberOf(n.raw_data)}
                  </span>{" "}
                  {n.message}
                </span>
              </div>
            ))}
          </div>
        </Card>
      )}

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-[var(--color-text-muted)]">
            {isPreview
              ? "Nada se ha guardado todavía. Al confirmar se crean cuentas, masters, cotizaciones, embarques y sus cargos en ese orden; lo que ya exista se salta."
              : "Puedes deshacer la importación completa mientras los registros no se usen en operaciones nuevas."}
          </p>
          <div className="flex gap-2">
            <a href={`${base}/ajustes/importar`} className="self-center text-sm text-[var(--color-primary)] hover:underline">
              Volver
            </a>
            {isPreview && (
              <form action={confirmLinbisImport}>
                <input type="hidden" name="groupId" value={groupId} />
                <Button type="submit">Confirmar importación</Button>
              </form>
            )}
            {isImported && (
              <form action={revertLinbisImport}>
                <input type="hidden" name="groupId" value={groupId} />
                <Button type="submit" variant="secondary">Deshacer todo</Button>
              </form>
            )}
          </div>
        </div>
      </Card>
    </div>
  );
}
