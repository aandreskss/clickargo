import Link from "next/link";
import { redirect } from "next/navigation";
import { Card, EmptyState, Table, Td, Tr } from "@/components/ui";
import { BarChart } from "@/components/report-chart";
import type { BarItem } from "@/components/report-chart";
import { createClient } from "@/lib/supabase/server";

type ReportRow = {
  mes: string;
  status: string;
  currency: string;
  cantidad: number;
  total_moneda: number;
};

const STATUS_LABELS: Record<string, string> = {
  draft:        "Borrador",
  ready:        "Lista",
  sent_to_erp:  "En ERP",
  invoiced:     "Facturada",
  void:         "Anulada",
};
const STATUS_COLORS: Record<string, string> = {
  draft:        "var(--color-chart-3)",
  ready:        "var(--color-chart-1)",
  sent_to_erp:  "var(--color-chart-2)",
  invoiced:     "var(--color-success-text)",
  void:         "var(--color-error-text)",
};

function mesLabel(iso: string) {
  const d = new Date(iso + "T12:00:00Z");
  return d.toLocaleDateString("es-DO", { month: "short", year: "numeric" });
}
function fmtMoney(n: number, currency: string) {
  return new Intl.NumberFormat("es-DO", { style: "currency", currency, maximumFractionDigits: 2 }).format(n);
}

export default async function PrefacturasPorEstadoPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ year?: string; month?: string; status?: string; currency?: string }>;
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
    .from("report_prefacturas_por_estado")
    .select("mes, status, currency, cantidad, total_moneda")
    .eq("tenant_id", tenant.id)
    .order("mes", { ascending: false })
    .limit(2000);

  if (year) query = query.gte("mes", `${year}-01-01`).lte("mes", `${year}-12-31`);
  if (year && month) {
    const pad = String(month).padStart(2, "0");
    query = query.gte("mes", `${year}-${pad}-01`).lte("mes", `${year}-${pad}-31`);
  }
  if (sp.status)   query = query.eq("status", sp.status);
  if (sp.currency) query = query.eq("currency", sp.currency);

  const { data: rows } = await query;
  const list = (rows ?? []) as ReportRow[];

  // Agrupar por estado para KPIs y gráfico
  const statusMap = new Map<string, { label: string; cantidad: number; total: number }>();
  for (const r of list) {
    if (!statusMap.has(r.status)) statusMap.set(r.status, { label: STATUS_LABELS[r.status] ?? r.status, cantidad: 0, total: 0 });
    const g = statusMap.get(r.status)!;
    g.cantidad += Number(r.cantidad);
    g.total    += Number(r.total_moneda);
  }
  const groups = [...statusMap.entries()].sort((a, b) => b[1].total - a[1].total);

  const totalCantidad = groups.reduce((a, [, g]) => a + g.cantidad, 0);

  const chartItems: BarItem[] = groups.map(([status, g]) => ({
    label: g.label,
    value: g.cantidad,
    color: STATUS_COLORS[status] ?? "var(--color-chart-1)",
  }));

  const baseUrl = `/t/${slug}/reportes/prefacturas-por-estado`;
  const qParams = `slug=${slug}${year ? `&year=${year}` : ""}${month ? `&month=${month}` : ""}${sp.status ? `&status=${sp.status}` : ""}${sp.currency ? `&currency=${sp.currency}` : ""}`;

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <div className="flex items-center gap-2 text-sm text-[var(--color-text-muted)] mb-1">
            <Link href={`/t/${slug}/reportes`} className="hover:underline">Reportes</Link>
            <span>/</span>
            <span>Pipeline de prefacturas</span>
          </div>
          <h1 className="text-xl font-bold text-[var(--color-text)]">Pipeline de prefacturas</h1>
        </div>
        <div className="flex gap-2">
          <a href={`/api/reportes/prefacturas-por-estado?${qParams}&format=csv`}  className="rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text-muted)] hover:bg-[var(--color-surface-muted)]">CSV</a>
          <a href={`/api/reportes/prefacturas-por-estado?${qParams}&format=xlsx`} className="rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text-muted)] hover:bg-[var(--color-surface-muted)]">XLSX</a>
          <a href={`/api/reportes/prefacturas-por-estado?${qParams}&format=xml`}  className="rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text-muted)] hover:bg-[var(--color-surface-muted)]">XML</a>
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
        <select name="status" defaultValue={sp.status ?? ""} className="rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text)]">
          <option value="">Todos los estados</option>
          {Object.entries(STATUS_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <select name="currency" defaultValue={sp.currency ?? ""} className="rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text)]">
          <option value="">Todas las monedas</option>
          <option value="USD">USD</option>
          <option value="DOP">DOP</option>
        </select>
        <button type="submit" className="rounded-[var(--radius)] bg-[var(--color-primary)] px-4 py-2 text-sm font-semibold text-[var(--color-primary-text)] hover:bg-[var(--color-primary-hover)]">Filtrar</button>
      </form>

      {list.length === 0 ? (
        <EmptyState title="Sin prefacturas en el período" description="Crea prefacturas en los embarques para verlas en este pipeline." />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            {groups.slice(0, 4).map(([status, g]) => (
              <Card key={status} className="text-center">
                <p className="text-xl font-bold text-[var(--color-text)]">{g.cantidad}</p>
                <p className="text-xs text-[var(--color-text-muted)] mt-1">{g.label}</p>
              </Card>
            ))}
          </div>

          <Card>
            <BarChart items={chartItems} title={`Distribución por estado (${totalCantidad} total)`} formatValue={(n) => n.toLocaleString("es-DO")} />
          </Card>

          <Card>
            <h2 className="mb-3 font-semibold text-[var(--color-text)]">Detalle por mes y estado</h2>
            <Table cols={["Mes", "Estado", "Moneda", "Cantidad", "Total"]}>
              {list.map((r, i) => (
                <Tr key={i}>
                  <Td>{mesLabel(r.mes)}</Td>
                  <Td>{STATUS_LABELS[r.status] ?? r.status}</Td>
                  <Td>{r.currency}</Td>
                  <Td className="text-right">{r.cantidad}</Td>
                  <Td className="text-right">{fmtMoney(Number(r.total_moneda), r.currency)}</Td>
                </Tr>
              ))}
            </Table>
          </Card>
        </>
      )}
    </div>
  );
}
