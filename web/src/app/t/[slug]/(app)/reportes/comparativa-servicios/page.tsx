import Link from "next/link";
import { redirect } from "next/navigation";
import { Card, EmptyState, Table, Td, Tr } from "@/components/ui";
import { BarChart } from "@/components/report-chart";
import type { BarItem } from "@/components/report-chart";
import { createClient } from "@/lib/supabase/server";

type ReportRow = {
  mes: string;
  mode: string | null;
  direction: string | null;
  service_type: string | null;
  total: number;
  completados: number;
  entregados_tarde: number;
  avg_dias_retraso: number | null;
};

function mesLabel(iso: string) {
  const d = new Date(iso + "T12:00:00Z");
  return d.toLocaleDateString("es-DO", { month: "short", year: "numeric" });
}
function pctStr(num: number, den: number) {
  if (den === 0) return "—";
  return `${((num / den) * 100).toFixed(1)}%`;
}

export default async function ComparativaServiciosPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ year?: string; mode?: string; direction?: string }>;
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

  const year = sp.year ? parseInt(sp.year, 10) : null;

  let query = supabase
    .from("report_comparativa_servicios")
    .select("mes, mode, direction, service_type, total, completados, entregados_tarde, avg_dias_retraso")
    .eq("tenant_id", tenant.id)
    .order("mes", { ascending: false })
    .limit(2000);

  if (year) query = query.gte("mes", `${year}-01-01`).lte("mes", `${year}-12-31`);
  if (sp.mode) query = query.eq("mode", sp.mode);
  if (sp.direction) query = query.eq("direction", sp.direction);

  const { data: rows } = await query;
  const list = (rows ?? []) as ReportRow[];

  // Agrupar por mode + direction para gráfico
  const modeMap = new Map<string, { label: string; total: number; tarde: number }>();
  for (const r of list) {
    const modeLabel = r.mode === "ocean" ? "Marítimo" : r.mode === "air" ? "Aéreo" : (r.mode ?? "—");
    const dirLabel  = r.direction === "import" ? "IMP" : r.direction === "export" ? "EXP" : "";
    const key = dirLabel ? `${modeLabel} ${dirLabel}` : modeLabel;
    if (!modeMap.has(key)) modeMap.set(key, { label: key, total: 0, tarde: 0 });
    const g = modeMap.get(key)!;
    g.total += Number(r.total);
    g.tarde += Number(r.entregados_tarde);
  }
  const groups = [...modeMap.values()].sort((a, b) => b.total - a.total);

  const totalGlobal     = groups.reduce((a, g) => a + g.total, 0);
  const totalCompletados = list.reduce((a, r) => a + Number(r.completados), 0);
  const totalTarde      = groups.reduce((a, g) => a + g.tarde, 0);

  const chartItems: BarItem[] = groups.slice(0, 12).map((g) => ({
    label: g.label,
    value: g.total,
    color: "var(--color-chart-1)",
  }));

  const baseUrl = `/t/${slug}/reportes/comparativa-servicios`;
  const qParams = `slug=${slug}${year ? `&year=${year}` : ""}${sp.mode ? `&mode=${sp.mode}` : ""}${sp.direction ? `&direction=${sp.direction}` : ""}`;

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <div className="flex items-center gap-2 text-sm text-[var(--color-text-muted)] mb-1">
            <Link href={`/t/${slug}/reportes`} className="hover:underline">Reportes</Link>
            <span>/</span>
            <span>Comparativa de servicios</span>
          </div>
          <h1 className="text-xl font-bold text-[var(--color-text)]">Comparativa de servicios</h1>
        </div>
        <div className="flex gap-2">
          <a href={`/api/reportes/comparativa-servicios?${qParams}&format=csv`}  className="rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text-muted)] hover:bg-[var(--color-surface-muted)]">CSV</a>
          <a href={`/api/reportes/comparativa-servicios?${qParams}&format=xlsx`} className="rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text-muted)] hover:bg-[var(--color-surface-muted)]">XLSX</a>
          <a href={`/api/reportes/comparativa-servicios?${qParams}&format=xml`}  className="rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text-muted)] hover:bg-[var(--color-surface-muted)]">XML</a>
        </div>
      </div>

      <form method="GET" action={baseUrl} className="flex flex-wrap gap-2">
        <select name="year" defaultValue={sp.year ?? ""} className="rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text)]">
          <option value="">Todos los años</option>
          {[2024, 2025, 2026, 2027].map((y) => <option key={y} value={y}>{y}</option>)}
        </select>
        <select name="mode" defaultValue={sp.mode ?? ""} className="rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text)]">
          <option value="">Todos los modos</option>
          <option value="ocean">Marítimo</option>
          <option value="air">Aéreo</option>
        </select>
        <select name="direction" defaultValue={sp.direction ?? ""} className="rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text)]">
          <option value="">Importación y exportación</option>
          <option value="import">Importación</option>
          <option value="export">Exportación</option>
        </select>
        <button type="submit" className="rounded-[var(--radius)] bg-[var(--color-primary)] px-4 py-2 text-sm font-semibold text-[var(--color-primary-text)] hover:bg-[var(--color-primary-hover)]">Filtrar</button>
      </form>

      {list.length === 0 ? (
        <EmptyState title="Sin datos en el período" description="Los embarques con modo y dirección asignados aparecen en esta comparativa." />
      ) : (
        <>
          <div className="grid grid-cols-3 gap-4">
            {[
              { label: "Total embarques", value: totalGlobal.toLocaleString("es-DO") },
              { label: "Completados", value: `${totalCompletados} (${pctStr(totalCompletados, totalGlobal)})` },
              { label: "Entregados tarde", value: `${totalTarde} (${pctStr(totalTarde, totalGlobal)})` },
            ].map((k) => (
              <Card key={k.label} className="text-center">
                <p className="text-xl font-bold text-[var(--color-text)]">{k.value}</p>
                <p className="text-xs text-[var(--color-text-muted)] mt-1">{k.label}</p>
              </Card>
            ))}
          </div>

          <Card>
            <BarChart items={chartItems} title="Embarques por modo y dirección" formatValue={(n) => n.toLocaleString("es-DO")} />
          </Card>

          <Card>
            <h2 className="mb-3 font-semibold text-[var(--color-text)]">Detalle por mes</h2>
            <Table cols={["Mes", "Modo", "Dir.", "Tipo serv.", "Total", "Completados", "Tarde", "Avg días retraso"]}>
              {list.map((r, i) => (
                <Tr key={i}>
                  <Td>{mesLabel(r.mes)}</Td>
                  <Td>{r.mode === "ocean" ? "Marítimo" : r.mode === "air" ? "Aéreo" : r.mode ?? "—"}</Td>
                  <Td>{r.direction === "import" ? "IMP" : r.direction === "export" ? "EXP" : "—"}</Td>
                  <Td className="text-xs">{r.service_type ?? "—"}</Td>
                  <Td className="text-right">{r.total}</Td>
                  <Td className="text-right">{r.completados}</Td>
                  <Td className={`text-right ${Number(r.entregados_tarde) > 0 ? "text-[var(--color-error-text)]" : ""}`}>{r.entregados_tarde}</Td>
                  <Td className="text-right">{r.avg_dias_retraso != null ? `${r.avg_dias_retraso}d` : "—"}</Td>
                </Tr>
              ))}
            </Table>
          </Card>
        </>
      )}
    </div>
  );
}
