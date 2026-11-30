import Link from "next/link";
import { redirect } from "next/navigation";
import { Card, EmptyState, Table, Td, Tr } from "@/components/ui";
import { BarChart } from "@/components/report-chart";
import type { BarItem } from "@/components/report-chart";
import { createClient } from "@/lib/supabase/server";

type ReportRow = {
  mes: string;
  vendedor_id: string | null;
  vendedor: string | null;
  total_usd: number;
  total_dop: number;
  num_facturas: number;
};

function mesLabel(iso: string) {
  const d = new Date(iso + "T12:00:00Z");
  return d.toLocaleDateString("es-DO", { month: "short", year: "numeric" });
}
function fmtUSD(n: number) {
  return new Intl.NumberFormat("es-DO", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(n);
}
function fmtDOP(n: number) {
  return new Intl.NumberFormat("es-DO", { style: "currency", currency: "DOP", maximumFractionDigits: 0 }).format(n);
}

export default async function VentasMensualesPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ year?: string; month?: string; currency?: string }>;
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
    .select("can_see_costs")
    .eq("tenant_id", tenant.id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (!m?.can_see_costs) redirect(`/t/${slug}/reportes`);

  const year  = sp.year  ? parseInt(sp.year,  10) : null;
  const month = sp.month ? parseInt(sp.month, 10) : null;

  let query = supabase
    .from("report_ventas_mensuales")
    .select("mes, vendedor_id, vendedor, total_usd, total_dop, num_facturas")
    .eq("tenant_id", tenant.id)
    .order("mes", { ascending: false })
    .limit(2000);

  if (year) query = query.gte("mes", `${year}-01-01`).lte("mes", `${year}-12-31`);
  if (year && month) {
    const pad = String(month).padStart(2, "0");
    query = query.gte("mes", `${year}-${pad}-01`).lte("mes", `${year}-${pad}-31`);
  }

  const { data: rows } = await query;
  const list = (rows ?? []) as ReportRow[];

  // Agrupar por vendedor
  const vendMap = new Map<string, { label: string; usd: number; dop: number; facturas: number }>();
  for (const r of list) {
    const key = r.vendedor ?? r.vendedor_id ?? "Sin asignar";
    if (!vendMap.has(key)) vendMap.set(key, { label: key, usd: 0, dop: 0, facturas: 0 });
    const g = vendMap.get(key)!;
    g.usd      += Number(r.total_usd);
    g.dop      += Number(r.total_dop);
    g.facturas += Number(r.num_facturas);
  }
  const groups = [...vendMap.values()].sort((a, b) => b.usd - a.usd);

  const totalUSD      = groups.reduce((a, g) => a + g.usd, 0);
  const totalDOP      = groups.reduce((a, g) => a + g.dop, 0);
  const totalFacturas = groups.reduce((a, g) => a + g.facturas, 0);

  const chartItems: BarItem[] = groups.slice(0, 15).map((g) => ({
    label: g.label,
    value: g.usd,
    color: "var(--color-chart-1)",
  }));

  const baseUrl  = `/t/${slug}/reportes/ventas-mensuales`;
  const qParams  = `slug=${slug}${year ? `&year=${year}` : ""}${month ? `&month=${month}` : ""}`;
  const csvUrl   = `/api/reportes/ventas-mensuales?${qParams}&format=csv`;
  const xlsxUrl  = `/api/reportes/ventas-mensuales?${qParams}&format=xlsx`;
  const xmlUrl   = `/api/reportes/ventas-mensuales?${qParams}&format=xml`;

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <div className="flex items-center gap-2 text-sm text-[var(--color-text-muted)] mb-1">
            <Link href={`/t/${slug}/reportes`} className="hover:underline">Reportes</Link>
            <span>/</span>
            <span>Ventas mensuales</span>
          </div>
          <h1 className="text-xl font-bold text-[var(--color-text)]">Ventas mensuales</h1>
        </div>
        <div className="flex gap-2">
          <a href={csvUrl}  className="rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text-muted)] hover:bg-[var(--color-surface-muted)]">CSV</a>
          <a href={xlsxUrl} className="rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text-muted)] hover:bg-[var(--color-surface-muted)]">XLSX</a>
          <a href={xmlUrl}  className="rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text-muted)] hover:bg-[var(--color-surface-muted)]">XML</a>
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
        <button type="submit" className="rounded-[var(--radius)] bg-[var(--color-primary)] px-4 py-2 text-sm font-semibold text-[var(--color-primary-text)] hover:bg-[var(--color-primary-hover)]">Filtrar</button>
      </form>

      {list.length === 0 ? (
        <EmptyState title="Sin ventas en el período" description="Las prefacturas enviadas al ERP o facturadas aparecen aquí." />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            {[
              { label: "Total USD", value: fmtUSD(totalUSD) },
              { label: "Total DOP", value: fmtDOP(totalDOP) },
              { label: "Prefacturas", value: totalFacturas.toLocaleString("es-DO") },
            ].map((k) => (
              <Card key={k.label} className="text-center">
                <p className="text-xl font-bold text-[var(--color-text)]">{k.value}</p>
                <p className="text-xs text-[var(--color-text-muted)] mt-1">{k.label}</p>
              </Card>
            ))}
          </div>

          <Card>
            <BarChart items={chartItems} title="Venta USD por vendedor" formatValue={fmtUSD} />
          </Card>

          <Card>
            <h2 className="mb-3 font-semibold text-[var(--color-text)]">Detalle por mes y vendedor</h2>
            <Table cols={["Mes", "Vendedor", "Total USD", "Total DOP", "Facturas"]}>
              {list.map((r, i) => (
                <Tr key={i}>
                  <Td>{mesLabel(r.mes)}</Td>
                  <Td>{r.vendedor ?? "Sin asignar"}</Td>
                  <Td className="text-right">{fmtUSD(Number(r.total_usd))}</Td>
                  <Td className="text-right">{fmtDOP(Number(r.total_dop))}</Td>
                  <Td className="text-right">{r.num_facturas}</Td>
                </Tr>
              ))}
            </Table>
          </Card>
        </>
      )}
    </div>
  );
}
