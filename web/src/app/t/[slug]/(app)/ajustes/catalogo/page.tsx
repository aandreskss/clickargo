import { createClient }  from "@/lib/supabase/server";
import { tenantFromHost } from "@/lib/tenant";
import { decode }         from "@/lib/messages";
import {
  saveTenantCatalogEntry,
  deleteTenantCatalogEntry,
  saveCatalogProposal,
} from "@/app/actions/catalogs";
import {
  PageHeader, Card, Field, Select, Button,
  Notice, Tabs, Table, Td, EmptyState, Badge,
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

const ENTRY_TYPES = [
  { value: "airport",  label: "Aeropuerto"  },
  { value: "airline",  label: "Aerolínea"   },
  { value: "port",     label: "Puerto"      },
  { value: "carrier",  label: "Naviera"     },
  { value: "incoterm", label: "Incoterm"    },
];

const STATUS_LABELS: Record<string, string> = {
  pending:  "Pendiente",
  approved: "Aprobada",
  rejected: "Rechazada",
};

const STATUS_COLORS: Record<string, "default" | "success" | "danger" | "warning"> = {
  pending:  "warning",
  approved: "success",
  rejected: "danger",
};

export default async function AjustesCatalogo({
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

  const [
    { data: entries },
    { data: proposals },
    { data: airports },
    { data: airlines },
  ] = await Promise.all([
    supabase
      .from("tenant_catalog_entries")
      .select("id, entry_type, code, name, active, created_at")
      .eq("tenant_id", tenant.id)
      .eq("active", true)
      .order("entry_type")
      .order("name"),
    supabase
      .from("catalog_proposals")
      .select("id, entry_type, code, name, status, created_at, reviewer_notes")
      .eq("tenant_id", tenant.id)
      .order("created_at", { ascending: false })
      .limit(20),
    supabase
      .from("airports")
      .select("iata_code, name, city, country_code")
      .eq("active", true)
      .order("iata_code")
      .limit(500),
    supabase
      .from("airlines")
      .select("iata_code, name, country_code")
      .eq("active", true)
      .order("name")
      .limit(500),
  ]);

  const entryTypeMap = Object.fromEntries(ENTRY_TYPES.map((t) => [t.value, t.label]));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Ajustes"
        subtitle="Administra tu catálogo propio y propón entradas al catálogo global."
      />
      <Tabs tabs={ajustesTabs(slug)} active="catalogo" />
      <Notice error={decode(error)} info={decode(ok)} />

      {/* ── Catálogo global (solo lectura) ── */}
      <Card>
        <h2 className="mb-1 text-base font-semibold text-[var(--color-text)]">Catálogo global — Aeropuertos</h2>
        <p className="mb-4 text-sm text-[var(--color-text-muted)]">
          Aeropuertos disponibles en la plataforma. Administrado por el superadmin.
        </p>
        {airports && airports.length > 0 ? (
          <div className="max-h-48 overflow-y-auto">
            <Table cols={["Código IATA", "Nombre", "Ciudad", "País"]}>
              {airports.map((a) => (
                <tr key={a.iata_code}>
                  <Td><code className="text-xs">{a.iata_code}</code></Td>
                  <Td>{a.name}</Td>
                  <Td>{a.city ?? "—"}</Td>
                  <Td>{a.country_code ?? "—"}</Td>
                </tr>
              ))}
            </Table>
          </div>
        ) : (
          <p className="text-sm text-[var(--color-text-muted)]">Sin aeropuertos en el catálogo global.</p>
        )}
      </Card>

      <Card>
        <h2 className="mb-1 text-base font-semibold text-[var(--color-text)]">Catálogo global — Aerolíneas</h2>
        <p className="mb-4 text-sm text-[var(--color-text-muted)]">
          Aerolíneas disponibles en la plataforma.
        </p>
        {airlines && airlines.length > 0 ? (
          <div className="max-h-48 overflow-y-auto">
            <Table cols={["Código IATA", "Nombre", "País"]}>
              {airlines.map((a) => (
                <tr key={a.iata_code}>
                  <Td><code className="text-xs">{a.iata_code}</code></Td>
                  <Td>{a.name}</Td>
                  <Td>{a.country_code ?? "—"}</Td>
                </tr>
              ))}
            </Table>
          </div>
        ) : (
          <p className="text-sm text-[var(--color-text-muted)]">Sin aerolíneas en el catálogo global.</p>
        )}
      </Card>

      {/* ── Catálogo propio ── */}
      <Card>
        <h2 className="mb-1 text-base font-semibold text-[var(--color-text)]">Mi catálogo</h2>
        <p className="mb-4 text-sm text-[var(--color-text-muted)]">
          Entradas propias de tu empresa, visibles solo para tu equipo.
        </p>

        <form action={saveTenantCatalogEntry} className="mb-4 grid gap-3 sm:grid-cols-4 items-end">
          <Select name="entry_type" label="Tipo" options={ENTRY_TYPES} />
          <Field  name="code"       label="Código" placeholder="Ej: SDQ-2, MSC, ACME" />
          <Field  name="name"       label="Nombre" placeholder="Ej: Aeropuerto Las Américas 2" />
          <Button type="submit">Agregar</Button>
        </form>

        {!entries || entries.length === 0 ? (
          <EmptyState
            title="Sin entradas propias"
            description="Agrega puertos, aeropuertos, aerolíneas o navieras que no estén en el catálogo global."
          />
        ) : (
          <Table cols={["Tipo", "Código", "Nombre", ""]}>
            {entries.map((e) => (
              <tr key={e.id}>
                <Td>{entryTypeMap[e.entry_type] ?? e.entry_type}</Td>
                <Td><code className="text-xs">{e.code}</code></Td>
                <Td>{e.name}</Td>
                <Td>
                  <form action={deleteTenantCatalogEntry}>
                    <input type="hidden" name="id" value={e.id} />
                    <button type="submit" className="text-xs text-red-600 hover:underline">
                      Eliminar
                    </button>
                  </form>
                </Td>
              </tr>
            ))}
          </Table>
        )}
      </Card>

      {/* ── Proponer al catálogo global ── */}
      <Card>
        <h2 className="mb-1 text-base font-semibold text-[var(--color-text)]">Proponer al catálogo global</h2>
        <p className="mb-4 text-sm text-[var(--color-text-muted)]">
          Si necesitas una aerolínea, aeropuerto u otro elemento que no está en el catálogo,
          propónlo aquí. El equipo de ClicKargo lo revisará y lo agregará si es válido.
        </p>

        <form action={saveCatalogProposal} className="grid gap-3 sm:grid-cols-4 items-end">
          <Select name="entry_type" label="Tipo" options={ENTRY_TYPES} />
          <Field  name="code"       label="Código (opcional)" required={false} placeholder="Ej: IATA code" />
          <Field  name="name"       label="Nombre" placeholder="Ej: Caribbean Airlines" />
          <Button type="submit">Enviar propuesta</Button>
        </form>

        {/* Propuestas enviadas */}
        {proposals && proposals.length > 0 && (
          <div className="mt-6">
            <h3 className="mb-2 text-sm font-medium text-[var(--color-text)]">Mis propuestas</h3>
            <Table cols={["Tipo", "Nombre", "Estado", "Notas"]}>
              {proposals.map((p) => (
                <tr key={p.id}>
                  <Td>{entryTypeMap[p.entry_type] ?? p.entry_type}</Td>
                  <Td>{p.name}{p.code ? ` (${p.code})` : ""}</Td>
                  <Td>
                    <Badge color={STATUS_COLORS[p.status]}>
                      {STATUS_LABELS[p.status] ?? p.status}
                    </Badge>
                  </Td>
                  <Td>{p.reviewer_notes ?? "—"}</Td>
                </tr>
              ))}
            </Table>
          </div>
        )}
      </Card>
    </div>
  );
}
