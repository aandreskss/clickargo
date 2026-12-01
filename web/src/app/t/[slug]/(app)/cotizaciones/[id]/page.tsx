import { notFound } from "next/navigation";
import Link from "next/link";
import { Badge, Button, Card, Field, Notice, Table, Td, Tr } from "@/components/ui";
import { serviceTypeLabel, statusConfig } from "@/lib/field-packs";
import { decode } from "@/lib/messages";
import { createClient } from "@/lib/supabase/server";
import { calcTotals, calcMargin, fmtMoney } from "@/lib/quote-math";
import { calcProfit } from "@/lib/cost-sheet-math";
import { changeQuoteStatus, duplicateQuote, deleteQuote } from "@/app/actions/quotes";
import { convertQuoteToShipment } from "@/app/actions/shipments";
import { createOrGetQuoteCostSheet, upsertQuoteCostSheetLine, deleteQuoteCostSheetLine } from "@/app/actions/cost-sheets";
import { SendEmailTrigger } from "@/components/send-email-trigger";
import { sendQuotePdf } from "@/app/actions/documents";
import { tenantBase } from "@/lib/tenant-url";

export default async function DetalleCotizacion({ params, searchParams }: {
  params: Promise<{ slug: string; id: string }>;
  searchParams: Promise<{ ok?: string; error?: string }>;
}) {
  const { slug, id } = await params;
  const { ok, error } = await searchParams;
  const okMsg    = decode(ok);
  const errorMsg = decode(error);
  const base = await tenantBase();

  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  const supabase = await createClient();
  const { data: t } = await supabase.rpc("tenant_by_slug", { _slug: slug });
  const tenant = t![0];

  const { data: { user } } = await supabase.auth.getUser();

  const [
    { data: quote },
    { data: lines },
    { data: membership },
  ] = await Promise.all([
    supabase.from("quotes")
      .select("id, number, status, service_type, origin, destination, currency, notes, valid_until, created_at, account_id")
      .eq("id", id)
      .maybeSingle(),
    supabase.from("quote_lines")
      .select("id, service, qty, unit_price, currency, taxable, sort_order")
      .eq("quote_id", id)
      .order("sort_order"),
    user
      ? supabase.from("memberships").select("can_see_costs, role")
          .eq("tenant_id", tenant.id).eq("user_id", user.id).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  if (!quote) notFound();

  const canSeeCosts = membership?.can_see_costs === true;

  // Cargar cuenta, costos, embarque vinculado e historial de correos
  const [{ data: account }, { data: costs }, { data: linkedShipment }, { data: emailLog }] =
    await Promise.all([
      supabase.from("accounts").select("name, kind, email").eq("id", quote.account_id).maybeSingle(),
      canSeeCosts
        ? supabase.from("quote_line_costs")
            .select("quote_line_id, cost, currency, vendor_id, notes")
            .in("quote_line_id", (lines ?? []).map((l) => l.id))
        : Promise.resolve({ data: null }),
      quote.status === "converted"
        ? supabase.from("shipments").select("id, number").eq("quote_id", id).maybeSingle()
        : Promise.resolve({ data: null }),
      supabase.from("outbound_emails")
        .select("id, to_email, subject, status, created_at")
        .eq("related_type", "quote").eq("related_id", id)
        .order("created_at", { ascending: false }).limit(10),
    ]);

  // Hoja de costos estimados de la cotización (gated en can_see_costs)
  let quoteCostSheet: { id: string; status: string } | null = null;
  let quoteCostLines: Array<{ id: string; description: string; qty: number; unit_cost: number; currency: string; line_type: string; sort_order: number }> | null = null;

  if (canSeeCosts) {
    const { data: qcs } = await supabase
      .from("cost_sheets")
      .select("id, status")
      .eq("tenant_id", tenant.id)
      .eq("quote_id", id)
      .maybeSingle();
    quoteCostSheet = qcs;

    if (qcs) {
      const { data: qcl } = await supabase
        .from("cost_sheet_lines")
        .select("id, description, qty, unit_cost, currency, line_type, sort_order")
        .eq("cost_sheet_id", qcs.id)
        .eq("tenant_id", tenant.id)
        .order("sort_order");
      quoteCostLines = qcl ?? [];
    }
  }

  // Estado efectivo (considerar expiración)
  const today = new Date().toISOString().split("T")[0];
  const effectiveStatus =
    quote.status === "sent" && quote.valid_until && quote.valid_until < today
      ? "expired"
      : quote.status;

  const sc = statusConfig(effectiveStatus);

  const mathLines = (lines ?? []).map((l) => ({
    qty:        Number(l.qty),
    unit_price: Number(l.unit_price),
    taxable:    l.taxable,
  }));
  const totals = calcTotals(mathLines);

  const totalCost = costs
    ? costs.reduce((s, c) => s + Number(c.cost), 0)
    : 0;
  const costSummary = canSeeCosts ? calcMargin(totals.total, totalCost) : null;

  const isDraft = quote.status === "draft";
  const isSent  = effectiveStatus === "sent";

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold text-[var(--color-text)]">{quote.number}</h1>
            <Badge color={sc.color}>{sc.label}</Badge>
          </div>
          <p className="text-sm text-[var(--color-text-muted)]">
            {serviceTypeLabel(quote.service_type)}
            {quote.origin && ` · ${quote.origin}`}
            {quote.destination && ` → ${quote.destination}`}
          </p>
        </div>
        <Link href={`${base}/cotizaciones`}>
          <Button variant="ghost" type="button">← Volver</Button>
        </Link>
      </div>

      <Notice error={errorMsg} info={okMsg} />

      {/* Datos generales */}
      <Card>
        <dl className="grid gap-3 sm:grid-cols-2 text-sm">
          <div>
            <dt className="font-medium text-[var(--color-text-muted)]">Cliente</dt>
            <dd className="text-[var(--color-text)]">{account?.name ?? "—"}</dd>
          </div>
          <div>
            <dt className="font-medium text-[var(--color-text-muted)]">Moneda</dt>
            <dd className="text-[var(--color-text)]">{quote.currency}</dd>
          </div>
          {quote.valid_until && (
            <div>
              <dt className="font-medium text-[var(--color-text-muted)]">Válida hasta</dt>
              <dd className="text-[var(--color-text)]">{quote.valid_until}</dd>
            </div>
          )}
          {quote.notes && (
            <div className="sm:col-span-2">
              <dt className="font-medium text-[var(--color-text-muted)]">Notas</dt>
              <dd className="text-[var(--color-text)] whitespace-pre-wrap">{quote.notes}</dd>
            </div>
          )}
        </dl>
      </Card>

      {/* Líneas */}
      <Card className="p-0">
        <div className="p-4 border-b border-[var(--color-border)]">
          <h2 className="font-semibold text-[var(--color-text)]">Líneas de servicio</h2>
        </div>
        <Table cols={canSeeCosts
          ? ["Descripción", "Cant.", "Precio", "ITBIS", "Total venta", "Costo"]
          : ["Descripción", "Cant.", "Precio", "ITBIS", "Total"]}>
          {(lines ?? []).map((l) => {
            const sub   = Number(l.qty) * Number(l.unit_price);
            const itbis = l.taxable ? sub * 0.18 : 0;
            const lineCost = costs?.find((c) => c.quote_line_id === l.id);
            return (
              <Tr key={l.id}>
                <Td>{l.service}</Td>
                <Td className="text-right tabular-nums">{Number(l.qty).toLocaleString("es-DO")}</Td>
                <Td className="text-right tabular-nums">{fmtMoney(Number(l.unit_price), l.currency)}</Td>
                <Td className="text-right tabular-nums text-[var(--color-text-muted)]">
                  {l.taxable ? fmtMoney(itbis, l.currency) : "—"}
                </Td>
                <Td className="text-right tabular-nums font-medium">
                  {fmtMoney(sub + itbis, l.currency)}
                </Td>
                {canSeeCosts && (
                  <Td className="text-right tabular-nums text-[var(--color-text-muted)]">
                    {lineCost ? fmtMoney(Number(lineCost.cost), lineCost.currency) : "—"}
                  </Td>
                )}
              </Tr>
            );
          })}
        </Table>

        {/* Totales */}
        <div className="p-4 border-t border-[var(--color-border)]">
          <dl className="ml-auto max-w-xs space-y-1 text-sm">
            <div className="flex justify-between">
              <dt className="text-[var(--color-text-muted)]">Subtotal</dt>
              <dd>{fmtMoney(totals.subtotal, quote.currency)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-[var(--color-text-muted)]">ITBIS (18%)</dt>
              <dd>{fmtMoney(totals.itbis, quote.currency)}</dd>
            </div>
            <div className="flex justify-between font-semibold border-t border-[var(--color-border)] pt-1">
              <dt>Total</dt>
              <dd>{fmtMoney(totals.total, quote.currency)}</dd>
            </div>

            {canSeeCosts && costSummary && (
              <>
                <div className="flex justify-between pt-2">
                  <dt className="text-[var(--color-text-muted)]">Costo total</dt>
                  <dd className="text-[var(--color-text-muted)]">
                    {fmtMoney(costSummary.total_cost, quote.currency)}
                  </dd>
                </div>
                <div className="flex justify-between font-medium">
                  <dt className="text-[var(--color-text-muted)]">Margen</dt>
                  <dd className={costSummary.margin >= 0 ? "text-[var(--color-success-text)]" : "text-[var(--color-danger)]"}>
                    {fmtMoney(costSummary.margin, quote.currency)}{" "}
                    ({costSummary.margin_pct.toFixed(1)}%)
                  </dd>
                </div>
              </>
            )}
          </dl>
        </div>
      </Card>

      {/* Acciones */}
      <Card>
        <h2 className="mb-3 font-semibold text-[var(--color-text)]">Acciones</h2>
        <div className="flex flex-wrap gap-2">
          {isDraft && (
            <Link href={`${base}/cotizaciones/${id}/editar`}>
              <Button type="button" variant="ghost">Editar</Button>
            </Link>
          )}

          {isDraft && (
            <form action={changeQuoteStatus}>
              <input type="hidden" name="id" value={id} />
              <input type="hidden" name="status" value="sent" />
              <Button>Marcar como enviada</Button>
            </form>
          )}

          {isSent && (
            <>
              <form action={changeQuoteStatus}>
                <input type="hidden" name="id" value={id} />
                <input type="hidden" name="status" value="accepted" />
                <Button>Marcar como aceptada</Button>
              </form>
              <form action={changeQuoteStatus}>
                <input type="hidden" name="id" value={id} />
                <input type="hidden" name="status" value="rejected" />
                <Button variant="ghost">Marcar como rechazada</Button>
              </form>
            </>
          )}

          {!isDraft && (
            <form action={changeQuoteStatus}>
              <input type="hidden" name="id" value={id} />
              <input type="hidden" name="status" value="draft" />
              <Button variant="ghost">Volver a borrador</Button>
            </form>
          )}

          <form action={duplicateQuote}>
            <input type="hidden" name="id" value={id} />
            <Button variant="ghost" type="submit">Duplicar</Button>
          </form>

          {effectiveStatus === "accepted" && (
            <form action={convertQuoteToShipment}>
              <input type="hidden" name="quote_id" value={id} />
              <Button type="submit">Crear embarque</Button>
            </form>
          )}

          {quote.status === "converted" && linkedShipment && (
            <Link href={`${base}/embarques/${linkedShipment.id}`}>
              <Button variant="ghost" type="button">Ver embarque {linkedShipment.number}</Button>
            </Link>
          )}

          <a href={`/api/documentos/cotizacion/${id}`} download>
            <Button variant="ghost" type="button">Generar PDF</Button>
          </a>
          <SendEmailTrigger
            documentType="quote"
            documentId={id}
            documentNumber={quote.number}
            defaultEmail={account?.email ?? ""}
            pdfHref={`/api/documentos/cotizacion/${id}`}
            action={sendQuotePdf}
          />
        </div>

        {isDraft && (
          <div className="mt-4 border-t border-[var(--color-border)] pt-4">
            <form action={deleteQuote}>
              <input type="hidden" name="id" value={id} />
              <Button variant="danger">Eliminar cotización</Button>
            </form>
          </div>
        )}

        {(emailLog ?? []).length > 0 && (
          <div className="mt-4 border-t border-[var(--color-border)] pt-4">
            <h3 className="mb-2 text-sm font-medium text-[var(--color-text-muted)]">Correos enviados</h3>
            <ul className="space-y-1">
              {(emailLog ?? []).map((e) => (
                <li key={e.id} className="flex items-center justify-between gap-2 text-sm">
                  <span className="truncate text-[var(--color-text)]">{e.to_email} — {e.subject}</span>
                  <span className={e.status === "sent" ? "text-[var(--color-success-text)]" : "text-[var(--color-danger)]"}>
                    {e.status === "sent" ? "Enviado" : "Fallido"}
                  </span>
                  <span className="shrink-0 text-[var(--color-text-muted)]">
                    {new Date(e.created_at).toLocaleDateString("es-DO")}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Card>

      {/* ── Costos estimados (solo can_see_costs) ── */}
      {canSeeCosts && (
        <Card>
          <h2 className="mb-3 font-semibold text-[var(--color-text)]">Costos estimados</h2>

          {!quoteCostSheet && (
            <>
              <p className="mb-4 text-sm text-[var(--color-text-muted)]">
                Registra los costos estimados de esta cotización para calcular la ganancia proyectada.
              </p>
              <form action={createOrGetQuoteCostSheet}>
                <input type="hidden" name="quote_id" value={id} />
                <Button type="submit" variant="secondary">Crear hoja de costos estimados</Button>
              </form>
            </>
          )}

          {quoteCostSheet && (() => {
            const saleLines = (lines ?? []).map((l) => ({
              qty:        Number(l.qty),
              unit_price: Number(l.unit_price),
              currency:   l.currency as "USD" | "DOP",
              tax_rate:   l.taxable ? 0.18 : 0,
            }));
            const expenseLines = (quoteCostLines ?? []).map((l) => ({
              qty:       Number(l.qty),
              unit_cost: Number(l.unit_cost),
              currency:  l.currency as "USD" | "DOP",
            }));
            const profit = calcProfit(saleLines, [], expenseLines, 1);

            return (
              <>
                {/* Resumen de ganancia estimada */}
                <div className="mb-4 p-4 space-y-1 text-sm rounded-[var(--radius)] border border-[var(--color-border)]">
                  <div className="flex justify-between">
                    <span className="text-[var(--color-text-muted)]">Venta estimada</span>
                    <span>{fmtMoney(profit.sale_usd, quote.currency)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--color-text-muted)]">Costo estimado</span>
                    <span>-{fmtMoney(profit.cost_usd, quote.currency)}</span>
                  </div>
                  <div className="border-t border-[var(--color-border)] pt-1 mt-1 flex justify-between font-medium">
                    <span>Ganancia estimada</span>
                    <span className={profit.profit_usd >= 0 ? "text-[var(--color-success-text)]" : "text-[var(--color-danger)]"}>
                      {fmtMoney(profit.profit_usd, quote.currency)}
                      {profit.margin_pct != null && ` (${profit.margin_pct}%)`}
                    </span>
                  </div>
                </div>

                {/* Tabla de líneas estimadas */}
                {(quoteCostLines ?? []).length > 0 && (
                  <div className="overflow-x-auto mb-4">
                    <table className="w-full text-sm border-collapse">
                      <thead>
                        <tr className="border-b border-[var(--color-border)]">
                          <th className="p-2 text-left font-medium text-[var(--color-text-muted)]">Descripción</th>
                          <th className="p-2 text-right font-medium text-[var(--color-text-muted)]">Monto</th>
                          <th className="p-2" />
                        </tr>
                      </thead>
                      <tbody>
                        {(quoteCostLines ?? []).map((line) => (
                          <tr key={line.id} className="border-b border-[var(--color-border)] last:border-0">
                            <td className="p-2 text-[var(--color-text)]">{line.description}</td>
                            <td className="p-2 text-right tabular-nums">
                              {fmtMoney(Number(line.qty) * Number(line.unit_cost), line.currency)}
                            </td>
                            <td className="p-2 text-right">
                              <form action={deleteQuoteCostSheetLine}>
                                <input type="hidden" name="id"       value={line.id} />
                                <input type="hidden" name="quote_id" value={id} />
                                <button type="submit" className="text-sm text-[var(--color-danger)] hover:underline">
                                  Eliminar
                                </button>
                              </form>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* Formulario agregar línea estimada */}
                <details className="mt-2">
                  <summary className="cursor-pointer text-sm font-medium text-[var(--color-primary)] hover:underline">
                    + Agregar costo estimado
                  </summary>
                  <form action={upsertQuoteCostSheetLine} className="mt-3 grid gap-3 sm:grid-cols-3">
                    <input type="hidden" name="cost_sheet_id" value={quoteCostSheet.id} />
                    <input type="hidden" name="quote_id"      value={id} />
                    <input type="hidden" name="line_type"     value="expense" />
                    <Field name="description" label="Descripción" required placeholder="Ej: Flete marítimo" />
                    <Field name="unit_cost"   label="Monto"       required type="number" min="0" step="0.01" placeholder="0.00" />
                    <select name="currency" defaultValue={quote.currency}
                      className="rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text)] mt-5">
                      <option value="USD">USD</option>
                      <option value="DOP">DOP</option>
                    </select>
                    <div className="sm:col-span-3">
                      <Button type="submit">Agregar</Button>
                    </div>
                  </form>
                </details>
              </>
            );
          })()}
        </Card>
      )}
    </div>
  );
}
