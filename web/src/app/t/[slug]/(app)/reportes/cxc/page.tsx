import Link from "next/link";
import { redirect } from "next/navigation";
import { Card, EmptyState, Table, Td, Tr } from "@/components/ui";
import { BarChart } from "@/components/report-chart";
import type { BarItem } from "@/components/report-chart";
import { createClient } from "@/lib/supabase/server";

type ReportRow = {
  pre_invoice_id: string;
  number: string;
  account_id: string;
  cliente: string | null;
  currency: string;
  total: number;
  sent_at: string;
  credit_days: number;
  fecha_vencimiento: string;
  dias_vencido: number;
  bucket: string;
};

const BUCKET_LABELS: Record<string, string> = {
  vigente: "Vigente",
  "1-30":  "1–30 días",
  "31-60": "31–60 días",
  "61-90": "61–90 días",
  "90+":   "Más de 90 días",
};
const BUCKET_COLORS: Record<string, string> = {
  vigente: "var(--color-chart-2)",
  "1-30":  "var(--color-chart-1)",
  "31-60": "var(--color-chart-3)",
  "61-90": "var(--color-chart-4)",
  "90+":   "var(--color-error-text)",
};

function fmtDate(iso: string) {
  return new Date(iso).toLocaleDateString("es-DO");
}
function fmtMoney(n: number, currency: string) {
  return new Intl.NumberFormat("es-DO", { style: "currency", currency, maximumFractionDigits: 2 }).format(n);
}

export default async function CxcPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ bucket?: string; account_id?: string }>;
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

  let query = supabase
    .from("report_cxc")
    .select("pre_invoice_id, number, account_id, cliente, currency, total, sent_at, credit_days, fecha_vencimiento, dias_vencido, bucket")
    .eq("tenant_id", tenant.id)
    .order("dias_vencido", { ascending: false })
    .limit(2000);

  if (sp.bucket) query = query.eq("bucket", sp.bucket);
  if (sp.account_id) query = query.eq("account_id", sp.account_id);

  const { data: rows } = await query;
  const list = (rows ?? []) as ReportRow[];

  // Totales por bucket
  const buckets = ["vigente", "1-30", "31-60", "61-90", "90+"];
  const bucketTotals = new Map<string, number>();
  for (const b of buckets) bucketTotals.set(b, 0);
  for (const r of list) {
    bucketTotals.set(r.bucket, (bucketTotals.get(r.bucket) ?? 0) + Number(r.total));
  }
  const totalGeneral = list.reduce((a, r) => a + Number(r.total), 0);

  const chartItems: BarItem[] = buckets.map((b) => ({
    label: BUCKET_LABELS[b] ?? b,
    value: bucketTotals.get(b) ?? 0,
    color: BUCKET_COLORS[b] ?? "var(--color-chart-1)",
  })).filter((i) => i.value > 0);

  const baseUrl = `/t/${slug}/reportes/cxc`;
  const qParams = `slug=${slug}${sp.bucket ? `&bucket=${sp.bucket}` : ""}${sp.account_id ? `&account_id=${sp.account_id}` : ""}`;

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <div className="flex items-center gap-2 text-sm text-[var(--color-text-muted)] mb-1">
            <Link href={`/t/${slug}/reportes`} className="hover:underline">Reportes</Link>
            <span>/</span>
            <span>Cuentas por cobrar</span>
          </div>
          <h1 className="text-xl font-bold text-[var(--color-text)]">Cuentas por cobrar</h1>
          <p className="text-sm text-[var(--color-text-muted)]">Aproximación basada en prefacturas enviadas al ERP / facturadas</p>
        </div>
        <div className="flex gap-2">
          <a href={`/api/reportes/cxc?${qParams}&format=csv`}  className="rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text-muted)] hover:bg-[var(--color-surface-muted)]">CSV</a>
          <a href={`/api/reportes/cxc?${qParams}&format=xlsx`} className="rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text-muted)] hover:bg-[var(--color-surface-muted)]">XLSX</a>
          <a href={`/api/reportes/cxc?${qParams}&format=xml`}  className="rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text-muted)] hover:bg-[var(--color-surface-muted)]">XML</a>
        </div>
      </div>

      <form method="GET" action={baseUrl} className="flex flex-wrap gap-2">
        <select name="bucket" defaultValue={sp.bucket ?? ""} className="rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text)]">
          <option value="">Todos los buckets</option>
          {buckets.map((b) => <option key={b} value={b}>{BUCKET_LABELS[b]}</option>)}
        </select>
        <button type="submit" className="rounded-[var(--radius)] bg-[var(--color-primary)] px-4 py-2 text-sm font-semibold text-[var(--color-primary-text)] hover:bg-[var(--color-primary-hover)]">Filtrar</button>
      </form>

      {list.length === 0 ? (
        <EmptyState title="Sin cuentas por cobrar" description="Las prefacturas con estado Enviado al ERP o Facturado aparecen aquí." />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            <Card className="sm:col-span-1 text-center">
              <p className="text-xl font-bold text-[var(--color-text)]">{list.length}</p>
              <p className="text-xs text-[var(--color-text-muted)] mt-1">Documentos pendientes</p>
            </Card>
            {buckets.filter((b) => (bucketTotals.get(b) ?? 0) > 0).map((b) => (
              <Card key={b} className="text-center">
                <p className={`text-xl font-bold ${b === "90+" ? "text-[var(--color-error-text)]" : "text-[var(--color-text)]"}`}>
                  {fmtMoney(bucketTotals.get(b) ?? 0, "USD")}
                </p>
                <p className="text-xs text-[var(--color-text-muted)] mt-1">{BUCKET_LABELS[b]}</p>
              </Card>
            ))}
          </div>

          {chartItems.length > 0 && (
            <Card>
              <BarChart items={chartItems} title="Monto por antigüedad" formatValue={(n) => fmtMoney(n, "USD")} />
            </Card>
          )}

          <Card>
            <h2 className="mb-3 font-semibold text-[var(--color-text)]">Detalle de documentos</h2>
            <Table cols={["Núm.", "Cliente", "Moneda", "Total", "Fecha Envío", "Vcto.", "Días vencido", "Bucket"]}>
              {list.map((r) => (
                <Tr key={r.pre_invoice_id}>
                  <Td className="font-mono text-xs">{r.number}</Td>
                  <Td>{r.cliente ?? "—"}</Td>
                  <Td>{r.currency}</Td>
                  <Td className="text-right">{fmtMoney(Number(r.total), r.currency)}</Td>
                  <Td>{fmtDate(r.sent_at)}</Td>
                  <Td>{fmtDate(r.fecha_vencimiento)}</Td>
                  <Td className={`text-right ${r.dias_vencido > 0 ? "text-[var(--color-error-text)]" : "text-[var(--color-success-text)]"}`}>
                    {r.dias_vencido > 0 ? `+${r.dias_vencido}` : r.dias_vencido}
                  </Td>
                  <Td>{BUCKET_LABELS[r.bucket] ?? r.bucket}</Td>
                </Tr>
              ))}
            </Table>
            <p className="mt-3 text-right text-sm font-semibold text-[var(--color-text)]">
              Total: {fmtMoney(totalGeneral, "USD")} ≈
            </p>
          </Card>
        </>
      )}
    </div>
  );
}
