import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { checkLimit, reportsLimiter } from "@/lib/rate-limit";

function sc(value: string | number | boolean | null | undefined): string {
  const str = value == null ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(str)) return `'${str.replace(/"/g, '""')}`;
  return str.replace(/"/g, '""');
}
function csvRow(cells: (string | number | boolean | null | undefined)[]): string {
  return cells.map((c) => `"${sc(c)}"`).join(",");
}

const COLS = ["Referido", "Cliente", "Embarque", "Forma de pago", "Monto", "Moneda", "Estado", "Pagado", "Referencia"];

const PAYMENT_TYPE_LABELS: Record<string, string> = {
  pct_venta: "% venta",
  fixed_container: "Fijo/contenedor",
  fixed_service: "Fijo/servicio",
  fixed_shipment: "Fijo/embarque",
  negotiated: "Pactado",
};

type R = Record<string, unknown>;

function toRow(r: R): (string | number | null)[] {
  return [
    r.referido as string,
    (r.cliente as string | null) ?? "",
    (r.embarque as string | null) ?? "",
    PAYMENT_TYPE_LABELS[r.payment_type as string] ?? (r.payment_type as string),
    r.amount as number,
    r.currency as string,
    r.payment_status === "paid" ? "Pagado" : "Pendiente",
    (r.paid_at as string | null) ?? "",
    (r.referencia_pago as string | null) ?? "",
  ];
}

export async function GET(request: NextRequest) {
  const sp = Object.fromEntries(request.nextUrl.searchParams);
  const slug = sp.slug as string | undefined;
  if (!slug) {
    return NextResponse.json({ error: "slug_requerido" }, { status: 400 });
  }

  const supabase = await createClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "no_autorizado" }, { status: 401 });
  }

  const { data: t } = await supabase.rpc("tenant_by_slug", { _slug: slug });
  const tenant = t?.[0];
  if (!tenant) {
    return NextResponse.json({ error: "tenant_no_encontrado" }, { status: 404 });
  }

  const { data: m } = await supabase
    .from("memberships")
    .select("can_see_referrals, is_active")
    .eq("tenant_id", tenant.id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (!m?.is_active) {
    return NextResponse.json({ error: "sin_membresia" }, { status: 403 });
  }
  if (!m.can_see_referrals) {
    return NextResponse.json({ error: "sin_permiso_referidos" }, { status: 403 });
  }

  const allowed = await checkLimit(reportsLimiter, `reports:${user.id}`);
  if (!allowed) {
    return NextResponse.json({ error: "limite_excedido" }, { status: 429 });
  }

  let query = supabase
    .from("report_referrals")
    .select("*")
    .eq("tenant_id", tenant.id)
    .order("created_at", { ascending: false })
    .limit(5000);

  const statusFilter = sp.status && sp.status !== "all" ? sp.status : null;
  if (statusFilter) {
    query = query.eq("payment_status", statusFilter);
  }

  const { data: rows, error: qErr } = await query;
  if (qErr) {
    return NextResponse.json({ error: "error_consulta" }, { status: 500 });
  }

  const list = (rows ?? []) as R[];

  const lines: string[] = [csvRow(COLS)];
  for (const r of list) {
    lines.push(csvRow(toRow(r)));
  }
  const csv = "﻿" + lines.join("\r\n");

  return new NextResponse(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="reporte-referidos.csv"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
