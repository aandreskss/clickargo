import { createClient } from "@/lib/supabase/server";
import { tenantFromHost } from "@/lib/tenant";
import { decode } from "@/lib/messages";
import { saveCredentials } from "@/app/actions/pre-invoices";
import { PageHeader, Card, Field, Button, Notice, Tabs } from "@/components/ui";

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

export default async function AjustesIntegracion({
  searchParams,
  params,
}: {
  searchParams: Promise<{ ok?: string; error?: string }>;
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const { ok, error } = await searchParams;
  const supabase = await createClient();
  const tenant   = await tenantFromHost();

  // Cargar credenciales existentes (solo campos no sensibles — NUNCA encrypted_payload)
  const { data: cred } = await supabase
    .from("integration_credentials")
    .select("id, provider, masked_display, last_accessed_at, updated_at")
    .eq("tenant_id", tenant.id)
    .eq("provider", "adm_cloud")
    .maybeSingle();

  return (
    <div className="space-y-6">
      <PageHeader title="Ajustes" />
      <Tabs tabs={ajustesTabs(slug)} active="integracion" />
      <Notice error={decode(error)} info={decode(ok)} />

      {/* ── Sistema ERP ── */}
      <Card>
        <h2 className="mb-1 font-semibold text-[var(--color-text)]">Sistema ERP</h2>
        <p className="mb-5 text-sm text-[var(--color-text-muted)]">
          Credenciales para enviar prefacturas automáticamente al sistema de facturación de tu empresa.
          La clave se guarda cifrada y nunca se muestra completa.
        </p>

        {cred && (
          <div className="mb-5 rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-3 text-sm">
            <p className="text-[var(--color-text-muted)]">Credencial actual</p>
            <p className="mt-1 font-mono font-semibold text-[var(--color-text)]">{cred.masked_display}</p>
            {cred.updated_at && (
              <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
                Actualizada el{" "}
                {new Date(cred.updated_at).toLocaleDateString("es-DO", {
                  day: "2-digit", month: "short", year: "numeric",
                })}
              </p>
            )}
          </div>
        )}

        <form action={saveCredentials} className="space-y-4">
          <input type="hidden" name="provider" value="adm_cloud" />

          <Field
            name="api_key"
            label={cred ? "Nueva clave API (reemplaza la actual)" : "Clave API"}
            required
            type="password"
            placeholder="Pega aquí la clave API del sistema ERP"
          />
          <Field
            name="base_url"
            label="URL base del API (opcional)"
            placeholder="https://api.tu-erp.com/v1"
          />

          <div className="pt-1">
            <Button type="submit">{cred ? "Actualizar credencial" : "Guardar credencial"}</Button>
          </div>
        </form>

        <div className="mt-6 rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-3 text-sm text-[var(--color-text-muted)]">
          <strong className="text-[var(--color-text)]">Nota operativa:</strong> La integración
          automática está en desarrollo. Por ahora, usa{" "}
          <strong>Descargar CSV</strong> o <strong>Descargar JSON</strong> en la ficha de la
          prefactura para importar manualmente los cargos en tu sistema de facturación.
        </div>
      </Card>
    </div>
  );
}
