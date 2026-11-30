import Link from "next/link";
import { redirect } from "next/navigation";
import { Card, EmptyState, Table, Td, Tr } from "@/components/ui";
import { BarChart } from "@/components/report-chart";
import type { BarItem } from "@/components/report-chart";
import { createClient } from "@/lib/supabase/server";

type ReportRow = {
  vendor_account_id: string | null;
  proveedor: string | null;
  mes: string;
  currency: string;
  total_costo: number;
  num_embarques: number;
};

function mesLabel(iso: string) {
  const d = new Date(iso + "T12:00:00Z");
  return d.toLocaleDateString("es-DO", { month: "short", year: "numeric" });
}
function fmtMoney(n: number, currency = "USD") {
  return new Intl.NumberFormat("es-DO", { style: "currency", currency, maximumFractionDigits: 2 }).format(n);
}

export default async function CxpPage({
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
    .from("report_cxp")
    .select("vendor_account_id, proveedor, mes, currency, total_costo, num_embarques")
    .eq("tenant_id", tenant.id)
    .order("mes", { ascending: false })
    .limit(2000);

  if (year) query = query.gte("mes", `${year}-01-01`).lte("mes", `${year}-12-31`);
  if (year && month) {
    const pad = String(month).padStart(2, "0");
    query = query.gte("mes", `${year}-${pad}-01`).lte("mes", `${year}-${pad}-31`);
  }
  if (sp.currency) query = query.eq("currency", sp.currency);

  const { data: rows } = await query;
  const list = (rows ?? []) as ReportRow[];

  // Agrupar por proveedor
  const provMap = new Map<string, { label: string; costo: number; embarques: number }>();
  for (const r of list) {
    const key = r.proveedor ?? r.vendor_account_id ?? "Sin proveedor";
    if (!provMap.has(key)) provMap.set(key, { label: key, costo: 0, embarques: 0 });
    const g = provMap.get(key)!;
    g.costo     += Number(r.total_costo);
    g.embarques += Number(r.num_embarques);
  }
  const groups = [...provMap.values()].sort((a, b) => b.costo - a.costo);

  const totalCosto     = groups.reduce((a, g) => a + g.costo, 0);
  const totalEmbarques = groups.reduce((a, g) => a + g.embarques, 0);

  const chartItems: BarItem[] = groups.slice(0, 15).map((g) => ({
    label: g.label,
    value: g.costo,
    color: "var(--color-chart-4)",
  }));

  const baseUrl = `/t/${slug}/reportes/cxp`;
  const qParams = `slug=${slug}${year ? `&year=${year}` : ""}${month ? `&month=${month}` : ""}${sp.currency ? `&currency=${sp.currency}` : ""}`;

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <div className="flex items-center gap-2 text-sm text-[var(--color-text-muted)] mb-1">
            <Link href={`/t/${slug}/reportes`} className="hover:underline">Reportes</Link>
            <span>/</span>
            <span>Cuentas por pagar</span>
          </div>
          <h1 className="text-xl font-bold text-[var(--color-text)]">Cuentas por pagar</h1>
          <p className="text-sm text-[var(--color-text-muted)]">Aproximación basada en costos internos de embarques</p>
        </div>
        <div className="flex gap-2">
          <a href={`/api/reportes/cxp?${qParams}&format=csv`}  className="rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text-muted)] hover:bg-[var(--color-surface-muted)]">CSV</a>
          <a href={`/api/reportes/cxp?${qParams}&format=xlsx`} className="rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text-muted)] hover:bg-[var(--color-surface-muted)]">XLSX</a>
          <a href={`/api/reportes/cxp?${qParams}&format=xml`}  className="rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text-muted)] hover:bg-[var(--color-surface-muted)]">XML</a>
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
        <select name="currency" defaultValue={sp.currency ?? ""} className="rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text)]">
          <option value="">Todas las monedas</option>
          <option value="USD">USD</option>
          <option value="DOP">DOP</option>
        </select>
        <button type="submit" className="rounded-[var(--radius)] bg-[var(--color-primary)] px-4 py-2 text-sm font-semibold text-[var(--color-primary-text)] hover:bg-[var(--color-primary-hover)]">Filtrar</button>
      </form>

      {list.length === 0 ? (
        <EmptyState title="Sin costos de proveedores registrados" description="Los costos se registran en la pestaña Cargos de cada embarque." />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-2">
            {[
              { label: "Costo total (aprox.)", value: fmtMoney(totalCosto) },
              { label: "Embarques con costos", value: totalEmbarques.toLocaleString("es-DO") },
            ].map((k) => (
              <Card key={k.label} className="text-center">
                <p className="text-xl font-bold text-[var(--color-text)]">{k.value}</p>
                <p className="text-xs text-[var(--color-text-muted)] mt-1">{k.label}</p>
              </Card>
            ))}
          </div>

          <Card>
            <BarChart items={chartItems} title="Costo por proveedor" formatValue={(n) => fmtMoney(n)} />
          </Card>

          <Card>
            <h2 className="mb-3 font-semibold text-[var(--color-text)]">Detalle por proveedor y mes</h2>
            <Table cols={["Proveedor", "Mes", "Moneda", "Costo total", "Embarques"]}>
              {list.map((r, i) => (
                <Tr key={i}>
                  <Td>{r.proveedor ?? "Sin proveedor"}</Td>
                  <Td>{mesLabel(r.mes)}</Td>
                  <Td>{r.currency}</Td>
                  <Td className="text-right">{fmtMoney(Number(r.total_costo), r.currency)}</Td>
                  <Td className="text-right">{r.num_embarques}</Td>
                </Tr>
              ))}
            </Table>
          </Card>
        </>
      )}
    </div>
  );
}
