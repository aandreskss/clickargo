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
  commission_rate: number;
  venta_usd: number;
  comision_usd: number;
};

function mesLabel(iso: string) {
  const d = new Date(iso + "T12:00:00Z");
  return d.toLocaleDateString("es-DO", { month: "short", year: "numeric" });
}
function fmtUSD(n: number) {
  return new Intl.NumberFormat("es-DO", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(n);
}
function fmtPct(n: number) {
  return `${Number(n).toFixed(2)}%`;
}

export default async function ComisionesPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ year?: string; month?: string; vendor_id?: string }>;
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

  // Cargar miembros para el select de vendedor
  const { data: members } = await supabase
    .from("memberships")
    .select("user_id, profiles(full_name)")
    .eq("tenant_id", tenant.id)
    .eq("is_active", true);

  let query = supabase
    .from("report_comisiones")
    .select("mes, vendedor_id, vendedor, commission_rate, venta_usd, comision_usd")
    .eq("tenant_id", tenant.id)
    .order("mes", { ascending: false })
    .limit(2000);

  if (year) query = query.gte("mes", `${year}-01-01`).lte("mes", `${year}-12-31`);
  if (year && month) {
    const pad = String(month).padStart(2, "0");
    query = query.gte("mes", `${year}-${pad}-01`).lte("mes", `${year}-${pad}-31`);
  }
  if (sp.vendor_id) query = query.eq("vendedor_id", sp.vendor_id);

  const { data: rows } = await query;
  const list = (rows ?? []) as ReportRow[];

  const totalVenta    = list.reduce((a, r) => a + Number(r.venta_usd), 0);
  const totalComision = list.reduce((a, r) => a + Number(r.comision_usd), 0);

  // Agrupar por vendedor para gráfico
  const vendMap = new Map<string, { label: string; comision: number }>();
  for (const r of list) {
    const key = r.vendedor ?? r.vendedor_id ?? "Sin asignar";
    if (!vendMap.has(key)) vendMap.set(key, { label: key, comision: 0 });
    vendMap.get(key)!.comision += Number(r.comision_usd);
  }
  const groups = [...vendMap.values()].sort((a, b) => b.comision - a.comision);
  const chartItems: BarItem[] = groups.slice(0, 15).map((g) => ({
    label: g.label,
    value: g.comision,
    color: "var(--color-chart-3)",
  }));

  const baseUrl = `/t/${slug}/reportes/comisiones`;
  const qParams = `slug=${slug}${year ? `&year=${year}` : ""}${month ? `&month=${month}` : ""}${sp.vendor_id ? `&vendor_id=${sp.vendor_id}` : ""}`;

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <div className="flex items-center gap-2 text-sm text-[var(--color-text-muted)] mb-1">
            <Link href={`/t/${slug}/reportes`} className="hover:underline">Reportes</Link>
            <span>/</span>
            <span>Comisiones</span>
          </div>
          <h1 className="text-xl font-bold text-[var(--color-text)]">Comisiones por vendedor</h1>
        </div>
        <div className="flex gap-2">
          <a href={`/api/reportes/comisiones?${qParams}&format=csv`}  className="rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text-muted)] hover:bg-[var(--color-surface-muted)]">CSV</a>
          <a href={`/api/reportes/comisiones?${qParams}&format=xlsx`} className="rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text-muted)] hover:bg-[var(--color-surface-muted)]">XLSX</a>
          <a href={`/api/reportes/comisiones?${qParams}&format=xml`}  className="rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text-muted)] hover:bg-[var(--color-surface-muted)]">XML</a>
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
        <select name="vendor_id" defaultValue={sp.vendor_id ?? ""} className="rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text)]">
          <option value="">Todos los vendedores</option>
          {(members ?? []).map((mem) => {
            const profile = Array.isArray(mem.profiles) ? mem.profiles[0] : mem.profiles;
            return (
              <option key={mem.user_id} value={mem.user_id}>
                {(profile as { full_name?: string } | null)?.full_name ?? mem.user_id.slice(0, 8)}
              </option>
            );
          })}
        </select>
        <button type="submit" className="rounded-[var(--radius)] bg-[var(--color-primary)] px-4 py-2 text-sm font-semibold text-[var(--color-primary-text)] hover:bg-[var(--color-primary-hover)]">Filtrar</button>
      </form>

      {list.length === 0 ? (
        <EmptyState title="Sin comisiones en el período" description="Las comisiones se calculan sobre prefacturas enviadas al ERP o facturadas." />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-2">
            {[
              { label: "Venta total (USD)", value: fmtUSD(totalVenta) },
              { label: "Comisión total (USD)", value: fmtUSD(totalComision) },
            ].map((k) => (
              <Card key={k.label} className="text-center">
                <p className="text-xl font-bold text-[var(--color-text)]">{k.value}</p>
                <p className="text-xs text-[var(--color-text-muted)] mt-1">{k.label}</p>
              </Card>
            ))}
          </div>

          <Card>
            <BarChart items={chartItems} title="Comisión USD por vendedor" formatValue={fmtUSD} />
          </Card>

          <Card>
            <h2 className="mb-3 font-semibold text-[var(--color-text)]">Detalle por mes y vendedor</h2>
            <Table cols={["Mes", "Vendedor", "Comisión %", "Venta USD", "Comisión USD"]}>
              {list.map((r, i) => (
                <Tr key={i}>
                  <Td>{mesLabel(r.mes)}</Td>
                  <Td>{r.vendedor ?? "Sin asignar"}</Td>
                  <Td className="text-right">{fmtPct(r.commission_rate)}</Td>
                  <Td className="text-right">{fmtUSD(Number(r.venta_usd))}</Td>
                  <Td className="text-right font-medium text-[var(--color-success-text)]">{fmtUSD(Number(r.comision_usd))}</Td>
                </Tr>
              ))}
            </Table>
          </Card>
        </>
      )}
    </div>
  );
}
