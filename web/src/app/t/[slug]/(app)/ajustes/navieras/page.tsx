import { createClient }  from "@/lib/supabase/server";
import { tenantFromHost } from "@/lib/tenant";
import { decode }         from "@/lib/messages";
import {
  saveCarrierChargeTemplate,
  deleteCarrierChargeTemplate,
  saveCarrierChargeTemplateLine,
  deleteCarrierChargeTemplateLine,
} from "@/app/actions/carrier-templates";
import { PageHeader, Card, Field, Select, Button, Notice, Tabs, Table, Td, EmptyState } from "@/components/ui";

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

const OPERATIONS = [
  { value: "importacion",  label: "Importación"  },
  { value: "exportacion",  label: "Exportación"  },
  { value: "transbordo",   label: "Transbordo"   },
  { value: "general",      label: "General"      },
];

const CURRENCIES = [
  { value: "USD", label: "USD" },
  { value: "DOP", label: "DOP" },
];

const OP_LABELS: Record<string, string> = {
  importacion: "Importación",
  exportacion: "Exportación",
  transbordo:  "Transbordo",
  general:     "General",
};

export default async function AjustesNavieras({
  searchParams,
  params,
}: {
  searchParams: Promise<{ ok?: string; error?: string }>;
  params:       Promise<{ slug: string }>;
}) {
  const { slug }       = await params;
  const { ok, error }  = await searchParams;
  const supabase       = await createClient();
  const tenant         = await tenantFromHost();

  const [{ data: templates }, { data: carriers }] = await Promise.all([
    supabase
      .from("carrier_charge_templates")
      .select(`
        id, name, operation, active,
        accounts!carrier_charge_templates_carrier_id_fkey(id, name),
        carrier_charge_template_lines(id, description, currency, unit_price, quantity, sort_order)
      `)
      .eq("tenant_id", tenant.id)
      .eq("active", true)
      .order("operation")
      .order("name"),
    supabase
      .from("accounts")
      .select("id, name")
      .eq("tenant_id", tenant.id)
      .eq("kind", "carrier")
      .eq("active", true)
      .order("name"),
  ]);

  const carrierOptions = [
    { value: "", label: "— Cualquier naviera —" },
    ...(carriers ?? []).map((c) => ({ value: c.id, label: c.name })),
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Ajustes"
        subtitle="Configura las plantillas de cargos de navieras para usar en hojas de costos."
      />
      <Tabs tabs={ajustesTabs(slug)} active="navieras" />
      <Notice error={decode(error)} info={decode(ok)} />

      {/* ── Nueva plantilla ── */}
      <Card>
        <h2 className="mb-4 text-base font-semibold text-[var(--color-text)]">Nueva plantilla de naviera</h2>
        <form action={saveCarrierChargeTemplate} className="grid gap-3 sm:grid-cols-4 items-end">
          <Field    name="name"       label="Nombre de la plantilla" placeholder="Ej: Cargos CMA-CGM Import" />
          <Select   name="carrier_id" label="Naviera" options={carrierOptions} />
          <Select   name="operation"  label="Operación" options={OPERATIONS} />
          <Button type="submit">Crear plantilla</Button>
        </form>
      </Card>

      {/* ── Lista de plantillas ── */}
      {!templates || templates.length === 0 ? (
        <EmptyState
          title="Sin plantillas de naviera"
          description="Crea una plantilla para definir los cargos habituales de cada naviera."
        />
      ) : (
        templates.map((tpl) => {
          const carrier  = (tpl.accounts as unknown as { id: string; name: string } | null);
          const lines    = (tpl.carrier_charge_template_lines ?? []) as Array<{
            id: string; description: string; currency: string;
            unit_price: number | null; quantity: number; sort_order: number;
          }>;
          const sortedLines = [...lines].sort((a, b) => a.sort_order - b.sort_order);

          return (
            <Card key={tpl.id}>
              <div className="mb-4 flex items-start justify-between">
                <div>
                  <h3 className="text-base font-semibold text-[var(--color-text)]">{tpl.name}</h3>
                  <p className="text-sm text-[var(--color-text-muted)]">
                    {carrier?.name ?? "Cualquier naviera"} · {OP_LABELS[tpl.operation] ?? tpl.operation}
                  </p>
                </div>
                <form action={deleteCarrierChargeTemplate}>
                  <input type="hidden" name="id" value={tpl.id} />
                  <button type="submit" className="text-xs text-red-600 hover:underline">
                    Eliminar plantilla
                  </button>
                </form>
              </div>

              {/* Líneas */}
              {sortedLines.length > 0 && (
                <Table cols={["Descripción", "Moneda", "Precio unit.", "Cantidad", ""]}>
                  {sortedLines.map((line) => (
                    <tr key={line.id}>
                      <Td>{line.description}</Td>
                      <Td>{line.currency}</Td>
                      <Td>{line.unit_price != null ? line.unit_price : "—"}</Td>
                      <Td>{line.quantity}</Td>
                      <Td>
                        <form action={deleteCarrierChargeTemplateLine}>
                          <input type="hidden" name="id" value={line.id} />
                          <button type="submit" className="text-xs text-red-600 hover:underline">
                            Eliminar
                          </button>
                        </form>
                      </Td>
                    </tr>
                  ))}
                </Table>
              )}

              {/* Agregar línea */}
              <form action={saveCarrierChargeTemplateLine}
                className="mt-3 grid gap-2 sm:grid-cols-5 items-end border-t border-[var(--color-border)] pt-3">
                <input type="hidden" name="template_id" value={tpl.id} />
                <input type="hidden" name="sort_order"  value={sortedLines.length} />
                <Field name="description" label="Descripción" placeholder="Ej: BL fee" />
                <Select name="currency" label="Moneda" options={CURRENCIES} />
                <Field name="unit_price" label="Precio unit." type="number" min="0" step="0.01" required={false} placeholder="Dejar vacío si varía" />
                <Field name="quantity"   label="Cantidad"    type="number" min="0.001" step="0.001" defaultValue="1" />
                <Button type="submit" variant="secondary">Agregar línea</Button>
              </form>
            </Card>
          );
        })
      )}
    </div>
  );
}
