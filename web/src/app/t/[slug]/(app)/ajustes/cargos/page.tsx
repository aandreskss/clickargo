import { createClient } from "@/lib/supabase/server";
import { decode } from "@/lib/messages";
import {
  PageHeader, Card, Notice,
  Tabs, Table, Td, Badge,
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

type ChargeType = {
  code:         string;
  name:         string;
  default_unit: string | null;
  itbis_aplica: boolean;
};

export default async function AjustesCargos({ searchParams, params }: {
  searchParams: Promise<{ ok?: string; error?: string }>;
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const { ok, error } = await searchParams;
  const supabase = await createClient();

  const { data: charges } = await supabase
    .from("charge_types")
    .select("code,name,default_unit,itbis_aplica")
    .order("code") as { data: ChargeType[] | null };

  return (
    <div className="space-y-6">
      <PageHeader title="Ajustes" />
      <Tabs tabs={ajustesTabs(slug)} active="cargos" />
      <Notice error={decode(error)} info={decode(ok)} />

      <Card className="p-0">
        <div className="px-4 pt-4 pb-2">
          <p className="text-sm text-[var(--color-text-muted)]">
            Catálogo de categorías de cargo. Fijo para todos los embarques y cotizaciones.
            Las categorías marcadas como ITBIS aplican 18% automáticamente.
          </p>
        </div>
        <Table cols={["Código", "Nombre", "Unidad por defecto", "ITBIS"]}>
          {(charges ?? []).map((c) => (
            <tr key={c.code}
              className="border-b border-[var(--color-border)] last:border-0">
              <Td><span className="font-mono text-xs font-medium">{c.code}</span></Td>
              <Td>{c.name}</Td>
              <Td className="text-[var(--color-text-muted)]">{c.default_unit ?? "—"}</Td>
              <Td>
                {c.itbis_aplica
                  ? <Badge color="info">Sí (18%)</Badge>
                  : <span className="text-xs text-[var(--color-text-muted)]">No</span>}
              </Td>
            </tr>
          ))}
        </Table>
      </Card>
    </div>
  );
}
