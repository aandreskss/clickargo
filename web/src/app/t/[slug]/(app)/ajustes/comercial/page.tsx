import { createClient }   from "@/lib/supabase/server";
import { tenantFromHost } from "@/lib/tenant";
import { decode }         from "@/lib/messages";
import { saveVendor, deactivateVendor }                              from "@/app/actions/vendors";
import { saveReferral, deactivateReferral }                          from "@/app/actions/referrals";
import { saveTenantCommercialConfig }                                from "@/app/actions/commercial";
import { saveTenantFinancialConfig }                                 from "@/app/actions/cost-sheets";
import {
  PageHeader, Card, Field, Select, Button, Notice,
  Tabs, Table, Td, Badge, EmptyState,
} from "@/components/ui";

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

const PAYMENT_TYPE_LABELS: Record<string, string> = {
  pct_venta:        "% sobre venta",
  fixed_container:  "Fijo por contenedor",
  fixed_service:    "Fijo por servicio",
  fixed_shipment:   "Fijo por embarque",
  negotiated:       "Pactado",
};

export default async function AjustesComercial({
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

  // 1. Verificar rol del usuario
  const { data: { user } } = await supabase.auth.getUser();
  const { data: mem } = await supabase
    .from("memberships")
    .select("role, can_see_costs, can_see_referrals")
    .eq("tenant_id", tenant.id)
    .eq("user_id", user?.id ?? "")
    .maybeSingle();

  const isOwnerAdmin    = ["owner", "admin"].includes(mem?.role ?? "");
  const canSeeCosts     = mem?.can_see_costs     ?? false;
  const canSeeReferrals = mem?.can_see_referrals ?? false;

  // 2. Configuración financiera (pct_facturacion)
  const { data: finConfig } = await supabase
    .from("tenant_financial_config")
    .select("enabled, rate")
    .eq("tenant_id", tenant.id)
    .eq("rule_key", "pct_facturacion")
    .maybeSingle();

  // 3. Configuración comercial
  const { data: commConfig } = await supabase
    .from("tenant_commercial_config")
    .select("allow_self_approval, require_closed_before_invoice")
    .eq("tenant_id", tenant.id)
    .maybeSingle();

  // 4. Vendedores activos
  const { data: vendors } = await supabase
    .from("vendors")
    .select("id, name, vendor_type, commission_rate, admin_charge_rate_override, active, membership_id")
    .eq("tenant_id", tenant.id)
    .order("name");

  // 5. Referidos (solo si can_see_referrals)
  const { data: referrals } = canSeeReferrals
    ? await supabase
        .from("referrals")
        .select("id, name, payment_type, active")
        .eq("tenant_id", tenant.id)
        .order("name")
    : { data: [] };

  // 6. Clientes (para el dropdown de vincular clientes a referidos)
  const { data: accounts } = canSeeReferrals
    ? await supabase
        .from("accounts")
        .select("id, name")
        .eq("tenant_id", tenant.id)
        .eq("kind", "customer")
        .order("name")
        .limit(100)
    : { data: [] };

  // 7. Miembros activos (para vincular vendedores a memberships)
  const { data: members } = await supabase
    .from("memberships")
    .select("id, user_id")
    .eq("tenant_id", tenant.id)
    .eq("is_active", true);

  void accounts; // disponible para uso futuro en vincular clientes a referidos

  return (
    <div className="space-y-6">
      <PageHeader
        title="Ajustes"
        subtitle="Configura vendedores, referidos y reglas comerciales."
      />
      <Tabs tabs={ajustesTabs(slug)} active="comercial" />
      <Notice error={decode(error)} info={decode(ok)} />

      {/* ── Sección 1: Cargo administrativo ── */}
      {canSeeCosts && (
        <Card>
          <h2 className="mb-1 text-base font-semibold text-[var(--color-text)]">Cargo administrativo</h2>
          <p className="mb-5 text-sm text-[var(--color-text-muted)]">
            Se aplica como porcentaje sobre la venta solo en embarques con vendedor externo.
          </p>
          <form action={saveTenantFinancialConfig} className="grid gap-3 sm:grid-cols-4 items-end">
            <input type="hidden" name="rule_key" value="pct_facturacion" />

            {/* Toggle habilitado */}
            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                name="enabled"
                value="1"
                id="enabled_pct_facturacion"
                defaultChecked={finConfig?.enabled ?? false}
                className="h-4 w-4 rounded border-[var(--color-border)] accent-[var(--color-primary)]"
              />
              <label htmlFor="enabled_pct_facturacion" className="text-sm text-[var(--color-text)]">
                Activar
              </label>
            </div>

            <Field
              label="Tasa (%)"
              name="rate"
              type="number"
              min="0"
              step="0.01"
              defaultValue={String(finConfig?.rate ?? 3)}
              placeholder="Ej: 3"
            />

            <div />

            <Button type="submit" variant="secondary">Guardar</Button>
          </form>
        </Card>
      )}

      {/* ── Sección 2: Vendedores ── */}
      <Card className="p-0">
        <div className="px-5 pt-5 pb-4">
          <h2 className="text-base font-semibold text-[var(--color-text)]">Vendedores</h2>
        </div>

        {vendors && vendors.length > 0 ? (
          <Table cols={["Nombre", "Tipo", "Comisión %", "Cargo admin %", "Estado", "Acciones"]}>
            {vendors.map((v) => (
              <tr
                key={v.id}
                className="border-b border-[var(--color-border)] last:border-0 hover:bg-[var(--color-surface-hover)]"
              >
                <Td>
                  <p className="font-medium">{v.name}</p>
                </Td>
                <Td>
                  <Badge color={v.vendor_type === "internal" ? "info" : "warning"}>
                    {v.vendor_type === "internal" ? "Interno" : "Externo"}
                  </Badge>
                </Td>
                <Td>
                  <span className="text-sm">{v.commission_rate ?? 0}%</span>
                </Td>
                <Td>
                  <span className="text-sm">
                    {v.admin_charge_rate_override != null
                      ? `${v.admin_charge_rate_override}%`
                      : "Global"}
                  </span>
                </Td>
                <Td>
                  <Badge color={v.active ? "success" : "default"}>
                    {v.active ? "Activo" : "Inactivo"}
                  </Badge>
                </Td>
                <Td>
                  {v.active && (
                    <form action={deactivateVendor}>
                      <input type="hidden" name="id" value={v.id} />
                      <Button variant="ghost" type="submit">Desactivar</Button>
                    </form>
                  )}
                </Td>
              </tr>
            ))}
          </Table>
        ) : (
          <EmptyState
            title="Sin vendedores"
            description="Agrega tu primer vendedor con el formulario de abajo."
          />
        )}

        {/* Formulario crear vendedor */}
        <div className="px-5 pb-5 pt-4 border-t border-[var(--color-border)]">
          <p className="mb-3 text-sm font-medium text-[var(--color-text)]">Agregar vendedor</p>
          <form action={saveVendor} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 items-end">
            <Field label="Nombre" name="name" required />
            <Select
              label="Tipo"
              name="vendor_type"
              options={[
                { value: "external", label: "Externo" },
                { value: "internal", label: "Interno" },
              ]}
            />
            <Field
              label="Comisión (%)"
              name="commission_rate"
              type="number"
              min="0"
              step="0.01"
              defaultValue="0"
            />
            <Field
              label="Override cargo admin (%)"
              name="admin_charge_rate_override"
              type="number"
              min="0"
              step="0.01"
              placeholder="Dejar vacío para usar global"
            />
            {members && members.length > 0 && (
              <div className="sm:col-span-2">
                <Select
                  label="Vincular a miembro (opcional)"
                  name="membership_id"
                  defaultValue=""
                  options={[
                    { value: "", label: "— Sin vincular —" },
                    ...members.map((m) => ({ value: m.id, label: m.id })),
                  ]}
                />
              </div>
            )}
            <div className="sm:col-span-2 lg:col-span-4 flex">
              <Button type="submit">Agregar vendedor</Button>
            </div>
          </form>
        </div>
      </Card>

      {/* ── Sección 3: Referidos ── */}
      {canSeeReferrals && (
        <Card className="p-0">
          <div className="px-5 pt-5 pb-4">
            <h2 className="text-base font-semibold text-[var(--color-text)]">Referidos</h2>
          </div>

          {referrals && referrals.length > 0 ? (
            <Table cols={["Nombre", "Forma de pago", "Estado", "Acciones"]}>
              {referrals.map((r) => (
                <tr
                  key={r.id}
                  className="border-b border-[var(--color-border)] last:border-0 hover:bg-[var(--color-surface-hover)]"
                >
                  <Td>
                    <p className="font-medium">{r.name}</p>
                  </Td>
                  <Td>
                    <span className="text-sm">
                      {PAYMENT_TYPE_LABELS[r.payment_type] ?? r.payment_type}
                    </span>
                  </Td>
                  <Td>
                    <Badge color={r.active ? "success" : "default"}>
                      {r.active ? "Activo" : "Inactivo"}
                    </Badge>
                  </Td>
                  <Td>
                    {r.active && (
                      <form action={deactivateReferral}>
                        <input type="hidden" name="id" value={r.id} />
                        <Button variant="ghost" type="submit">Desactivar</Button>
                      </form>
                    )}
                  </Td>
                </tr>
              ))}
            </Table>
          ) : (
            <EmptyState
              title="Sin referidos"
              description="Agrega tu primer referido con el formulario de abajo."
            />
          )}

          {/* Formulario crear referido */}
          <div className="px-5 pb-5 pt-4 border-t border-[var(--color-border)]">
            <p className="mb-3 text-sm font-medium text-[var(--color-text)]">Agregar referido</p>
            <form action={saveReferral} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 items-end">
              <Field label="Nombre" name="name" required />
              <Select
                label="Forma de pago"
                name="payment_type"
                options={[
                  { value: "pct_venta",       label: "% sobre venta"        },
                  { value: "fixed_container",  label: "Fijo por contenedor"  },
                  { value: "fixed_service",    label: "Fijo por servicio"    },
                  { value: "fixed_shipment",   label: "Fijo por embarque"    },
                  { value: "negotiated",       label: "Pactado"              },
                ]}
              />
              <Field
                label="Tasa (%)"
                name="rate"
                type="number"
                min="0"
                step="0.01"
                placeholder="Ej: 5"
              />
              <Field
                label="Monto fijo"
                name="fixed_amount"
                type="number"
                min="0"
                step="0.01"
                placeholder="Ej: 100"
              />
              <Select
                label="Moneda"
                name="currency"
                defaultValue="USD"
                options={[
                  { value: "USD", label: "USD" },
                  { value: "DOP", label: "DOP" },
                ]}
              />
              <div className="flex items-end">
                <Button type="submit">Agregar referido</Button>
              </div>
            </form>
          </div>
        </Card>
      )}

      {/* ── Sección 4: Configuración de aprobación ── */}
      {isOwnerAdmin && (
        <Card>
          <h2 className="mb-4 text-base font-semibold text-[var(--color-text)]">Configuración de aprobación</h2>

          {/* Toggle: allow_self_approval */}
          <div className="flex items-center justify-between py-3 border-b border-[var(--color-border)]">
            <div>
              <p className="text-sm font-medium text-[var(--color-text)]">
                Permitir que el preparador apruebe su propia hoja
              </p>
              <p className="text-xs text-[var(--color-text-muted)]">
                Si está desactivado, el que envió no puede aprobar.
              </p>
            </div>
            <form action={saveTenantCommercialConfig} className="flex items-center gap-2">
              <input
                type="hidden"
                name="allow_self_approval"
                value={commConfig?.allow_self_approval ? "1" : "0"}
              />
              <input
                type="hidden"
                name="require_closed_before_invoice"
                value={commConfig?.require_closed_before_invoice ? "1" : "0"}
              />
              <button
                type="submit"
                name="allow_self_approval"
                value={commConfig?.allow_self_approval ? "0" : "1"}
                className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                  commConfig?.allow_self_approval
                    ? "bg-[var(--color-primary)]"
                    : "bg-[var(--color-border)]"
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 rounded-full bg-[var(--color-surface)] shadow transition-transform ${
                    commConfig?.allow_self_approval ? "translate-x-4" : "translate-x-0.5"
                  }`}
                />
              </button>
            </form>
          </div>

          {/* Toggle: require_closed_before_invoice */}
          <div className="flex items-center justify-between py-3">
            <div>
              <p className="text-sm font-medium text-[var(--color-text)]">
                Requerir hoja cerrada antes de prefacturar
              </p>
              <p className="text-xs text-[var(--color-text-muted)]">
                Si está activado, no se puede emitir prefactura con la hoja abierta.
              </p>
            </div>
            <form action={saveTenantCommercialConfig} className="flex items-center gap-2">
              <input
                type="hidden"
                name="allow_self_approval"
                value={commConfig?.allow_self_approval ? "1" : "0"}
              />
              <input
                type="hidden"
                name="require_closed_before_invoice"
                value={commConfig?.require_closed_before_invoice ? "1" : "0"}
              />
              <button
                type="submit"
                name="require_closed_before_invoice"
                value={commConfig?.require_closed_before_invoice ? "0" : "1"}
                className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                  commConfig?.require_closed_before_invoice
                    ? "bg-[var(--color-primary)]"
                    : "bg-[var(--color-border)]"
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 rounded-full bg-[var(--color-surface)] shadow transition-transform ${
                    commConfig?.require_closed_before_invoice ? "translate-x-4" : "translate-x-0.5"
                  }`}
                />
              </button>
            </form>
          </div>
        </Card>
      )}
    </div>
  );
}
