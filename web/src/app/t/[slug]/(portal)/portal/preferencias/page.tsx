import { Card, Notice, Badge } from "@/components/ui";
import { decode } from "@/lib/messages";
import { createClient } from "@/lib/supabase/server";
import { tenantFromHost } from "@/lib/tenant";
import { tenantBase } from "@/lib/tenant-url";
import { customerToggleNotification } from "@/app/actions/portal";

const KIND_LABELS: Record<string, string> = {
  stage_changed:  "Cambios de etapa (incluye salida y llegada)",
  eta_changed:    "Cambios de fecha estimada",
  document_added: "Nuevos documentos disponibles",
};

export default async function PortalPreferencias({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; error?: string }>;
}) {
  const { ok, error } = await searchParams;
  const supabase = await createClient();
  const tenant   = await tenantFromHost();
  const base     = await tenantBase();
  if (!tenant) return null;

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;

  // Obtener account_id del cliente
  const { data: m } = await supabase
    .from("memberships")
    .select("account_id")
    .eq("tenant_id", tenant.id)
    .eq("user_id", user.id)
    .eq("role", "customer")
    .maybeSingle();

  if (!m) return null;

  // Cargar preferencias actuales
  const { data: prefs } = await supabase
    .from("notification_preferences")
    .select("event_kind, enabled, emails")
    .eq("tenant_id", tenant.id)
    .eq("account_id", m.account_id);

  const prefMap = Object.fromEntries((prefs ?? []).map(p => [p.event_kind, p]));

  const kinds = ["stage_changed", "eta_changed", "document_added"] as const;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[var(--color-text)]">Notificaciones</h1>
        <p className="mt-1 text-sm text-[var(--color-text-muted)]">
          Activa o desactiva los avisos que recibirás por correo sobre tus embarques.
        </p>
      </div>

      <Notice info={decode(ok)} error={decode(error)} />

      <Card>
        <ul className="divide-y divide-[var(--color-border)]">
          {kinds.map((kind) => {
            const pref    = prefMap[kind];
            const enabled = pref?.enabled ?? false;
            const emails  = pref?.emails ?? [];

            return (
              <li key={kind} className="flex flex-wrap items-center justify-between gap-3 py-4">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[var(--color-text)]">
                    {KIND_LABELS[kind]}
                  </p>
                  {emails.length > 0 && (
                    <p className="mt-0.5 truncate text-xs text-[var(--color-text-muted)]">
                      {emails.join(", ")}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-3">
                  <Badge color={enabled ? "success" : "default"}>
                    {enabled ? "Activo" : "Inactivo"}
                  </Badge>
                  {/* Solo mostrar toggle si el staff ya configuró emails */}
                  {emails.length > 0 && (
                    <form action={customerToggleNotification}>
                      <input type="hidden" name="kind"    value={kind} />
                      <input type="hidden" name="enabled" value={String(!enabled)} />
                      <button
                        type="submit"
                        className="text-sm font-medium text-[var(--color-text-link)] hover:underline"
                      >
                        {enabled ? "Desactivar" : "Activar"}
                      </button>
                    </form>
                  )}
                  {emails.length === 0 && (
                    <span className="text-xs text-[var(--color-text-muted)]">
                      Sin correos configurados
                    </span>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </Card>
    </div>
  );
}
