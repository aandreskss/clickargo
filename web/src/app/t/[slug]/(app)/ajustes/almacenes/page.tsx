import { createClient }  from "@/lib/supabase/server";
import { tenantFromHost } from "@/lib/tenant";
import { decode }         from "@/lib/messages";
import {
  saveWarehouseV2,
  saveWarehouseDocumentRequirement,
  deleteWarehouseDocumentRequirement,
  saveWarehouseClientAuth,
  revokeWarehouseClientAuth,
} from "@/app/actions/warehouses";
import { PageHeader, Card, Field, Select, Button, Notice, Tabs, Table, Td } from "@/components/ui";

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

const BILLING_UNITS = [
  { value: "day",    label: "Por día"    },
  { value: "month",  label: "Por mes"    },
  { value: "pallet", label: "Por pallet" },
  { value: "m2",     label: "Por m²"     },
  { value: "ft3",    label: "Por ft³"    },
];

const CURRENCIES = [
  { value: "USD", label: "USD" },
  { value: "DOP", label: "DOP" },
];

export default async function AjustesAlmacenes({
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

  const { data: warehouses } = await supabase
    .from("warehouses")
    .select(`
      id, name, billing_unit, default_free_days, default_rate, currency,
      notes, active, min_days, advance_months, max_weight_ton,
      notice_hours, surcharge_pct, surcharge_requires_auth, block_on_pending_invoice,
      warehouse_document_requirements(id, document_kind, required, notes),
      warehouse_client_authorizations(
        id, valid_until, notes,
        accounts!warehouse_client_authorizations_account_id_fkey(name)
      )
    `)
    .eq("tenant_id", tenant.id)
    .order("name");

  const { data: clients } = await supabase
    .from("accounts")
    .select("id, name")
    .eq("tenant_id", tenant.id)
    .eq("kind", "customer")
    .eq("active", true)
    .order("name");

  return (
    <div className="space-y-6">
      <PageHeader
        title="Ajustes"
        subtitle="Configura los almacenes de terceros con los que trabajas."
      />
      <Tabs tabs={ajustesTabs(slug)} active="almacenes" />
      <Notice error={decode(error)} info={decode(ok)} />

      {/* ── Agregar almacén ── */}
      <Card>
        <h2 className="mb-4 text-base font-semibold text-[var(--color-text)]">Nuevo almacén</h2>
        <form action={saveWarehouseV2} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <Field name="name" label="Nombre" placeholder="Ej: Rodemsa" />
            <Select name="billing_unit" label="Unidad de cobro" options={BILLING_UNITS} />
            <Select name="currency" label="Moneda" options={CURRENCIES} />
          </div>
          <div className="grid gap-3 sm:grid-cols-4">
            <Field name="default_free_days" label="Días libres" type="number" min="0" step="1" defaultValue="0" />
            <Field name="default_rate"      label="Tarifa base"  type="number" min="0" step="0.01" defaultValue="0" />
            <Field name="min_days"          label="Mínimo (días)" type="number" min="0" step="1" defaultValue="0" />
            <Field name="notice_hours"      label="Aviso previo (horas)" type="number" min="0" step="1" defaultValue="0" />
          </div>
          <div className="grid gap-3 sm:grid-cols-4">
            <Field name="advance_months"  label="Anticipación (meses)" type="number" min="0" step="1" defaultValue="0" />
            <Field name="max_weight_ton"  label="Peso máx (ton)" type="number" min="0" step="0.1" required={false} placeholder="Sin límite" />
            <Field name="surcharge_pct"   label="Sobrecargo (%)" type="number" min="0" step="0.01" defaultValue="0" />
            <Field name="notes"           label="Notas" required={false} placeholder="Opcional" />
          </div>
          <div className="flex items-center gap-6 text-sm text-[var(--color-text)]">
            <label className="flex items-center gap-2">
              <input type="checkbox" name="surcharge_requires_auth" value="1"
                className="h-4 w-4 rounded border-[var(--color-border)] accent-[var(--color-primary)]" />
              Sobrecargo requiere autorización del cliente
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" name="block_on_pending_invoice" value="1"
                className="h-4 w-4 rounded border-[var(--color-border)] accent-[var(--color-primary)]" />
              Bloquear entrega con facturas pendientes
            </label>
          </div>
          <Button type="submit">Agregar almacén</Button>
        </form>
      </Card>

      {/* ── Lista de almacenes ── */}
      {!warehouses || warehouses.length === 0 ? (
        <Card>
          <p className="text-sm text-[var(--color-text-muted)]">No hay almacenes configurados.</p>
        </Card>
      ) : (
        warehouses.map((wh) => {
          const docReqs  = (wh.warehouse_document_requirements ?? []) as Array<{ id: string; document_kind: string; required: boolean; notes: string | null }>;
          const auths    = (wh.warehouse_client_authorizations ?? []) as unknown as Array<{ id: string; valid_until: string | null; notes: string | null; accounts: { name: string } | null }>;
          return (
            <Card key={wh.id}>
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <h3 className="text-base font-semibold text-[var(--color-text)]">{wh.name}</h3>
                  <p className="text-sm text-[var(--color-text-muted)]">
                    {BILLING_UNITS.find((u) => u.value === wh.billing_unit)?.label} ·{" "}
                    {wh.default_free_days} días libres · {wh.currency} {wh.default_rate}/unidad
                    {wh.surcharge_pct > 0 && ` · Sobrecargo ${wh.surcharge_pct}%`}
                    {wh.max_weight_ton && ` · Máx ${wh.max_weight_ton} ton`}
                    {wh.notice_hours > 0 && ` · ${wh.notice_hours}h aviso`}
                  </p>
                </div>
              </div>

              {/* Editar almacén */}
              <details className="mb-6">
                <summary className="cursor-pointer text-sm text-[var(--color-primary)] hover:underline">
                  Editar configuración
                </summary>
                <form action={saveWarehouseV2} className="mt-3 space-y-3">
                  <input type="hidden" name="id" value={wh.id} />
                  <div className="grid gap-3 sm:grid-cols-3">
                    <Field name="name" label="Nombre" defaultValue={wh.name} />
                    <Select name="billing_unit" label="Unidad de cobro" defaultValue={wh.billing_unit} options={BILLING_UNITS} />
                    <Select name="currency" label="Moneda" defaultValue={wh.currency} options={CURRENCIES} />
                  </div>
                  <div className="grid gap-3 sm:grid-cols-4">
                    <Field name="default_free_days" label="Días libres" type="number" min="0" step="1" defaultValue={String(wh.default_free_days)} />
                    <Field name="default_rate"      label="Tarifa base"  type="number" min="0" step="0.01" defaultValue={String(wh.default_rate)} />
                    <Field name="min_days"          label="Mínimo (días)" type="number" min="0" step="1" defaultValue={String(wh.min_days ?? 0)} />
                    <Field name="notice_hours"      label="Aviso previo (horas)" type="number" min="0" step="1" defaultValue={String(wh.notice_hours ?? 0)} />
                  </div>
                  <div className="grid gap-3 sm:grid-cols-4">
                    <Field name="advance_months"  label="Anticipación (meses)" type="number" min="0" step="1" defaultValue={String(wh.advance_months ?? 0)} />
                    <Field name="max_weight_ton"  label="Peso máx (ton)" type="number" min="0" step="0.1" required={false} defaultValue={wh.max_weight_ton?.toString() ?? ""} />
                    <Field name="surcharge_pct"   label="Sobrecargo (%)" type="number" min="0" step="0.01" defaultValue={String(wh.surcharge_pct ?? 0)} />
                    <Field name="notes" label="Notas" required={false} defaultValue={wh.notes ?? ""} />
                  </div>
                  <div className="flex items-center gap-6 text-sm text-[var(--color-text)]">
                    <label className="flex items-center gap-2">
                      <input type="checkbox" name="surcharge_requires_auth" value="1"
                        defaultChecked={wh.surcharge_requires_auth}
                        className="h-4 w-4 rounded border-[var(--color-border)] accent-[var(--color-primary)]" />
                      Sobrecargo requiere autorización
                    </label>
                    <label className="flex items-center gap-2">
                      <input type="checkbox" name="block_on_pending_invoice" value="1"
                        defaultChecked={wh.block_on_pending_invoice}
                        className="h-4 w-4 rounded border-[var(--color-border)] accent-[var(--color-primary)]" />
                      Bloquear con facturas pendientes
                    </label>
                  </div>
                  <Button type="submit" variant="secondary">Guardar cambios</Button>
                </form>
              </details>

              {/* Requisitos documentales */}
              <div className="mb-4">
                <h4 className="mb-2 text-sm font-medium text-[var(--color-text)]">Requisitos documentales</h4>
                {docReqs.length > 0 && (
                  <Table cols={["Documento", "Requerido", ""]}>
                    {docReqs.map((req) => (
                      <tr key={req.id}>
                        <Td>{req.document_kind}</Td>
                        <Td>{req.required ? "Sí" : "No"}</Td>
                        <Td>
                          <form action={deleteWarehouseDocumentRequirement}>
                            <input type="hidden" name="id" value={req.id} />
                            <button type="submit" className="text-xs text-red-600 hover:underline">
                              Eliminar
                            </button>
                          </form>
                        </Td>
                      </tr>
                    ))}
                  </Table>
                )}
                <form action={saveWarehouseDocumentRequirement} className="mt-2 flex gap-2 items-end">
                  <input type="hidden" name="warehouse_id" value={wh.id} />
                  <Field name="document_kind" label="Tipo de documento" placeholder="Ej: BL, declaración" />
                  <div className="flex items-center gap-1 pb-1">
                    <input type="checkbox" name="required" value="1" defaultChecked id={`req_${wh.id}`}
                      className="h-4 w-4 rounded border-[var(--color-border)] accent-[var(--color-primary)]" />
                    <label htmlFor={`req_${wh.id}`} className="text-sm text-[var(--color-text)]">Obligatorio</label>
                  </div>
                  <Button type="submit" variant="secondary">Agregar</Button>
                </form>
              </div>

              {/* Autorizaciones de cliente */}
              <div>
                <h4 className="mb-2 text-sm font-medium text-[var(--color-text)]">Autorizaciones de sobrecargo</h4>
                {auths.length > 0 && (
                  <Table cols={["Cliente", "Válido hasta", ""]}>
                    {auths.map((auth) => (
                      <tr key={auth.id}>
                        <Td>{auth.accounts?.name ?? "—"}</Td>
                        <Td>{auth.valid_until ?? "Sin vencimiento"}</Td>
                        <Td>
                          <form action={revokeWarehouseClientAuth}>
                            <input type="hidden" name="id" value={auth.id} />
                            <button type="submit" className="text-xs text-red-600 hover:underline">
                              Revocar
                            </button>
                          </form>
                        </Td>
                      </tr>
                    ))}
                  </Table>
                )}
                {clients && clients.length > 0 && (
                  <form action={saveWarehouseClientAuth} className="mt-2 flex gap-2 items-end">
                    <input type="hidden" name="warehouse_id" value={wh.id} />
                    <Select
                      name="account_id"
                      label="Cliente"
                      options={clients.map((c) => ({ value: c.id, label: c.name }))}
                    />
                    <Field name="valid_until" label="Válido hasta" type="date" required={false} />
                    <Button type="submit" variant="secondary">Autorizar</Button>
                  </form>
                )}
              </div>
            </Card>
          );
        })
      )}
    </div>
  );
}
