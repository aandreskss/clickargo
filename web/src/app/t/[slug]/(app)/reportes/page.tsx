import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Card } from "@/components/ui";

export const metadata: Metadata = { title: "Reportes" };
import { createClient } from "@/lib/supabase/server";

export default async function ReportesPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect(`/t/${slug}/login`);

  const { data: t } = await supabase.rpc("tenant_by_slug", { _slug: slug });
  const tenant = t![0];

  const { data: m } = await supabase
    .from("memberships")
    .select("can_see_costs, can_see_referrals")
    .eq("tenant_id", tenant.id)
    .eq("user_id", user.id)
    .maybeSingle();

  const canSeeCosts = m?.can_see_costs === true;
  const canSeeReferrals = m?.can_see_referrals === true;

  const allCards = [
    // ── Operativos (siempre visibles) ──────────────────────────────────
    {
      title: "Embarques por etapa",
      description: "Volumen mensual por etapa, modo, dirección y tipo de servicio.",
      href: `/t/${slug}/reportes/embarques-por-etapa`,
      restricted: false,
    },
    {
      title: "Puntualidad",
      description: "Retraso por naviera. ETAs vencidas activas y tasa de entrega tarde.",
      href: `/t/${slug}/reportes/puntualidad`,
      restricted: false,
    },
    {
      title: "Embudo de cotizaciones",
      description: "Cotizaciones por estado, vendedor y mes. Tasa de conversión.",
      href: `/t/${slug}/reportes/embudo-cotizaciones`,
      restricted: false,
    },
    {
      title: "Embarques por cliente",
      description: "Volumen de embarques por cliente, mes, modo y dirección.",
      href: `/t/${slug}/reportes/embarques-por-cliente`,
      restricted: false,
    },
    {
      title: "Trámites aduaneros",
      description: "Completitud de trámites en embarques con gestión de aduana.",
      href: `/t/${slug}/reportes/tramites-aduaneros`,
      restricted: false,
    },
    {
      title: "Comparativa de servicios",
      description: "Marítimo vs. aéreo, importación vs. exportación. Puntualidad comparada.",
      href: `/t/${slug}/reportes/comparativa-servicios`,
      restricted: false,
    },
    {
      title: "Pipeline de prefacturas",
      description: "Distribución de prefacturas por estado (borrador → facturada).",
      href: `/t/${slug}/reportes/prefacturas-por-estado`,
      restricted: false,
    },
    // ── Financieros (requieren can_see_costs) ──────────────────────────
    {
      title: "Rentabilidad",
      description: "Venta, costo y margen por embarque. Agrupable por cliente, ruta o mes.",
      href: `/t/${slug}/reportes/rentabilidad`,
      restricted: true,
    },
    {
      title: "Ventas mensuales",
      description: "Ingresos en USD y DOP por vendedor y mes. Basado en prefacturas enviadas.",
      href: `/t/${slug}/reportes/ventas-mensuales`,
      restricted: true,
    },
    {
      title: "Comisiones",
      description: "Comisión calculada por vendedor según tasa configurada en membresía.",
      href: `/t/${slug}/reportes/comisiones`,
      restricted: true,
    },
    {
      title: "Cuentas por cobrar",
      description: "Aging de prefacturas pendientes (vigente, 1–30, 31–60, 61–90, 90+).",
      href: `/t/${slug}/reportes/cxc`,
      restricted: true,
    },
    {
      title: "Cuentas por pagar",
      description: "Costos internos por proveedor. Aproximación basada en cargos de embarques.",
      href: `/t/${slug}/reportes/cxp`,
      restricted: true,
    },
  ];

  const referidosCard = {
    title: "Pagos a referidos",
    description: "Registros de pagos a referidos por embarque. Pendientes y pagados.",
    href: `/t/${slug}/reportes/referidos`,
  };

  const visibleCards  = allCards.filter((c) => !c.restricted || canSeeCosts);
  const lockedCards   = allCards.filter((c) => c.restricted && !canSeeCosts);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-[var(--color-text)]">Reportes</h1>
        <p className="text-sm text-[var(--color-text-muted)]">
          Análisis operativos y financieros del negocio
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        {visibleCards.map((c) => (
          <Link key={c.href} href={c.href} className="group block">
            <Card className="h-full transition-shadow hover:shadow-md">
              <h2 className="mb-1 font-semibold text-[var(--color-text)] group-hover:text-[var(--color-primary)]">
                {c.title}
              </h2>
              <p className="text-sm text-[var(--color-text-muted)]">
                {c.description}
              </p>
            </Card>
          </Link>
        ))}

        {canSeeReferrals && (
          <Link href={referidosCard.href} className="group block">
            <Card className="h-full transition-shadow hover:shadow-md">
              <h2 className="mb-1 font-semibold text-[var(--color-text)] group-hover:text-[var(--color-primary)]">
                {referidosCard.title}
              </h2>
              <p className="text-sm text-[var(--color-text-muted)]">
                {referidosCard.description}
              </p>
            </Card>
          </Link>
        )}

        {lockedCards.map((c) => (
          <div key={c.href}>
            <Card className="opacity-50 cursor-not-allowed">
              <h2 className="mb-1 font-semibold text-[var(--color-text)]">
                {c.title}
              </h2>
              <p className="text-sm text-[var(--color-text-muted)]">
                {c.description}
              </p>
              <p className="mt-2 text-xs text-[var(--color-text-muted)] italic">
                Requiere permiso de ver costos.
              </p>
            </Card>
          </div>
        ))}
      </div>
    </div>
  );
}
