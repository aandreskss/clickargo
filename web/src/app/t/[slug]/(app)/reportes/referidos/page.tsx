import Link from "next/link";
import { redirect } from "next/navigation";
import { Badge, Card, EmptyState, Table, Td, Tr } from "@/components/ui";
import { createClient } from "@/lib/supabase/server";

type ReferralRow = {
  tenant_id: string;
  referral_id: string;
  referido: string;
  cliente: string | null;
  embarque: string | null;
  payment_type: string;
  amount: number;
  currency: string;
  payment_status: string;
  paid_at: string | null;
  referencia_pago: string | null;
  created_at: string;
};

function fmtMoney(n: number, currency: string) {
  return new Intl.NumberFormat("es-DO", {
    style: "currency",
    currency,
    maximumFractionDigits: 2,
  }).format(n);
}

function fmtDate(d: string | null) {
  if (!d) return "—";
  return new Date(d + "T00:00:00").toLocaleDateString("es-DO");
}

const PAYMENT_TYPE_LABELS: Record<string, string> = {
  pct_venta: "% venta",
  fixed_container: "Fijo/contenedor",
  fixed_service: "Fijo/servicio",
  fixed_shipment: "Fijo/embarque",
  negotiated: "Pactado",
};

export default async function ReferidosPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ status?: string }>;
}) {
  const { slug } = await params;
  const sp = await searchParams;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect(`/t/${slug}/login`);

  const { data: t } = await supabase.rpc("tenant_by_slug", { _slug: slug });
  const tenant = t![0];

  const { data: m } = await supabase
    .from("memberships")
    .select("can_see_referrals")
    .eq("tenant_id", tenant.id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (!m?.can_see_referrals) {
    return (
      <div className="space-y-6">
        <div className="flex items-center gap-2 text-sm text-[var(--color-text-muted)] mb-1">
          <Link href={`/t/${slug}/reportes`} className="hover:underline">
            Reportes
          </Link>
          <span>/</span>
          <span>Referidos</span>
        </div>
        <EmptyState
          title="Sin acceso al módulo de referidos"
          description="No tienes acceso al módulo de referidos."
        />
      </div>
    );
  }

  let query = supabase
    .from("report_referrals")
    .select("*")
    .eq("tenant_id", tenant.id)
    .order("created_at", { ascending: false });

  const statusFilter = sp.status && sp.status !== "all" ? sp.status : null;
  if (statusFilter) {
    query = query.eq("payment_status", statusFilter);
  }

  const { data: rows } = await query;
  const list = (rows ?? []) as ReferralRow[];

  const totalPendiente = list
    .filter((r) => r.payment_status === "pending")
    .reduce((sum, r) => sum + Number(r.amount), 0);

  const totalPagado = list
    .filter((r) => r.payment_status === "paid")
    .reduce((sum, r) => sum + Number(r.amount), 0);

  const baseUrl = `/t/${slug}/reportes/referidos`;
  const csvParams = `slug=${slug}${statusFilter ? `&status=${statusFilter}` : ""}`;

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <div className="flex items-center gap-2 text-sm text-[var(--color-text-muted)] mb-1">
            <Link href={`/t/${slug}/reportes`} className="hover:underline">
              Reportes
            </Link>
            <span>/</span>
            <span>Referidos</span>
          </div>
          <h1 className="text-xl font-bold text-[var(--color-text)]">
            Pagos a referidos
          </h1>
        </div>
        <div className="flex gap-2">
          <a
            href={`/api/reportes/referidos?${csvParams}&format=csv`}
            className="rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text-muted)] hover:bg-[var(--color-surface-muted)]"
          >
            CSV
          </a>
        </div>
      </div>

      {/* Filtros */}
      <form method="GET" action={baseUrl} className="flex flex-wrap gap-2">
        <select
          name="status"
          defaultValue={sp.status ?? "all"}
          className="rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text)]"
        >
          <option value="all">Todos los estados</option>
          <option value="pending">Pendiente</option>
          <option value="paid">Pagado</option>
        </select>
        <button
          type="submit"
          className="rounded-[var(--radius)] bg-[var(--color-primary)] px-4 py-2 text-sm font-semibold text-[var(--color-primary-text)] hover:bg-[var(--color-primary-hover)]"
        >
          Filtrar
        </button>
      </form>

      {list.length === 0 ? (
        <EmptyState
          title="Sin pagos a referidos"
          description="No hay registros de pagos a referidos en el período seleccionado."
        />
      ) : (
        <>
          {/* KPIs */}
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-2">
            {[
              { label: "Total pendiente (USD)", value: fmtMoney(totalPendiente, "USD") },
              { label: "Total pagado (USD)", value: fmtMoney(totalPagado, "USD") },
            ].map((k) => (
              <Card key={k.label} className="text-center">
                <p className="text-xl font-bold text-[var(--color-text)]">
                  {k.value}
                </p>
                <p className="text-xs text-[var(--color-text-muted)] mt-1">
                  {k.label}
                </p>
              </Card>
            ))}
          </div>

          {/* Tabla */}
          <Card>
            <h2 className="mb-3 font-semibold text-[var(--color-text)]">
              Detalle de pagos
            </h2>
            <Table
              cols={[
                "Referido",
                "Cliente",
                "Embarque",
                "Forma de pago",
                "Monto",
                "Moneda",
                "Estado",
                "Pagado",
              ]}
            >
              {list.map((r, i) => (
                <Tr key={i}>
                  <Td>{r.referido}</Td>
                  <Td>{r.cliente ?? "—"}</Td>
                  <Td>{r.embarque ?? "—"}</Td>
                  <Td>
                    {PAYMENT_TYPE_LABELS[r.payment_type] ?? r.payment_type}
                  </Td>
                  <Td className="text-right">
                    {fmtMoney(Number(r.amount), r.currency)}
                  </Td>
                  <Td>{r.currency}</Td>
                  <Td>
                    <Badge
                      color={
                        r.payment_status === "paid" ? "success" : "warning"
                      }
                    >
                      {r.payment_status === "paid" ? "Pagado" : "Pendiente"}
                    </Badge>
                  </Td>
                  <Td>{fmtDate(r.paid_at)}</Td>
                </Tr>
              ))}
            </Table>
          </Card>
        </>
      )}
    </div>
  );
}
