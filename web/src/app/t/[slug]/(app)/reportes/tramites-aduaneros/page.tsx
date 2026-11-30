import Link from "next/link";
import { redirect } from "next/navigation";
import { Card, EmptyState, Table, Td, Tr } from "@/components/ui";
import { createClient } from "@/lib/supabase/server";

type ReportRow = {
  shipment_id: string;
  number: string;
  mes: string;
  direction: string | null;
  service_type: string | null;
  hbl_issued_by: string | null;
  declaracion_num: string | null;
  liquidacion_num: string | null;
  booking_date: string | null;
  container_cutoff_date: string | null;
  campos_completos: number;
  campos_total: number;
};

function mesLabel(iso: string) {
  const d = new Date(iso + "T12:00:00Z");
  return d.toLocaleDateString("es-DO", { month: "short", year: "numeric" });
}

export default async function TramitesAduanerosPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ year?: string; month?: string; direction?: string }>;
}) {
  const { slug } = await params;
  const sp = await searchParams;

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect(`/t/${slug}/login`);

  const { data: t } = await supabase.rpc("tenant_by_slug", { _slug: slug });
  const tenant = t![0];

  const { data: m } = await supabase
    .from("memberships")
    .select("is_active")
    .eq("tenant_id", tenant.id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (!m?.is_active) redirect(`/t/${slug}/login`);

  const year  = sp.year  ? parseInt(sp.year,  10) : null;
  const month = sp.month ? parseInt(sp.month, 10) : null;

  let query = supabase
    .from("report_tramites_aduaneros")
    .select("shipment_id, number, mes, direction, service_type, hbl_issued_by, declaracion_num, liquidacion_num, booking_date, container_cutoff_date, campos_completos, campos_total")
    .eq("tenant_id", tenant.id)
    .order("mes", { ascending: false })
    .limit(2000);

  if (sp.direction) query = query.eq("direction", sp.direction);

  const { data: rows } = await query;
  const list = (rows ?? []) as ReportRow[];

  const totalEmbarques = list.length;
  const totalCompletos = list.filter((r) => r.campos_completos === r.campos_total && r.campos_total > 0).length;
  const pctCompleto = totalEmbarques > 0 ? ((totalCompletos / totalEmbarques) * 100).toFixed(1) : "0.0";

  const baseUrl = `/t/${slug}/reportes/tramites-aduaneros`;
  const qParams = `slug=${slug}${year ? `&year=${year}` : ""}${month ? `&month=${month}` : ""}${sp.direction ? `&direction=${sp.direction}` : ""}`;

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <div className="flex items-center gap-2 text-sm text-[var(--color-text-muted)] mb-1">
            <Link href={`/t/${slug}/reportes`} className="hover:underline">Reportes</Link>
            <span>/</span>
            <span>Trámites aduaneros</span>
          </div>
          <h1 className="text-xl font-bold text-[var(--color-text)]">Trámites aduaneros</h1>
          <p className="text-sm text-[var(--color-text-muted)]">Solo embarques con gestión de aduana activada</p>
        </div>
        <div className="flex gap-2">
          <a href={`/api/reportes/tramites-aduaneros?${qParams}&format=csv`}  className="rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text-muted)] hover:bg-[var(--color-surface-muted)]">CSV</a>
          <a href={`/api/reportes/tramites-aduaneros?${qParams}&format=xlsx`} className="rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text-muted)] hover:bg-[var(--color-surface-muted)]">XLSX</a>
          <a href={`/api/reportes/tramites-aduaneros?${qParams}&format=xml`}  className="rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text-muted)] hover:bg-[var(--color-surface-muted)]">XML</a>
        </div>
      </div>

      <form method="GET" action={baseUrl} className="flex flex-wrap gap-2">
        <select name="year" defaultValue={sp.year ?? ""} className="rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text)]">
          <option value="">Todos los años</option>
          {[2024, 2025, 2026, 2027].map((y) => <option key={y} value={y}>{y}</option>)}
        </select>
        <select name="direction" defaultValue={sp.direction ?? ""} className="rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text)]">
          <option value="">Importación y exportación</option>
          <option value="import">Solo importación</option>
          <option value="export">Solo exportación</option>
        </select>
        <button type="submit" className="rounded-[var(--radius)] bg-[var(--color-primary)] px-4 py-2 text-sm font-semibold text-[var(--color-primary-text)] hover:bg-[var(--color-primary-hover)]">Filtrar</button>
      </form>

      {list.length === 0 ? (
        <EmptyState title="Sin embarques con gestión de aduana" description='Activa "Gestión de aduana" en la pestaña Trámites de cada embarque para que aparezca aquí.' />
      ) : (
        <>
          <div className="grid grid-cols-3 gap-4">
            {[
              { label: "Embarques aduaneros", value: totalEmbarques.toLocaleString("es-DO") },
              { label: "Trámites completos", value: totalCompletos.toLocaleString("es-DO") },
              { label: "% Completado", value: `${pctCompleto}%` },
            ].map((k) => (
              <Card key={k.label} className="text-center">
                <p className="text-xl font-bold text-[var(--color-text)]">{k.value}</p>
                <p className="text-xs text-[var(--color-text-muted)] mt-1">{k.label}</p>
              </Card>
            ))}
          </div>

          <Card>
            <h2 className="mb-3 font-semibold text-[var(--color-text)]">Detalle de trámites</h2>
            <Table cols={["Embarque", "Mes", "Dir.", "HBL", "Declaración", "Liquidación / Reserva", "Completitud"]}>
              {list.map((r) => {
                const pct = r.campos_total > 0 ? Math.round((r.campos_completos / r.campos_total) * 100) : 0;
                return (
                  <Tr key={r.shipment_id}>
                    <Td className="font-mono text-xs">
                      <Link href={`/t/${slug}/embarques/${r.shipment_id}?tab=tramites`} className="hover:underline text-[var(--color-primary)]">
                        {r.number}
                      </Link>
                    </Td>
                    <Td>{mesLabel(r.mes)}</Td>
                    <Td>{r.direction === "import" ? "IMP" : r.direction === "export" ? "EXP" : "—"}</Td>
                    <Td className="text-xs">{r.hbl_issued_by ?? "—"}</Td>
                    <Td className="font-mono text-xs">{r.declaracion_num ?? "—"}</Td>
                    <Td className="font-mono text-xs">{r.direction === "import" ? (r.liquidacion_num ?? "—") : (r.booking_date ?? "—")}</Td>
                    <Td>
                      <span className={`text-xs font-medium ${pct === 100 ? "text-[var(--color-success-text)]" : pct >= 50 ? "text-[var(--color-warning-text,var(--color-text-muted))]" : "text-[var(--color-error-text)]"}`}>
                        {r.campos_completos}/{r.campos_total} ({pct}%)
                      </span>
                    </Td>
                  </Tr>
                );
              })}
            </Table>
          </Card>
        </>
      )}
    </div>
  );
}
