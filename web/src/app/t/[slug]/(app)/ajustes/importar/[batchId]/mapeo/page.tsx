import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { tenantFromHost } from "@/lib/tenant";
import { saveMapping } from "@/app/actions/import";
import { Card, Button, Stepper } from "@/components/ui";
import { tenantBase } from "@/lib/tenant-url";

const WIZARD_STEPS = [
  { label: "Archivo" },
  { label: "Columnas" },
  { label: "Preview" },
  { label: "Confirmar" },
  { label: "Resultado" },
];

// Campos internos por entidad para los dropdowns de mapeo
const ENTITY_FIELDS: Record<string, Array<{ value: string; label: string; required?: boolean }>> = {
  accounts: [
    { value: "name",    label: "Nombre", required: true },
    { value: "kind",    label: "Tipo (customer/carrier/agent)" },
    { value: "tax_id",  label: "RNC / ID fiscal" },
    { value: "phone",   label: "Teléfono" },
    { value: "email",   label: "Correo electrónico" },
    { value: "address", label: "Dirección" },
    { value: "__external_id__", label: "ID en Linbis (para evitar duplicados)" },
  ],
  quotes: [
    { value: "number",       label: "Número de cotización", required: true },
    { value: "service_type", label: "Tipo de servicio", required: true },
    { value: "status",       label: "Estado" },
    { value: "currency",     label: "Moneda" },
    { value: "created_at",   label: "Fecha de creación" },
    { value: "__external_id__", label: "ID en Linbis (para evitar duplicados)" },
  ],
  shipments: [
    { value: "number",       label: "Número de expediente", required: true },
    { value: "service_type", label: "Tipo de servicio", required: true },
    { value: "stage_key",    label: "Etapa" },
    { value: "mode",         label: "Modo (ocean/air/land)" },
    { value: "bl_number",    label: "Número BL / AWB" },
    { value: "eta",          label: "ETA" },
    { value: "ata",          label: "ATA" },
    { value: "created_at",   label: "Fecha de creación" },
    { value: "__external_id__", label: "ID en Linbis (para evitar duplicados)" },
  ],
};

export default async function MapeoPage({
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
    .select("*")
    .eq("id", batchId)
    .eq("tenant_id", tenant.id)
    .maybeSingle();

  if (!batch) redirect("/ajustes/importar");

  // Leer headers de la primera fila
  const { data: firstRow } = await supabase
    .from("import_rows")
    .select("raw_data")
    .eq("batch_id", batchId)
    .order("row_number")
    .limit(1)
    .maybeSingle();

  const csvHeaders = firstRow?.raw_data ? Object.keys(firstRow.raw_data as Record<string, string>) : [];
  const fields     = ENTITY_FIELDS[batch.entity] ?? [];
  const existingMapping = (batch.column_mapping ?? {}) as Record<string, string>;

  const entityLabel: Record<string, string> = {
    accounts: "Cuentas", quotes: "Cotizaciones", shipments: "Embarques",
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-[var(--color-text)]">Importar — Mapeo de columnas</h1>
        <p className="mt-1 text-sm text-[var(--color-text-muted)]">
          {entityLabel[batch.entity]} · {batch.file_name} · {batch.row_count} filas
        </p>
      </div>

      <Stepper steps={WIZARD_STEPS} current={1} />

      <Card>
        <p className="mb-4 text-sm text-[var(--color-text-muted)]">
          Indica qué columna del CSV corresponde a cada campo del sistema.
          Los campos marcados con{" "}
          <span className="text-[var(--color-error-text)]">*</span> son obligatorios.
        </p>

        <form action={saveMapping} className="space-y-3">
          <input type="hidden" name="batchId" value={batchId} />

          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[var(--color-border)]">
                  <th className="pb-2 text-left font-medium text-[var(--color-text-muted)]">
                    Campo en Clickargo
                  </th>
                  <th className="pb-2 pl-4 text-left font-medium text-[var(--color-text-muted)]">
                    Columna en CSV
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-border)]">
                {fields.map((field) => (
                  <tr key={field.value}>
                    <td className="py-2 pr-4 text-[var(--color-text)]">
                      {field.label}
                      {field.required && (
                        <span className="ml-1 text-[var(--color-error-text)]">*</span>
                      )}
                    </td>
                    <td className="py-2 pl-4">
                      <select
                        name={`map_${field.value}`}
                        defaultValue={existingMapping[field.value] ?? ""}
                        className="w-full rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-2 py-1.5 text-sm text-[var(--color-text)]"
                      >
                        <option value="">— No importar —</option>
                        {csvHeaders.map((h) => (
                          <option key={h} value={h}>{h}</option>
                        ))}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex justify-between pt-2">
            <a
              href={`${base}/ajustes/importar`}
              className="rounded-[var(--radius)] border border-[var(--color-border)] px-4 py-2 text-sm text-[var(--color-text-muted)] hover:bg-[var(--color-surface-muted)]"
            >
              ← Cancelar
            </a>
            <Button type="submit">Guardar y previsualizar →</Button>
          </div>
        </form>
      </Card>
    </div>
  );
}
