import { createClient }   from "@/lib/supabase/server";
import { tenantFromHost } from "@/lib/tenant";
import { decode }         from "@/lib/messages";
import { saveTenantFinancialConfig, saveVendorCommissionConfig } from "@/app/actions/cost-sheets";
import { PageHeader, Card, Field, Select, Button, Notice, Tabs } from "@/components/ui";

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

const RULE_LABELS: Record<string, string> = {
  pct_facturacion:   "% sobre la venta total",
  impuesto_bancario: "% impuesto bancario sobre pago al proveedor",
  fee_bancario_fijo: "Fee bancario fijo por transacción",
  fee_internacional: "Fee de transferencia internacional (fijo)",
  comision_referido: "% de ganancia para referidos externos (prerrellena al agregar línea referral)",
};

const RULE_KEYS = [
  "pct_facturacion",
  "impuesto_bancario",
  "fee_bancario_fijo",
  "fee_internacional",
  "comision_referido",
] as const;

type RuleRow = {
  id:           string;
  rule_key:     string;
  enabled:      boolean;
  rate:         number | null;
  fixed_amount: number | null;
  currency:     string | null;
  label:        string;
};

function RuleForm({ rule, action }: { rule: Partial<RuleRow> & { rule_key: string }; action: (f: FormData) => void }) {
  const isFixedType = rule.rule_key === "fee_bancario_fijo" || rule.rule_key === "fee_internacional";
  const isPct = !isFixedType;

  return (
    <form action={action} className="grid gap-3 sm:grid-cols-4 items-end">
      <input type="hidden" name="rule_key" value={rule.rule_key} />

      {/* Habilitado */}
      <div className="flex items-center gap-2">
        <input
          type="checkbox"
          name="enabled"
          value="1"
          id={`enabled_${rule.rule_key}`}
          defaultChecked={rule.enabled ?? false}
          className="h-4 w-4 rounded border-[var(--color-border)] accent-[var(--color-primary)]"
        />
        <label htmlFor={`enabled_${rule.rule_key}`} className="text-sm text-[var(--color-text)]">
          Habilitado
        </label>
      </div>

      {/* Tasa o monto */}
      {isPct ? (
        <Field
          name="rate"
          label={rule.rule_key === "comision_referido" ? "% default referidos" : "Tasa (%)"}
          type="number"
          min="0"
          step="0.01"
          defaultValue={rule.rate?.toString() ?? ""}
          placeholder="Ej: 3"
        />
      ) : (
        <Field
          name="fixed_amount"
          label="Monto fijo"
          type="number"
          min="0"
          step="0.01"
          defaultValue={rule.fixed_amount?.toString() ?? ""}
          placeholder="Ej: 65"
        />
      )}

      {/* Moneda (solo para fees fijos) */}
      {isFixedType ? (
        <Select
          name="currency"
          label="Moneda"
          defaultValue={rule.currency ?? "USD"}
          options={[
            { value: "USD", label: "USD" },
            { value: "DOP", label: "DOP" },
          ]}
        />
      ) : (
        <div />
      )}

      <input type="hidden" name="label" value={rule.label ?? ""} />
      <Button type="submit" variant="secondary">Guardar</Button>
    </form>
  );
}

