import Link from "next/link";
import { redirect } from "next/navigation";
import { Card, EmptyState, Table, Td, Tr } from "@/components/ui";
import { BarChart } from "@/components/report-chart";
import type { BarItem } from "@/components/report-chart";
import { createClient } from "@/lib/supabase/server";

type ReportRow = {
  mes: string;
  account_id: string;
  cliente: string | null;
  mode: string | null;
  direction: string | null;
  service_type: string | null;
  conteo: number;
  entregados: number;
};

function mesLabel(iso: string) {
  const d = new Date(iso + "T12:00:00Z");
  return d.toLocaleDateString("es-DO", { month: "short", year: "numeric" });
}

export default async function EmbarquesPorClientePage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ year?: string; month?: string; mode?: string; direction?: string }>;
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
    .from("report_embarques_por_cliente")
    .select("mes, account_id, cliente, mode, direction, service_type, conteo, entregados")
    .eq("tenant_id", tenant.id)
    .order("mes", { ascending: false })
    .limit(2000);

  if (year) query = query.gte("mes", `${year}-01-01`).lte("mes", `${year}-12-31`);
  if (year && month) {
    const pad = String(month).padStart(2, "0");
    query = query.gte("mes", `${year}-${pad}-01`).lte("mes", `${year}-${pad}-31`);
  }
  if (sp.mode) query = query.eq("mode", sp.mode);
  if (sp.direction) query = query.eq("direction", sp.direction);

  const { data: rows } = await query;
  const list = (rows ?? []) as ReportRow[];

  // Agrupar por cliente para gráfico
  const clientMap = new Map<string, { label: string; conteo: number; entregados: number }>();
  for (const r of list) {
    const key = r.cliente ?? r.account_id.slice(0, 8);
    if (!clientMap.has(key)) clientMap.set(key, { label: key, conteo: 0, entregados: 0 });
    const g = clientMap.get(key)!;
    g.conteo     += Number(r.conteo);
    g.entregados += Number(r.entregados);
  }
  const groups = [...clientMap.values()].sort((a, b) => b.conteo - a.conteo);

  const totalConteo     = groups.reduce((a, g) => a + g.conteo, 0);
  const totalEntregados = groups.reduce((a, g) => a + g.entregados, 0);
  const pctEntrega = totalConteo > 0 ? ((totalEntregados / totalConteo) * 100).toFixed(1) : "0.0";

  const chartItems: BarItem[] = groups.slice(0, 15).map((g) => ({
    label: g.label,
    value: g.conteo,
    color: "var(--color-chart-1)",
  }));

  const baseUrl = `/t/${slug}/reportes/embarques-por-cliente`;
  const qParams = `slug=${slug}${year ? `&year=${year}` : ""}${month ? `&month=${month}` : ""}${sp.mode ? `&mode=${sp.mode}` : ""}${sp.direction ? `&direction=${sp.direction}` : ""}`;

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <div className="flex items-center gap-2 text-sm text-[var(--color-text-muted)] mb-1">
            <Link href={`/t/${slug}/reportes`} className="hover:underline">Reportes</Link>
            <span>/</span>
            <span>Embarques por cliente</span>
          </div>
          <h1 className="text-xl font-bold text-[var(--color-text)]">Embarques por cliente</h1>
        </div>
        <div className="flex gap-2">
          <a href={`/api/reportes/embarques-por-cliente?${qParams}&format=csv`}  className="rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text-muted)] hover:bg-[var(--color-surface-muted)]">CSV</a>
          <a href={`/api/reportes/embarques-por-cliente?${qParams}&format=xlsx`} className="rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text-muted)] hover:bg-[var(--color-surface-muted)]">XLSX</a>
          <a href={`/api/reportes/embarques-por-cliente?${qParams}&format=xml`}  className="rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text-muted)] hover:bg-[var(--color-surface-muted)]">XML</a>
        </div>
      </div>

      <form method="GET" action={baseUrl} className="flex flex-wrap gap-2">
        <select name="year" defaultValue={sp.year ?? ""} className="rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text)]">
          <option value="">Todos los años</option>
          {[2024, 2025, 2026, 2027].map((y) => <option key={y} value={y}>{y}</option>)}
        </select>
        <select name="month" defaultValue={sp.month ?? ""} className="rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text)]">
          <option value="">Todos los meses</option>
          {Array.from({ length: 12 }, (_, i) => i + 1).map((mo) => (
            <option key={mo} value={mo}>{new Date(2000, mo - 1).toLocaleDateString("es-DO", { month: "long" })}</option>
          ))}
        </select>
        <select name="mode" defaultValue={sp.mode ?? ""} className="rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text)]">
          <option value="">Todos los modos</option>
          <option value="ocean">Marítimo</option>
          <option value="air">Aéreo</option>
        </select>
        <select name="direction" defaultValue={sp.direction ?? ""} className="rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text)]">
          <option value="">Todas las direcciones</option>
          <option value="import">Importación</option>
          <option value="export">Exportación</option>
        </select>
        <button type="submit" className="rounded-[var(--radius)] bg-[var(--color-primary)] px-4 py-2 text-sm font-semibold text-[var(--color-primary-text)] hover:bg-[var(--color-primary-hover)]">Filtrar</button>
      </form>

      {list.length === 0 ? (
        <EmptyState title="Sin embarques en el período" description="Los embarques con cliente asignado aparecen en este reporte." />
      ) : (
        <>
          <div className="grid grid-cols-3 gap-4">
            {[
              { label: "Total embarques", value: totalConteo.toLocaleString("es-DO") },
              { label: "Entregados", value: totalEntregados.toLocaleString("es-DO") },
              { label: "% Entrega", value: `${pctEntrega}%` },
            ].map((k) => (
              <Card key={k.label} className="text-center">
                <p className="text-xl font-bold text-[var(--color-text)]">{k.value}</p>
                <p className="text-xs text-[var(--color-text-muted)] mt-1">{k.label}</p>
              </Card>
            ))}
          </div>

          <Card>
            <BarChart items={chartItems} title="Embarques por cliente" formatValue={(n) => n.toLocaleString("es-DO")} />
          </Card>

          <Card>
            <h2 className="mb-3 font-semibold text-[var(--color-text)]">Detalle</h2>
            <Table cols={["Mes", "Cliente", "Modo", "Dirección", "Tipo serv.", "Conteo", "Entregados"]}>
              {list.map((r, i) => (
                <Tr key={i}>
                  <Td>{mesLabel(r.mes)}</Td>
                  <Td>{r.cliente ?? "—"}</Td>
                  <Td>{r.mode === "ocean" ? "Marítimo" : r.mode === "air" ? "Aéreo" : r.mode ?? "—"}</Td>
                  <Td>{r.direction === "import" ? "Importación" : r.direction === "export" ? "Exportación" : r.direction ?? "—"}</Td>
                  <Td>{r.service_type ?? "—"}</Td>
                  <Td className="text-right">{r.conteo}</Td>
                  <Td className="text-right">{r.entregados}</Td>
                </Tr>
              ))}
            </Table>
          </Card>
        </>
      )}
    </div>
  );
}
