import { createClient } from "@/lib/supabase/server";
import { decode } from "@/lib/messages";
import { reviewCatalogProposal } from "@/app/actions/admin-catalog";
import { Button, Card, Notice, Table, Td, Badge } from "@/components/ui";

const STATUS_LABELS: Record<string, string> = {
  pending:  "Pendiente",
  approved: "Aprobada",
  rejected: "Rechazada",
};

const TYPE_LABELS: Record<string, string> = {
  port:     "Puerto",
  airport:  "Aeropuerto",
  airline:  "Aerolínea",
  carrier:  "Naviera",
  incoterm: "Incoterm",
};

export default async function AdminPropuestas({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; error?: string }>;
}) {
  const { ok, error } = await searchParams;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: profile } = await supabase
    .from("profiles").select("is_superadmin").eq("id", user!.id).maybeSingle();

  if (!profile?.is_superadmin) {
    return (
      <main className="p-6">
        <p className="text-sm text-red-600">Sin permiso de superadmin.</p>
      </main>
    );
  }

  const { data: proposals } = await supabase
    .from("catalog_proposals")
    .select(`
      id, entry_type, code, name, status, created_at, reviewer_notes,
      tenants!catalog_proposals_tenant_id_fkey(name)
    `)
    .order("status")
    .order("created_at", { ascending: false })
    .limit(200);

  const pending  = (proposals ?? []).filter((p) => p.status === "pending");
  const resolved = (proposals ?? []).filter((p) => p.status !== "pending");

  return (
    <main className="mx-auto max-w-4xl space-y-6 p-6">
      <header className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-[var(--color-text)]">
          Catálogo — Propuestas
          {pending.length > 0 && (
            <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-sm font-medium text-amber-800">
              {pending.length} pendientes
            </span>
          )}
        </h1>
        <nav className="flex gap-4 text-sm">
          <a href="/admin" className="text-[var(--color-text-muted)] hover:underline">Empresas</a>
          <a href="/admin/catalogo/aerolineas" className="text-[var(--color-text-muted)] hover:underline">Aerolíneas</a>
          <a href="/admin/catalogo/aeropuertos" className="text-[var(--color-text-muted)] hover:underline">Aeropuertos</a>
        </nav>
      </header>

      <Notice error={decode(error)} info={decode(ok)} />

      {/* Pendientes */}
      <Card>
        <h2 className="mb-4 text-base font-semibold text-[var(--color-text)]">
          Pendientes de revisión ({pending.length})
        </h2>
        {pending.length === 0 ? (
          <p className="text-sm text-[var(--color-text-muted)]">No hay propuestas pendientes.</p>
        ) : (
          <div className="space-y-4">
            {pending.map((p) => {
              const tenant = (p.tenants as unknown as { name: string } | null);
              return (
                <div key={p.id} className="rounded border border-[var(--color-border)] p-4">
                  <div className="mb-3">
                    <p className="font-medium text-[var(--color-text)]">
                      {TYPE_LABELS[p.entry_type] ?? p.entry_type}: {p.name}
                      {p.code && <span className="ml-2 text-sm text-[var(--color-text-muted)]">({p.code})</span>}
                    </p>
                    <p className="text-xs text-[var(--color-text-muted)]">
                      Empresa: {tenant?.name ?? "—"} ·{" "}
                      {new Date(p.created_at).toLocaleDateString("es-DO")}
                    </p>
                  </div>
                  <div className="flex gap-3">
                    <form action={reviewCatalogProposal} className="flex gap-2 items-end">
                      <input type="hidden" name="proposal_id" value={p.id} />
                      <input type="hidden" name="action" value="approve" />
                      <div>
                        <label className="block mb-1 text-xs text-[var(--color-text-muted)]">Notas (opcional)</label>
                        <input name="reviewer_notes"
                          className="rounded border border-[var(--color-border)] bg-[var(--color-surface)] px-2 py-1 text-xs focus:outline-none"
                          placeholder="Agregar al catálogo global" />
                      </div>
                      <Button type="submit">Aprobar</Button>
                    </form>
                    <form action={reviewCatalogProposal} className="flex gap-2 items-end">
                      <input type="hidden" name="proposal_id" value={p.id} />
                      <input type="hidden" name="action" value="reject" />
                      <div>
                        <label className="block mb-1 text-xs text-[var(--color-text-muted)]">Motivo del rechazo</label>
                        <input name="reviewer_notes"
                          className="rounded border border-[var(--color-border)] bg-[var(--color-surface)] px-2 py-1 text-xs focus:outline-none"
                          placeholder="Ya existe / código incorrecto / ..." />
                      </div>
                      <Button type="submit" variant="ghost">Rechazar</Button>
                    </form>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* Historial */}
      {resolved.length > 0 && (
        <Card>
          <h2 className="mb-4 text-base font-semibold text-[var(--color-text)]">
            Historial ({resolved.length})
          </h2>
          <Table cols={["Empresa", "Tipo", "Nombre", "Código", "Estado", "Notas"]}>
            {resolved.map((p) => {
              const tenant = (p.tenants as unknown as { name: string } | null);
              return (
                <tr key={p.id}>
                  <Td>{tenant?.name ?? "—"}</Td>
                  <Td>{TYPE_LABELS[p.entry_type] ?? p.entry_type}</Td>
                  <Td>{p.name}</Td>
                  <Td>{p.code ?? "—"}</Td>
                  <Td>
                    <Badge color={p.status === "approved" ? "success" : "danger"}>
                      {STATUS_LABELS[p.status] ?? p.status}
                    </Badge>
                  </Td>
                  <Td>{p.reviewer_notes ?? "—"}</Td>
                </tr>
              );
            })}
          </Table>
        </Card>
      )}
    </main>
  );
}