export default async function AjustesFinanzas({
  searchParams,
  params,
}: {
  searchParams: Promise<{ ok?: string; error?: string }>;
  params:       Promise<{ slug: string }>;
}) {
  const { slug }    = await params;
  const { ok, error } = await searchParams;
  const supabase    = await createClient();
  const tenant      = await tenantFromHost();

  // Reglas financieras actuales
  const { data: rawRules } = await supabase
    .from("tenant_financial_config")
    .select("id, rule_key, enabled, rate, fixed_amount, currency, label")
    .eq("tenant_id", tenant.id);

  const ruleMap: Record<string, RuleRow> = {};
  for (const r of rawRules ?? []) ruleMap[r.rule_key] = r as RuleRow;

  // Comisiones de vendedores internos
  const { data: members } = await supabase
    .from("memberships")
    .select("id, role, is_active, profiles(full_name), vendor_commission_config(commission_type, rate, trigger_event)")
    .eq("tenant_id", tenant.id)
    .eq("is_active", true)
    .not("role", "in", "(customer,customs_broker)")
    .order("role");

  return (
    <div className="space-y-6">
      <PageHeader
        title="Ajustes"
        subtitle="Configura las reglas financieras y comisiones de tu empresa."
      />
      <Tabs tabs={ajustesTabs(slug)} active="finanzas" />
      <Notice error={decode(error)} info={decode(ok)} />

      {/* ── Reglas financieras ── */}
      <Card>
        <h2 className="mb-1 text-base font-semibold text-[var(--color-text)]">Costos financieros automáticos</h2>
        <p className="mb-5 text-sm text-[var(--color-text-muted)]">
          Al aplicar costos financieros en la hoja de costos, el sistema usará estas reglas para
          generar líneas automáticas. Deja la tasa en 0 o deshabilita para omitir una regla.
        </p>

        <div className="space-y-6 divide-y divide-[var(--color-border)]">
          {RULE_KEYS.map((key) => {
            const rule = ruleMap[key] ?? { rule_key: key, enabled: false, rate: null, fixed_amount: null, currency: null, label: "" };
            return (
              <div key={key} className="pt-5 first:pt-0">
                <p className="mb-3 text-sm font-medium text-[var(--color-text)]">
                  {RULE_LABELS[key]}
                </p>
                <RuleForm rule={rule} action={saveTenantFinancialConfig} />
              </div>
            );
          })}
        </div>
      </Card>

      {/* ── Comisiones de vendedores internos ── */}
      <Card>
        <h2 className="mb-1 text-base font-semibold text-[var(--color-text)]">Comisiones de vendedores internos</h2>
        <p className="mb-4 text-sm text-[var(--color-text-muted)]">
          Configura el tipo y porcentaje de comisión para cada miembro del equipo.
          Si no se configura, el miembro hereda el campo <code className="text-xs">commission_rate</code> de su membresía.
        </p>

        {!members || members.length === 0 ? (
          <p className="text-sm text-[var(--color-text-muted)]">No hay miembros activos en el equipo.</p>
        ) : (
          <div className="space-y-6 divide-y divide-[var(--color-border)]">
            {members.map((m) => {
              const vcc = (m.vendor_commission_config as Array<{ commission_type: string; rate: number; trigger_event: string }> | null)?.[0];
              const name = (m.profiles as unknown as { full_name: string } | null)?.full_name ?? "Sin nombre";
              return (
                <div key={m.id} className="pt-5 first:pt-0">
                  <p className="mb-3 text-sm font-medium text-[var(--color-text)]">
                    {name}{" "}
                    <span className="text-xs font-normal text-[var(--color-text-muted)]">({m.role})</span>
                  </p>
                  <form action={saveVendorCommissionConfig} className="grid gap-3 sm:grid-cols-4 items-end">
                    <input type="hidden" name="membership_id" value={m.id} />
                    <Select
                      name="commission_type"
                      label="Tipo"
                      defaultValue={vcc?.commission_type ?? "pct_profit"}
                      options={[
                        { value: "pct_profit", label: "% de ganancia" },
                        { value: "pct_venta",  label: "% de venta"    },
                        { value: "fixed",      label: "Monto fijo USD" },
                      ]}
                    />
                    <Field
                      name="rate"
                      label="Tasa / Monto"
                      type="number"
                      min="0"
                      step="0.01"
                      defaultValue={vcc?.rate?.toString() ?? ""}
                      placeholder="Ej: 15"
                    />
                    <Select
                      name="trigger_event"
                      label="Momento de cálculo"
                      defaultValue={vcc?.trigger_event ?? "on_close"}
                      options={[
                        { value: "on_close",   label: "Al cerrar hoja"    },
                        { value: "on_invoice", label: "Al facturar"       },
                        { value: "on_collect", label: "Al cobrar"         },
                      ]}
                    />
                    <Button type="submit" variant="secondary">Guardar</Button>
                  </form>
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
}
