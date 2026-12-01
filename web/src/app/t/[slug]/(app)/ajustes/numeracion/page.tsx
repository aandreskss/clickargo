import { createClient } from "@/lib/supabase/server";
import { tenantFromHost } from "@/lib/tenant";
import { decode } from "@/lib/messages";
import { updateCounter } from "@/app/actions/settings";
import { PageHeader, Card, Field, Button, Notice, Tabs, Table, Td } from "@/components/ui";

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

const COUNTER_DEFS = [
  { key: "quotes",     label: "Cotizaciones",  defaultPrefix: "COT-" },
  { key: "shipments",  label: "Embarques",     defaultPrefix: "EMB-" },
  { key: "prefactura", label: "Prefacturas",   defaultPrefix: "PF-"  },
] as const;

export default async function AjustesNumeracion({ searchParams, params }: {
  searchParams: Promise<{ ok?: string; error?: string }>;
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const { ok, error } = await searchParams;
  const supabase = await createClient();
  const tenant   = await tenantFromHost();

  const { data: t } = await supabase
    .from("tenants").select("settings").eq("id", tenant.id).maybeSingle();

  const countersSettings = ((t?.settings as Record<string, unknown>)?.counters ?? {}) as Record<string, {
    prefix: string; next_value: number;
  }>;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Ajustes"
        subtitle="Configura el prefijo y el próximo número para cada tipo de documento."
      />
      <Tabs tabs={ajustesTabs(slug)} active="numeracion" />
      <Notice error={decode(error)} info={decode(ok)} />

      <Card className="p-0">
        <Table cols={["Documento", "Configuración"]}>
          {COUNTER_DEFS.map((def) => {
            const saved      = countersSettings[def.key];
            const prefix     = saved?.prefix     ?? def.defaultPrefix;
            const next_value = (saved?.next_value ?? 0) + 1;
            return (
              <tr key={def.key} className="border-b border-[var(--color-border)] last:border-0">
                <Td>
                  <p className="font-medium">{def.label}</p>
                  <p className="text-xs text-[var(--color-text-muted)]">
                    Próximo: {prefix}{String(next_value).padStart(6, "0")}
                  </p>
                </Td>
                <Td>
                  <form action={updateCounter} className="flex flex-wrap items-center gap-2">
                    <input type="hidden" name="key" value={def.key} />
                    <label className="flex items-center gap-1 text-xs text-[var(--color-text-muted)]">
                      Prefijo
                      <input
                        name="prefix"
                        defaultValue={prefix}
                        maxLength={10}
                        className="ml-1 w-20 rounded-[var(--radius)] border border-[var(--color-border)] px-2 py-1.5 text-sm text-[var(--color-text)] outline-none focus:border-[var(--color-border-focus)]"
                      />
                    </label>
                    <label className="flex items-center gap-1 text-xs text-[var(--color-text-muted)]">
                      Siguiente #
                      <input
                        name="next_value"
                        type="number"
                        min={1}
                        max={999999}
                        defaultValue={next_value}
                        className="ml-1 w-20 rounded-[var(--radius)] border border-[var(--color-border)] px-2 py-1.5 text-sm text-[var(--color-text)] outline-none focus:border-[var(--color-border-focus)]"
                      />
                    </label>
                    <Button variant="secondary" type="submit">Guardar</Button>
                  </form>
                </Td>
              </tr>
            );
          })}
        </Table>
      </Card>
    </div>
  );
}
