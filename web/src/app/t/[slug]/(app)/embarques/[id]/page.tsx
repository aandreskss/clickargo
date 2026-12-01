import { notFound } from "next/navigation";
import Link from "next/link";
import {
  Badge, Button, Card, EmptyState, Field, Notice, Table, Tabs, Td, Tr,
} from "@/components/ui";
import {
  STAGE_LABELS, STAGE_BADGE_COLORS, SHIPMENT_MODES, SHIPMENT_DIRECTIONS,
  SHIPMENT_FIELD_LABELS, DOCUMENT_KIND_OPTIONS, type BadgeColor,
} from "@/lib/field-packs";
import { decode } from "@/lib/messages";
import { createClient } from "@/lib/supabase/server";
import { nextStage, canAdvance, TERMINAL_STAGES, type StageKey } from "@/lib/stage-rules";
import { validateISO6346 } from "@/lib/container-validation";
import { advanceStage, cancelShipment, updateShipmentDates } from "@/app/actions/shipments";
import { assignMasterToShipment } from "@/app/actions/masters";
import { createCharge, deleteCharge, importFromQuote } from "@/app/actions/charges";
import { can } from "@/lib/permissions";
import { createPreInvoice } from "@/app/actions/pre-invoices";
import {
  uploadShipmentDocument, deleteShipmentDocument, sendArrivalNoticePdf, toggleDocumentVisibility,
  generateBlPdf, generateHblPdf, generateAwbPdf, generateHawbPdf,
  generateBookingRequestPdf, generateBookingConfirmationPdf,
  generateSalesSheetPdf, generateShippingInstructionsPdf,
} from "@/app/actions/documents";
import { createStorageStay, releaseStorageStay, createChargeFromStay, deleteStorageStay } from "@/app/actions/storage";
import { calcStay } from "@/lib/storage-math";
import {
  createOrGetCostSheet, upsertCostSheetLine, deleteCostSheetLine,
  applyFinancialCosts, closeCostSheet, reopenCostSheet,
  upsertReimbursable, deleteReimbursable,
  submitForApproval, approveCostSheet, returnCostSheet,
} from "@/app/actions/cost-sheets";
import { calcProfit, calcReimbursableBalance } from "@/lib/cost-sheet-math";
import { SendEmailTrigger } from "@/components/send-email-trigger";
import { FileDropZone } from "@/components/file-drop-zone";
import { ConfirmAction } from "@/components/confirm-action";
import CargoForm from "./cargo-form";
import { generateTrackingLink, revokeTrackingLink, enqueueManualNotification } from "@/app/actions/portal";
import { tenantExternalUrl, tenantBase } from "@/lib/tenant-url";

export default async function FichaEmbarque({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string; id: string }>;
  searchParams: Promise<{ ok?: string; error?: string; tab?: string; tracking_token?: string }>;
}) {
  const { slug, id } = await params;
  const { ok, error, tab = "resumen", tracking_token } = await searchParams;
  const base = await tenantBase();
  const activeTab = ["resumen","carga","tramites","cargos","costos","almacenaje","documentos","historial","tracking"].includes(tab) ? tab : "resumen";
  const okMsg    = decode(ok);
  const errorMsg = decode(error);

  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  const supabase = await createClient();
  const { data: t } = await supabase.rpc("tenant_by_slug", { _slug: slug });
  const tenant = t![0];

  const { data: { user } } = await supabase.auth.getUser();

  const [
    { data: ship },
    { data: containers },
    { data: events },
    { data: containerTypes },
  ] = await Promise.all([
    supabase.from("shipments")
      .select(`id, number, stage_key, mode, direction,
               origin_port_id, origin_port_tce_id,
               destination_port_id, destination_port_tce_id,
               incoterm, carrier_account_id, booking_number, bl_number,
               vessel_or_flight, voyage, etd, eta, atd, ata,
               cargo_description, packages, weight_kg, volume_cbm, exchange_rate,
               customer_reference, notes, internal_notes,
               account_id, shipper_account_id, consignee_account_id,
               notify_party_account_id, quote_id, master_id, created_at, updated_at,
               origin_agent_account_id, hbl_issued_by, freight_terms, customs_managed, customs_user_id,
               declaracion_num, liquidacion_num, declaracion_date, arrival_manifest_date,
               verificacion_date, caja_request_date, igra_num, igra_date, despacho_date,
               booking_date, container_cutoff_date, docs_cutoff_date,
               container_return_date, vgm_date`)
      .eq("id", id)
      .maybeSingle(),
    supabase.from("shipment_containers")
      .select("id, container_number, container_type_id, seal_number, weight_kg, notes")
      .eq("shipment_id", id)
      .order("created_at"),
    supabase.from("shipment_events")
      .select("id, kind, from_stage, to_stage, message, created_at")
      .eq("shipment_id", id)
      .order("created_at", { ascending: false }),
    supabase.from("container_types").select("code, name"),
  ]);

  if (!ship) notFound();

  // Load master data and tracking events if shipment has a master
  const [{ data: master }, { data: masterTrackingEvents }, { data: availableMasters }] =
    await Promise.all([
      ship.master_id
        ? supabase.from("masters").select("id, number, master_number, mode").eq("id", ship.master_id).maybeSingle()
        : Promise.resolve({ data: null }),
      ship.master_id
        ? supabase.from("tracking_events")
            .select("id, event_code, event_label, location, occurred_at, provider")
            .eq("master_id", ship.master_id)
            .order("occurred_at", { ascending: false })
            .limit(20)
        : Promise.resolve({ data: [] as Array<{ id: number; event_code: string; event_label: string; location: string | null; occurred_at: string; provider: string }> }),
      !ship.master_id
        ? supabase.from("masters")
            .select("id, number, master_number")
            .eq("mode", ship.mode)
            .not("stage_key", "in", "(completed,cancelled)")
            .order("number")
            .limit(50)
        : Promise.resolve({ data: [] as Array<{ id: string; number: string; master_number: string }> }),
    ]);

  const stageKey = ship.stage_key as StageKey;
  const isTerminal = TERMINAL_STAGES.has(stageKey);

  // Cargar cuentas y puertos referenciados
  const accountIds = [
    ship.account_id,
    ship.carrier_account_id,
    ship.shipper_account_id,
    ship.consignee_account_id,
    ship.notify_party_account_id,
    ship.origin_agent_account_id,
  ].filter(Boolean) as string[];

  const portCodes  = [ship.origin_port_id, ship.destination_port_id].filter(Boolean) as string[];
  const tcePorts   = [ship.origin_port_tce_id, ship.destination_port_tce_id].filter(Boolean) as string[];

  // Verificar can_see_costs para el tab de Cargos
  const { data: membership } = await supabase
    .from("memberships")
    .select("can_see_costs, can_see_referrals, can_approve_cost_sheets, role")
    .eq("tenant_id", tenant.id)
    .eq("user_id", user!.id)
    .maybeSingle();
  const canSeeCosts     = membership?.can_see_costs === true;
  const canSeeReferrals = membership?.can_see_referrals === true;

  const [{ data: relatedAccounts }, { data: ports }, { data: tcePortEntries }, { data: shipmentDocs }] = await Promise.all([
    accountIds.length > 0
      ? supabase.from("accounts").select("id, name, email").in("id", accountIds)
      : Promise.resolve({ data: [] as { id: string; name: string; email: string | null }[] }),
    portCodes.length > 0
      ? supabase.from("ports").select("code, name, country_code").in("code", portCodes)
      : Promise.resolve({ data: [] as { code: string; name: string; country_code: string }[] }),
    tcePorts.length > 0
      ? supabase.from("tenant_catalog_entries").select("id, code, name").in("id", tcePorts)
      : Promise.resolve({ data: [] as { id: string; code: string; name: string }[] }),
    supabase.from("shipment_documents")
      .select("id, title, kind, mime_type, size_bytes, visible_to_customer, created_at, uploaded_by")
      .eq("shipment_id", id)
      .order("created_at"),
  ]);

  // Datos del tab Cargos (solo cuando corresponde — siempre cargamos, es liviano)
  const [
    { data: charges },
    { data: chargeCosts },
    { data: chargeTypes },
    { data: allAccounts },
    { data: marginRows },
  ] = await Promise.all([
    supabase
      .from("shipment_charges")
      .select("id, charge_type_id, description, quantity, unit, unit_price, currency, tax_rate, bill_to_account_id, pre_invoice_id, sort_order")
      .eq("shipment_id", id)
      .order("sort_order"),
    canSeeCosts
      ? supabase
          .from("shipment_charge_costs")
          .select("shipment_charge_id, vendor_account_id, unit_cost, currency")
          .in("shipment_charge_id", (await supabase.from("shipment_charges").select("id").eq("shipment_id", id)).data?.map((c) => c.id) ?? [])
      : Promise.resolve({ data: null }),
    supabase.from("charge_types").select("code, name, default_unit, itbis_aplica"),
    supabase.from("accounts").select("id, name, kind").eq("tenant_id", tenant.id).limit(200),
    canSeeCosts
      ? supabase.from("shipment_margin").select("currency, venta, costo, margen, margen_pct").eq("shipment_id", id)
      : Promise.resolve({ data: null }),
  ]);

  const { data: customsBrokers } = await supabase
    .from("memberships")
    .select("user_id, profiles(full_name)")
    .eq("tenant_id", tenant.id)
    .eq("role", "customs_broker")
    .eq("is_active", true);

  // Tracking link (para sección en tab Resumen)
  const { data: trackingLink } = await supabase
    .from("tracking_links")
    .select("id, revoked_at, created_at")
    .eq("tenant_id", tenant.id)
    .eq("shipment_id", id)
    .maybeSingle();

  // Datos del tab Almacenaje
  const { data: storageStays } = await supabase
    .from("storage_stays")
    .select("id, in_date, out_date, free_days, sell_rate_per_day, currency, status, charge_id, location_note, notes, provider:accounts!provider_account_id(id, name), cost:storage_stay_costs(cost_rate_per_day, vendor_invoice_ref)")
    .eq("shipment_id", id)
    .order("in_date");

  // Datos del tab Costos (gated on canSeeCosts)
  let costSheet:      { id: string; status: string; closed_at: string | null; closed_by: string | null; close_notes: string | null; created_at: string; submitted_by: string | null; submitted_at: string | null; returned_comment: string | null } | null = null;
  let costSheetLines: Array<{ id: string; cost_sheet_id: string; line_type: string; charge_type_code: string | null; description: string; vendor_account_id: string | null; vendor_invoice_ref: string | null; qty: number; unit_cost: number; currency: string; expense_date: string | null; payment_status: string; paid_at: string | null; paid_ref: string | null; rule_ref: string | null; notes: string | null; sort_order: number }> | null = null;
  let reimbursables:  Array<{ id: string; reimbursable_type: string; description: string; vendor_account_id: string | null; amount: number; currency: string; expense_date: string | null; notes: string | null; sort_order: number }> | null = null;
  let financialRules: Array<{ rule_key: string; enabled: boolean; rate: number | null; fixed_amount: number | null; currency: string | null }> | null = null;
  // N1: config comercial y estado de aprobación
  let commercialConfig: { allow_self_approval: boolean } | null = null;
  let submittedByCurrentUser = false;

  if (canSeeCosts) {
    const { data: cs } = await supabase
      .from("cost_sheets")
      .select("id, status, closed_at, closed_by, close_notes, created_at, submitted_by, submitted_at, returned_comment")
      .eq("shipment_id", id)
      .eq("tenant_id", tenant.id)
      .maybeSingle();
    costSheet = cs;

    if (cs) {
      // N1: config comercial para allow_self_approval
      const { data: ccData } = await supabase
        .from("tenant_commercial_config")
        .select("allow_self_approval")
        .eq("tenant_id", tenant.id)
        .maybeSingle();
      commercialConfig = ccData;

      // N1: determinar si el usuario actual envió la hoja
      const { data: { user: currentUser } } = await supabase.auth.getUser();
      submittedByCurrentUser = cs.submitted_by === currentUser?.id;
    }

    const [linesRes, reimRes, rulesRes] = await Promise.all([
      cs
        ? supabase.from("cost_sheet_lines")
            .select("id, cost_sheet_id, line_type, charge_type_code, description, vendor_account_id, vendor_invoice_ref, qty, unit_cost, currency, expense_date, payment_status, paid_at, paid_ref, rule_ref, notes, sort_order")
            .eq("cost_sheet_id", cs.id)
            .eq("tenant_id", tenant.id)
            .order("sort_order")
        : Promise.resolve({ data: null }),
      supabase.from("shipment_reimbursables")
        .select("id, reimbursable_type, description, vendor_account_id, amount, currency, expense_date, notes, sort_order")
        .eq("shipment_id", id)
        .eq("tenant_id", tenant.id)
        .order("sort_order"),
      supabase.from("tenant_financial_config")
        .select("rule_key, enabled, rate, fixed_amount, currency")
        .eq("tenant_id", tenant.id)
        .eq("enabled", true),
    ]);

    costSheetLines = linesRes.data ?? [];
    reimbursables  = reimRes.data ?? [];
    financialRules = rulesRes.data ?? [];
  }

  // N1: Referidos vinculados al cliente del embarque (gated en can_see_referrals)
  let activeReferrals: Array<{
    id: string;
    name: string;
    payment_type: string;
    rate: number | null;
    fixed_amount: number | null;
    currency: string | null;
  }> = [];

  if (canSeeReferrals && costSheet && ship.account_id) {
    const { data: referralLinks } = await supabase
      .from("referral_client_links")
      .select("referrals(id, name, payment_type, rate, fixed_amount, currency, active)")
      .eq("account_id", ship.account_id)
      .eq("tenant_id", tenant.id);

    activeReferrals = (referralLinks ?? []).flatMap((l) => {
      const r = l.referrals as unknown as {
        id: string; name: string; payment_type: string;
        rate: number | null; fixed_amount: number | null;
        currency: string | null; active: boolean;
      } | null;
      return r?.active ? [r] : [];
    });
  }

  const accountName = (aid: string | null | undefined) =>
    relatedAccounts?.find((a) => a.id === aid)?.name ?? "—";
  const portName = (code: string | null | undefined, tceId?: string | null) => {
    if (tceId) {
      const t = tcePortEntries?.find((e) => e.id === tceId);
      if (t) return `${t.name} (${t.code})`;
    }
    const p = ports?.find((p) => p.code === code);
    return p ? `${p.name} (${p.country_code})` : (code ?? "—");
  };
  const ctLabel = (code: string | null | undefined) =>
    containerTypes?.find((c) => c.code === code)?.name ?? code ?? "—";

  // Siguiente etapa y validación de avance (server-side)
  const nextKey = isTerminal ? null : nextStage(stageKey);
  const advanceCheck = nextKey
    ? canAdvance(
        {
          account_id:          ship.account_id,
          mode:                ship.mode,
          direction:           ship.direction,
          origin_port_id:      ship.origin_port_id,
          destination_port_id: ship.destination_port_id,
          carrier_account_id:  ship.carrier_account_id,
          booking_number:      ship.booking_number,
          etd:                 ship.etd,
          eta:                 ship.eta,
          ata:                 ship.ata,
        },
        nextKey
      )
    : null;

  const missingLabel =
    advanceCheck && !advanceCheck.ok
      ? advanceCheck.missing.map((f) => SHIPMENT_FIELD_LABELS[f] ?? f).join(", ")
      : "";

  const baseUrl = `${base}/embarques/${id}`;
  const TABS = [
    { value: "resumen",    label: "Resumen",             href: `${baseUrl}?tab=resumen`    },
    { value: "carga",      label: "Carga y contenedores", href: `${baseUrl}?tab=carga`      },
    { value: "tramites",   label: "Trámites",            href: `${baseUrl}?tab=tramites`   },
    { value: "cargos",     label: "Cargos",              href: `${baseUrl}?tab=cargos`     },
    ...(canSeeCosts ? [{ value: "costos", label: "Costos", href: `${baseUrl}?tab=costos` }] : []),
    { value: "almacenaje", label: "Almacenaje",          href: `${baseUrl}?tab=almacenaje` },
    { value: "documentos", label: "Documentos",          href: `${baseUrl}?tab=documentos` },
    { value: "historial",  label: "Historial",           href: `${baseUrl}?tab=historial`  },
    { value: "tracking",   label: "Tracking",            href: `${baseUrl}?tab=tracking`   },
  ];

  // Helpers para tab Cargos
  const fmtMoney = (n: number, cur = "USD") =>
    new Intl.NumberFormat("es-DO", { style: "currency", currency: cur }).format(n);
  const ctName = (code: string) =>
    chargeTypes?.find((c) => c.code === code)?.name ?? code;
  const costOf = (chargeId: string) =>
    chargeCosts?.find((c) => c.shipment_charge_id === chargeId);
  const unitLabel: Record<string, string> = {
    container: "Contenedor", kg: "Kg", cbm: "CBM", unit: "Unidad", flat: "Global", day: "Día",
  };

  const eventCodeLabel: Record<string, string> = {
    "vessel.departure":          "Salida de buque",
    "vessel.arrival":            "Llegada de buque",
    "container.pickup":          "Recogida de contenedor",
    "container.discharge":       "Descarga de contenedor",
    "container.delivery":        "Entrega de contenedor",
    "container.customs_release": "Liberación aduanera",
    "container.customs_hold":    "Retención aduanera",
  };

  const badgeColor = (STAGE_BADGE_COLORS[stageKey] ?? "default") as BadgeColor;
  const stageLabel = STAGE_LABELS[stageKey] ?? stageKey;
  const modeLabel  = SHIPMENT_MODES.find((m) => m.value === ship.mode)?.label ?? ship.mode ?? "—";
  const dirLabel   = SHIPMENT_DIRECTIONS.find((d) => d.value === ship.direction)?.label ?? ship.direction ?? "—";

  const eventKindLabel: Record<string, string> = {
    stage_changed: "Etapa",
    eta_changed:   "ETA cambiada",
    note:          "Nota",
    document:      "Documento",
    tracking:      "Tracking",
    system:        "Sistema",
  };

  return (
    <div className="space-y-5">
      {/* Cabecera */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold text-[var(--color-text)]">{ship.number}</h1>
            <Badge color={badgeColor}>{stageLabel}</Badge>
          </div>
          <p className="mt-1 text-sm text-[var(--color-text-muted)]">
            {accountName(ship.account_id)} ·{" "}
            {portName(ship.origin_port_id, ship.origin_port_tce_id)} → {portName(ship.destination_port_id, ship.destination_port_tce_id)} ·{" "}
            {modeLabel} — {dirLabel}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Link href={`${base}/embarques`}>
            <Button variant="ghost" type="button">← Volver</Button>
          </Link>
          {!isTerminal && (
            <Link href={`${base}/embarques/${id}/editar`}>
              <Button variant="ghost" type="button">Editar</Button>
            </Link>
          )}
          {nextKey && (
            <form action={advanceStage}>
              <input type="hidden" name="id" value={id} />
              <input type="hidden" name="to_stage" value={nextKey} />
              {advanceCheck?.ok ? (
                <Button type="submit">Avanzar a {STAGE_LABELS[nextKey]}</Button>
              ) : (
                <span title={`Faltan: ${missingLabel}`} className="inline-block">
                  <Button type="button" disabled>Avanzar a {STAGE_LABELS[nextKey]}</Button>
                </span>
              )}
            </form>
          )}
        </div>
      </div>

      <Notice error={errorMsg} info={okMsg} />

      {/* Tabs de navegación */}
      <Tabs tabs={TABS} active={activeTab} />

      {/* ── Tab: Resumen ── */}
      {activeTab === "resumen" && (
        <Card>
          <dl className="grid gap-y-4 gap-x-6 sm:grid-cols-2 text-sm">
            <div>
              <dt className="font-medium text-[var(--color-text-muted)]">Cliente</dt>
              <dd className="text-[var(--color-text)]">{accountName(ship.account_id)}</dd>
            </div>
            <div>
              <dt className="font-medium text-[var(--color-text-muted)]">Modo</dt>
              <dd className="text-[var(--color-text)]">{modeLabel} — {dirLabel}</dd>
            </div>
            <div>
              <dt className="font-medium text-[var(--color-text-muted)]">Puerto de origen</dt>
              <dd className="text-[var(--color-text)]">{portName(ship.origin_port_id, ship.origin_port_tce_id)}</dd>
            </div>
            <div>
              <dt className="font-medium text-[var(--color-text-muted)]">Puerto de destino</dt>
              <dd className="text-[var(--color-text)]">{portName(ship.destination_port_id, ship.destination_port_tce_id)}</dd>
            </div>
            {ship.incoterm && (
              <div>
                <dt className="font-medium text-[var(--color-text-muted)]">Incoterm</dt>
                <dd className="text-[var(--color-text)]">{ship.incoterm}</dd>
              </div>
            )}
            {ship.carrier_account_id && (
              <div>
                <dt className="font-medium text-[var(--color-text-muted)]">Naviera / Aerolínea</dt>
                <dd className="text-[var(--color-text)]">{accountName(ship.carrier_account_id)}</dd>
              </div>
            )}
            {ship.booking_number && (
              <div>
                <dt className="font-medium text-[var(--color-text-muted)]">Booking</dt>
                <dd className="font-mono text-[var(--color-text)]">{ship.booking_number}</dd>
              </div>
            )}
            {ship.bl_number && (
              <div>
                <dt className="font-medium text-[var(--color-text-muted)]">BL</dt>
                <dd className="font-mono text-[var(--color-text)]">{ship.bl_number}</dd>
              </div>
            )}
            {ship.vessel_or_flight && (
              <div>
                <dt className="font-medium text-[var(--color-text-muted)]">Nave / Vuelo</dt>
                <dd className="text-[var(--color-text)]">
                  {ship.vessel_or_flight}
                  {ship.voyage ? ` — Viaje ${ship.voyage}` : ""}
                </dd>
              </div>
            )}
            <div>
              <dt className="font-medium text-[var(--color-text-muted)]">ETD / ATD</dt>
              <dd className="text-[var(--color-text)]">{ship.etd ?? "—"} / {ship.atd ?? "—"}</dd>
            </div>
            <div>
              <dt className="font-medium text-[var(--color-text-muted)]">ETA / ATA</dt>
              <dd className="text-[var(--color-text)]">{ship.eta ?? "—"} / {ship.ata ?? "—"}</dd>
            </div>
            {ship.customer_reference && (
              <div>
                <dt className="font-medium text-[var(--color-text-muted)]">Ref. cliente</dt>
                <dd className="text-[var(--color-text)]">{ship.customer_reference}</dd>
              </div>
            )}
            {ship.shipper_account_id && (
              <div>
                <dt className="font-medium text-[var(--color-text-muted)]">Embarcador</dt>
                <dd className="text-[var(--color-text)]">{accountName(ship.shipper_account_id)}</dd>
              </div>
            )}
            {ship.consignee_account_id && (
              <div>
                <dt className="font-medium text-[var(--color-text-muted)]">Consignatario</dt>
                <dd className="text-[var(--color-text)]">{accountName(ship.consignee_account_id)}</dd>
              </div>
            )}
            {ship.notify_party_account_id && (
              <div>
                <dt className="font-medium text-[var(--color-text-muted)]">Notify party</dt>
                <dd className="text-[var(--color-text)]">{accountName(ship.notify_party_account_id)}</dd>
              </div>
            )}
            {ship.quote_id && (
              <div>
                <dt className="font-medium text-[var(--color-text-muted)]">Cotización de origen</dt>
                <dd>
                  <Link
                    href={`${base}/cotizaciones/${ship.quote_id}`}
                    className="text-[var(--color-primary)] hover:underline"
                  >
                    Ver cotización
                  </Link>
                </dd>
              </div>
            )}
            {ship.notes && (
              <div className="sm:col-span-2">
                <dt className="font-medium text-[var(--color-text-muted)]">Notas</dt>
                <dd className="whitespace-pre-wrap text-[var(--color-text)]">{ship.notes}</dd>
              </div>
            )}
            {ship.internal_notes && (
              <div className="sm:col-span-2">
                <dt className="font-medium text-[var(--color-text-muted)]">Notas internas</dt>
                <dd className="whitespace-pre-wrap text-xs text-[var(--color-text-muted)]">
                  {ship.internal_notes}
                </dd>
              </div>
            )}
          </dl>
          <div className="mt-4 border-t border-[var(--color-border)] pt-4 flex flex-wrap gap-2">
            <a href={`/api/documentos/embarque-aviso/${id}`} download>
              <Button variant="ghost" type="button">Aviso de llegada PDF</Button>
            </a>
            <SendEmailTrigger
              documentType="arrival_notice"
              documentId={id}
              documentNumber={ship.number}
              defaultEmail={relatedAccounts?.find((a) => a.id === (ship.consignee_account_id ?? ship.account_id))?.email ?? ""}
              pdfHref={`/api/documentos/embarque-aviso/${id}`}
              action={sendArrivalNoticePdf}
            />
          </div>

          {/* Notificar al cliente */}
          {ship.account_id && can(membership?.role ?? "viewer", "shipments", "edit") && (
            <div className="mt-4 border-t border-[var(--color-border)] pt-4">
              <h3 className="mb-2 text-sm font-semibold">Notificar al cliente</h3>
              <p className="mb-2 text-xs text-[var(--color-text-muted)]">
                Envía un aviso de actualización al correo configurado en las preferencias del cliente.
              </p>
              <form action={enqueueManualNotification}>
                <input type="hidden" name="shipment_id" value={id} />
                <Button type="submit" variant="secondary">Enviar notificación</Button>
              </form>
            </div>
          )}

          {/* Enlace público de seguimiento */}
          <div className="mt-4 border-t border-[var(--color-border)] pt-4">
            <h3 className="mb-2 text-sm font-semibold">Enlace público de seguimiento</h3>
            {tracking_token && (
              <div className="mb-3 rounded bg-[var(--color-surface-subtle)] p-3 text-sm">
                <p className="mb-1 font-medium text-[var(--color-text)]">Enlace generado (cópialo ahora — no volverá a mostrarse):</p>
                <code className="break-all text-xs">
                  {tenantExternalUrl(slug, `/seguimiento/${tracking_token}`)}
                </code>
              </div>
            )}
            {!trackingLink || trackingLink.revoked_at ? (
              <form action={generateTrackingLink}>
                <input type="hidden" name="shipment_id" value={id} />
                <Button type="submit" variant="ghost">Generar enlace público</Button>
              </form>
            ) : (
              <div className="flex items-center gap-3 text-sm">
                <span className="text-[var(--color-text-muted)]">Enlace activo desde {new Date(trackingLink.created_at).toLocaleDateString("es-DO")}</span>
                <form action={revokeTrackingLink}>
                  <input type="hidden" name="shipment_id" value={id} />
                  <Button type="submit" variant="danger">Revocar</Button>
                </form>
                <form action={generateTrackingLink}>
                  <input type="hidden" name="shipment_id" value={id} />
                  <Button type="submit" variant="ghost">Regenerar</Button>
                </form>
              </div>
            )}
          </div>
        </Card>
      )}

      {/* ── Tab: Carga y contenedores ── */}
      {activeTab === "carga" && (
        <div className="space-y-4">
          <Card>
            <h2 className="mb-3 font-semibold text-[var(--color-text)]">Descripción de carga</h2>
            <dl className="grid gap-4 sm:grid-cols-3 text-sm">
              {ship.cargo_description && (
                <div className="sm:col-span-3">
                  <dt className="font-medium text-[var(--color-text-muted)]">Descripción</dt>
                  <dd className="whitespace-pre-wrap text-[var(--color-text)]">{ship.cargo_description}</dd>
                </div>
              )}
              <div>
                <dt className="font-medium text-[var(--color-text-muted)]">Bultos</dt>
                <dd className="text-[var(--color-text)]">
                  {ship.packages != null ? ship.packages.toLocaleString("es-DO") : "—"}
                </dd>
              </div>
              <div>
                <dt className="font-medium text-[var(--color-text-muted)]">Peso (kg)</dt>
                <dd className="text-[var(--color-text)]">
                  {ship.weight_kg != null ? Number(ship.weight_kg).toLocaleString("es-DO") : "—"}
                </dd>
              </div>
              <div>
                <dt className="font-medium text-[var(--color-text-muted)]">Volumen (m³)</dt>
                <dd className="text-[var(--color-text)]">
                  {ship.volume_cbm != null ? Number(ship.volume_cbm).toLocaleString("es-DO") : "—"}
                </dd>
              </div>
            </dl>
          </Card>

          {ship.mode === "ocean" && (
            <Card className="p-0">
              <div className="p-4 border-b border-[var(--color-border)]">
                <h2 className="font-semibold text-[var(--color-text)]">Contenedores</h2>
              </div>
              {(containers ?? []).length === 0 ? (
                <div className="p-6">
                  <EmptyState
                    title="Sin contenedores"
                    description="Agrega contenedores al editar el embarque."
                  />
                </div>
              ) : (
                <Table cols={["Contenedor", "Tipo", "Precinto", "Peso (kg)", "Notas"]}>
                  {(containers ?? []).map((c) => {
                    const isoCheck = c.container_number
                      ? validateISO6346(c.container_number)
                      : null;
                    return (
                      <Tr key={c.id}>
                        <Td>
                          <span className="font-mono">{c.container_number ?? "—"}</span>
                          {isoCheck && !isoCheck.valid && (
                            <span
                              className="ml-2 text-xs text-[var(--color-warning)]"
                              title={isoCheck.reason}
                            >
                              ⚠ Formato inválido
                            </span>
                          )}
                        </Td>
                        <Td>{ctLabel(c.container_type_id)}</Td>
                        <Td className="font-mono">{c.seal_number ?? "—"}</Td>
                        <Td className="text-right tabular-nums">
                          {c.weight_kg != null ? Number(c.weight_kg).toLocaleString("es-DO") : "—"}
                        </Td>
                        <Td>{c.notes ?? "—"}</Td>
                      </Tr>
                    );
                  })}
                </Table>
              )}
            </Card>
          )}

          {ship.mode === "air" && (
            <Card>
              <EmptyState
                title="Embarque aéreo"
                description="Los embarques aéreos no tienen contenedores."
              />
            </Card>
          )}
        </div>
      )}

      {/* ── Tab: Trámites ── */}
      {activeTab === "tramites" && (() => {
        const fmtDate = (d: string | null) => d ?? "";
        const agents   = (allAccounts ?? []).filter((a) => a.kind === "agent");
        const canEdit  = !isTerminal;
        const isImport = ship.direction === "import" || !ship.direction;
        const isExport = ship.direction === "export";

        return (
          <form action={updateShipmentDates} className="space-y-6">
            <input type="hidden" name="id" value={id} />

            {/* Agente de origen y BL */}
            <Card>
              <h2 className="mb-4 font-semibold text-[var(--color-text)]">Agente de origen y BL</h2>
              <div className="grid gap-4 sm:grid-cols-2 text-sm">
                <label className="block">
                  <span className="mb-1 block font-medium text-[var(--color-text)]">Agente de origen</span>
                  <select
                    name="origin_agent_account_id"
                    disabled={!canEdit}
                    defaultValue={ship.origin_agent_account_id ?? ""}
                    className="w-full rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2.5 text-base text-[var(--color-text)] outline-none focus:border-[var(--color-border-focus)] focus:ring-2 focus:ring-[var(--color-border-focus)]/20 disabled:opacity-50"
                  >
                    <option value="">— Sin agente —</option>
                    {agents.map((a) => (
                      <option key={a.id} value={a.id}>{a.name}</option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className="mb-1 block font-medium text-[var(--color-text)]">Origen del HBL/HAWB</span>
                  <select
                    name="hbl_issued_by"
                    disabled={!canEdit}
                    defaultValue={ship.hbl_issued_by ?? ""}
                    className="w-full rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2.5 text-base text-[var(--color-text)] outline-none focus:border-[var(--color-border-focus)] focus:ring-2 focus:ring-[var(--color-border-focus)]/20 disabled:opacity-50"
                  >
                    <option value="">— Sin especificar —</option>
                    <option value="us">Nuestro (lo emitimos nosotros)</option>
                    <option value="origin_agent">Del agente de origen</option>
                  </select>
                </label>
                <label className="block">
                  <span className="mb-1 block font-medium text-[var(--color-text)]">Flete</span>
                  <select
                    name="freight_terms"
                    disabled={!canEdit}
                    defaultValue={ship.freight_terms ?? ""}
                    className="w-full rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2.5 text-base text-[var(--color-text)] outline-none focus:border-[var(--color-border-focus)] focus:ring-2 focus:ring-[var(--color-border-focus)]/20 disabled:opacity-50"
                  >
                    <option value="">— Sin especificar —</option>
                    <option value="prepaid">Prepago</option>
                    <option value="collect">Por cobrar</option>
                  </select>
                </label>
              </div>
            </Card>

            {/* Gestión aduanal */}
            <Card>
              <h2 className="mb-4 font-semibold text-[var(--color-text)]">Gestión aduanal</h2>
              <div className="grid gap-4 sm:grid-cols-2 text-sm">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox" name="customs_managed" value="true"
                    disabled={!canEdit}
                    defaultChecked={ship.customs_managed ?? false}
                    className="h-4 w-4 rounded border-[var(--color-border)] accent-[var(--color-primary)]"
                  />
                  <span className="font-medium text-[var(--color-text)]">Lleva gestión aduanal en destino</span>
                </label>
                <label className="block">
                  <span className="mb-1 block font-medium text-[var(--color-text)]">Agente aduanal asignado</span>
                  <select
                    name="customs_user_id"
                    disabled={!canEdit}
                    defaultValue={ship.customs_user_id ?? ""}
                    className="w-full rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2.5 text-base text-[var(--color-text)] outline-none focus:border-[var(--color-border-focus)] focus:ring-2 focus:ring-[var(--color-border-focus)]/20 disabled:opacity-50"
                  >
                    <option value="">— Sin asignar —</option>
                    {(customsBrokers ?? []).map((m) => (
                      <option key={m.user_id} value={m.user_id}>
                        {(m.profiles as { full_name?: string } | null)?.full_name ?? m.user_id}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </Card>

            {/* Fechas de importación */}
            {isImport && (
              <Card>
                <h2 className="mb-4 font-semibold text-[var(--color-text)]">Fechas de aduana (importación)</h2>
                <div className="grid gap-4 sm:grid-cols-2 text-sm">
                  <Field label="N° de declaración" name="declaracion_num" required={false} defaultValue={ship.declaracion_num ?? ""} />
                  <Field label="N° de liquidación" name="liquidacion_num" required={false} defaultValue={ship.liquidacion_num ?? ""} />
                  <label className="block">
                    <span className="mb-1 block font-medium text-[var(--color-text)]">Fecha de declaración <span className="font-normal text-[var(--color-text-muted)]">(opcional)</span></span>
                    <input type="date" name="declaracion_date" disabled={!canEdit} defaultValue={fmtDate(ship.declaracion_date)} className="w-full rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2.5 text-base text-[var(--color-text)] outline-none focus:border-[var(--color-border-focus)] focus:ring-2 focus:ring-[var(--color-border-focus)]/20 disabled:opacity-50" />
                  </label>
                  <label className="block">
                    <span className="mb-1 block font-medium text-[var(--color-text)]">Manifiesto de arribo <span className="font-normal text-[var(--color-text-muted)]">(opcional)</span></span>
                    <input type="date" name="arrival_manifest_date" disabled={!canEdit} defaultValue={fmtDate(ship.arrival_manifest_date)} className="w-full rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2.5 text-base text-[var(--color-text)] outline-none focus:border-[var(--color-border-focus)] focus:ring-2 focus:ring-[var(--color-border-focus)]/20 disabled:opacity-50" />
                  </label>
                  <label className="block">
                    <span className="mb-1 block font-medium text-[var(--color-text)]">Verificación <span className="font-normal text-[var(--color-text-muted)]">(opcional)</span></span>
                    <input type="date" name="verificacion_date" disabled={!canEdit} defaultValue={fmtDate(ship.verificacion_date)} className="w-full rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2.5 text-base text-[var(--color-text)] outline-none focus:border-[var(--color-border-focus)] focus:ring-2 focus:ring-[var(--color-border-focus)]/20 disabled:opacity-50" />
                  </label>
                  <label className="block">
                    <span className="mb-1 block font-medium text-[var(--color-text)]">Solicitud de caja <span className="font-normal text-[var(--color-text-muted)]">(opcional)</span></span>
                    <input type="date" name="caja_request_date" disabled={!canEdit} defaultValue={fmtDate(ship.caja_request_date)} className="w-full rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2.5 text-base text-[var(--color-text)] outline-none focus:border-[var(--color-border-focus)] focus:ring-2 focus:ring-[var(--color-border-focus)]/20 disabled:opacity-50" />
                  </label>
                  <Field label="N° IGRA" name="igra_num" required={false} defaultValue={ship.igra_num ?? ""} hint="Al registrar IGRA + fecha, el embarque pasa automáticamente a 'Liberado para entrega'." />
                  <label className="block">
                    <span className="mb-1 block font-medium text-[var(--color-text)]">Fecha IGRA <span className="font-normal text-[var(--color-text-muted)]">(opcional)</span></span>
                    <input type="date" name="igra_date" disabled={!canEdit} defaultValue={fmtDate(ship.igra_date)} className="w-full rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2.5 text-base text-[var(--color-text)] outline-none focus:border-[var(--color-border-focus)] focus:ring-2 focus:ring-[var(--color-border-focus)]/20 disabled:opacity-50" />
                  </label>
                  <label className="block">
                    <span className="mb-1 block font-medium text-[var(--color-text)]">Fecha de despacho <span className="font-normal text-[var(--color-text-muted)]">(opcional)</span></span>
                    <input type="date" name="despacho_date" disabled={!canEdit} defaultValue={fmtDate(ship.despacho_date)} className="w-full rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2.5 text-base text-[var(--color-text)] outline-none focus:border-[var(--color-border-focus)] focus:ring-2 focus:ring-[var(--color-border-focus)]/20 disabled:opacity-50" />
                  </label>
                </div>
              </Card>
            )}

            {/* Fechas de exportación */}
            {isExport && (
              <Card>
                <h2 className="mb-4 font-semibold text-[var(--color-text)]">Fechas de exportación</h2>
                <div className="grid gap-4 sm:grid-cols-2 text-sm">
                  <label className="block">
                    <span className="mb-1 block font-medium text-[var(--color-text)]">Fecha de booking <span className="font-normal text-[var(--color-text-muted)]">(opcional)</span></span>
                    <input type="date" name="booking_date" disabled={!canEdit} defaultValue={fmtDate(ship.booking_date)} className="w-full rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2.5 text-base text-[var(--color-text)] outline-none focus:border-[var(--color-border-focus)] focus:ring-2 focus:ring-[var(--color-border-focus)]/20 disabled:opacity-50" />
                  </label>
                  <label className="block">
                    <span className="mb-1 block font-medium text-[var(--color-text)]">Corte de contenedor <span className="font-normal text-[var(--color-text-muted)]">(opcional)</span></span>
                    <input type="date" name="container_cutoff_date" disabled={!canEdit} defaultValue={fmtDate(ship.container_cutoff_date)} className="w-full rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2.5 text-base text-[var(--color-text)] outline-none focus:border-[var(--color-border-focus)] focus:ring-2 focus:ring-[var(--color-border-focus)]/20 disabled:opacity-50" />
                  </label>
                  <label className="block">
                    <span className="mb-1 block font-medium text-[var(--color-text)]">Corte de documentos <span className="font-normal text-[var(--color-text-muted)]">(opcional)</span></span>
                    <input type="date" name="docs_cutoff_date" disabled={!canEdit} defaultValue={fmtDate(ship.docs_cutoff_date)} className="w-full rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2.5 text-base text-[var(--color-text)] outline-none focus:border-[var(--color-border-focus)] focus:ring-2 focus:ring-[var(--color-border-focus)]/20 disabled:opacity-50" />
                  </label>
                  <label className="block">
                    <span className="mb-1 block font-medium text-[var(--color-text)]">Devolución de contenedor <span className="font-normal text-[var(--color-text-muted)]">(opcional)</span></span>
                    <input type="date" name="container_return_date" disabled={!canEdit} defaultValue={fmtDate(ship.container_return_date)} className="w-full rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2.5 text-base text-[var(--color-text)] outline-none focus:border-[var(--color-border-focus)] focus:ring-2 focus:ring-[var(--color-border-focus)]/20 disabled:opacity-50" />
                  </label>
                  <label className="block">
                    <span className="mb-1 block font-medium text-[var(--color-text)]">Fecha VGM <span className="font-normal text-[var(--color-text-muted)]">(opcional)</span></span>
                    <input type="date" name="vgm_date" disabled={!canEdit} defaultValue={fmtDate(ship.vgm_date)} className="w-full rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2.5 text-base text-[var(--color-text)] outline-none focus:border-[var(--color-border-focus)] focus:ring-2 focus:ring-[var(--color-border-focus)]/20 disabled:opacity-50" />
                  </label>
                </div>
              </Card>
            )}

            {canEdit && (
              <div>
                <Button type="submit">Guardar trámites</Button>
              </div>
            )}
          </form>
        );
      })()}

      {/* ── Tab: Historial ── */}
      {activeTab === "historial" && (
        <Card className="p-0">
          <div className="p-4 border-b border-[var(--color-border)]">
            <h2 className="font-semibold text-[var(--color-text)]">Historial de eventos</h2>
          </div>
          {(events ?? []).length === 0 ? (
            <div className="p-6">
              <EmptyState
                title="Sin eventos"
                description="Aquí aparecerán los cambios de etapa y notas del embarque."
              />
            </div>
          ) : (
            <ul className="divide-y divide-[var(--color-border)]">
              {(events ?? []).map((ev) => (
                <li key={ev.id} className="p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">
                          {eventKindLabel[ev.kind] ?? ev.kind}
                        </span>
                        {ev.kind === "stage_changed" && ev.to_stage && (
                          <span className="flex items-center gap-1.5">
                            {ev.from_stage && (
                              <>
                                <Badge
                                  color={(STAGE_BADGE_COLORS[ev.from_stage] ?? "default") as BadgeColor}
                                >
                                  {STAGE_LABELS[ev.from_stage] ?? ev.from_stage}
                                </Badge>
                                <span className="text-[var(--color-text-muted)]">→</span>
                              </>
                            )}
                            <Badge
                              color={(STAGE_BADGE_COLORS[ev.to_stage] ?? "default") as BadgeColor}
                            >
                              {STAGE_LABELS[ev.to_stage] ?? ev.to_stage}
                            </Badge>
                          </span>
                        )}
                      </div>
                      {ev.message && (
                        <p className="mt-1 text-sm text-[var(--color-text)]">{ev.message}</p>
                      )}
                    </div>
                    <time className="shrink-0 text-xs text-[var(--color-text-muted)]">
                      {new Date(ev.created_at).toLocaleString("es-DO", {
                        dateStyle: "short",
                        timeStyle: "short",
                      })}
                    </time>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}

      {/* ── Tab: Tracking ── */}
      {activeTab === "tracking" && (
        <div className="space-y-4">
          {ship.master_id && master ? (
            <>
              {/* Master vinculado */}
              <Card>
                <h2 className="mb-3 font-semibold text-[var(--color-text)]">Master vinculado</h2>
                <p className="text-sm text-[var(--color-text)]">
                  Este embarque forma parte del master{" "}
                  <Link
                    href={`${base}/masters/${master.id}`}
                    className="font-semibold text-[var(--color-primary)] hover:underline"
                  >
                    {master.number}
                  </Link>
                  {" "}({master.master_number}).
                </p>
              </Card>

              {/* Timeline de tracking del master */}
              {(masterTrackingEvents ?? []).length === 0 ? (
                <Card>
                  <EmptyState
                    title="Sin eventos de tracking"
                    description="Aún no hay eventos del proveedor de tracking para este master."
                  />
                </Card>
              ) : (
                <Card className="p-0">
                  <div className="p-4 border-b border-[var(--color-border)]">
                    <h2 className="font-semibold text-[var(--color-text)]">
                      Eventos del master ({(masterTrackingEvents ?? []).length})
                    </h2>
                  </div>
                  <ul className="divide-y divide-[var(--color-border)]">
                    {(masterTrackingEvents ?? []).map((ev) => (
                      <li key={ev.id} className="p-4">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-medium text-[var(--color-text)]">
                              {eventCodeLabel[ev.event_code] ?? ev.event_label}
                            </p>
                            {ev.location && (
                              <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">{ev.location}</p>
                            )}
                          </div>
                          <time className="shrink-0 text-xs text-[var(--color-text-muted)]">
                            {new Date(ev.occurred_at).toLocaleString("es-DO", {
                              dateStyle: "short",
                              timeStyle: "short",
                            })}
                          </time>
                        </div>
                      </li>
                    ))}
                  </ul>
                </Card>
              )}
            </>
          ) : (
            /* Sin master — mostrar opción de asignar */
            <Card>
              <EmptyState
                title="Sin master asignado"
                description="Asigna este embarque a un master BL para ver el tracking automático."
              />
              {!isTerminal && (availableMasters ?? []).length > 0 && (
                <form action={assignMasterToShipment} className="mt-4 flex flex-wrap gap-3">
                  <input type="hidden" name="shipment_id" value={id} />
                  <select
                    name="master_id"
                    required
                    className="flex-1 min-w-48 rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2.5 text-sm text-[var(--color-text)] outline-none focus:border-[var(--color-border-focus)]"
                  >
                    <option value="">— Selecciona un master —</option>
                    {(availableMasters ?? []).map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.number} — {m.master_number}
                      </option>
                    ))}
                  </select>
                  <Button type="submit">Asignar master</Button>
                </form>
              )}
              {!isTerminal && (availableMasters ?? []).length === 0 && (
                <div className="mt-4">
                  <Link href={`${base}/masters/nuevo`}>
                    <Button variant="secondary" type="button">Crear master</Button>
                  </Link>
                </div>
              )}
            </Card>
          )}
        </div>
      )}

      {/* ── Tab: Cargos ── */}
      {activeTab === "cargos" && (
        <div className="space-y-4">
          {/* Acciones rápidas */}
          <div className="flex flex-wrap gap-2">
            {ship.quote_id && !isTerminal && (
              <form action={importFromQuote}>
                <input type="hidden" name="shipment_id" value={id} />
                <Button variant="secondary" type="submit">Cargar desde cotización</Button>
              </form>
            )}
            {(charges ?? []).filter((c) => !c.pre_invoice_id).length > 0 && (
              <form action={createPreInvoice}>
                <input
                  type="hidden"
                  name="charge_ids"
                  value={JSON.stringify(
                    (charges ?? []).filter((c) => !c.pre_invoice_id).map((c) => c.id)
                  )}
                />
                <Button variant="primary" type="submit">Crear prefactura</Button>
              </form>
            )}
          </div>

          {/* Avisos de desbalance */}
          {canSeeCosts && (charges ?? []).some((c) => !costOf(c.id)) && (
            <Notice
              error="Hay cargos sin costo asignado. Asigna el costo para ver el margen correcto."
            />
          )}

          {/* Tabla de cargos */}
          {(charges ?? []).length === 0 ? (
            <Card>
              <EmptyState
                title="Sin cargos"
                description="Registra los cargos de venta de este embarque para generar la prefactura."
              />
            </Card>
          ) : (
            <Card className="p-0">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-[var(--color-border)]">
                    <tr>
                      <th className="p-3 font-semibold">Concepto</th>
                      <th className="p-3 font-semibold text-right">Cant.</th>
                      <th className="p-3 font-semibold">Unidad</th>
                      <th className="p-3 font-semibold text-right">Precio</th>
                      <th className="p-3 font-semibold">Mon.</th>
                      <th className="p-3 font-semibold text-right">Total venta</th>
                      {canSeeCosts && <th className="p-3 font-semibold text-right">Costo</th>}
                      <th className="p-3 font-semibold">Estado</th>
                      {!isTerminal && <th className="p-3 font-semibold">Acción</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {(charges ?? []).map((c) => {
                      const subtotal = Math.round(c.quantity * c.unit_price * 100) / 100;
                      const tax      = Math.round(subtotal * c.tax_rate * 100) / 100;
                      const total    = Math.round((subtotal + tax) * 100) / 100;
                      const cost     = costOf(c.id);
                      return (
                        <tr key={c.id} className="border-b border-[var(--color-border)] last:border-0">
                          <td className="p-3 text-[var(--color-text)]">
                            <div className="font-medium">{c.description}</div>
                            <div className="text-xs text-[var(--color-text-muted)]">{ctName(c.charge_type_id)}</div>
                          </td>
                          <td className="p-3 text-right text-[var(--color-text)]">{c.quantity}</td>
                          <td className="p-3 text-[var(--color-text-muted)] text-xs">{unitLabel[c.unit] ?? c.unit}</td>
                          <td className="p-3 text-right text-[var(--color-text)]">{fmtMoney(c.unit_price, c.currency)}</td>
                          <td className="p-3 text-[var(--color-text-muted)] text-xs">{c.currency}</td>
                          <td className="p-3 text-right font-semibold text-[var(--color-text)]">
                            {fmtMoney(total, c.currency)}
                            {c.tax_rate > 0 && (
                              <div className="text-xs font-normal text-[var(--color-text-muted)]">
                                +{fmtMoney(tax, c.currency)} imp.
                              </div>
                            )}
                          </td>
                          {canSeeCosts && (
                            <td className="p-3 text-right text-[var(--color-text)]">
                              {cost
                                ? fmtMoney(Number(cost.unit_cost) * c.quantity, cost.currency)
                                : <span className="text-[var(--color-text-muted)]">—</span>
                              }
                            </td>
                          )}
                          <td className="p-3">
                            {c.pre_invoice_id ? (
                              <span className="text-xs text-[var(--color-text-muted)]">Prefacturado</span>
                            ) : (
                              <span className="text-xs text-[var(--color-primary)]">Pendiente</span>
                            )}
                          </td>
                          {!isTerminal && (
                            <td className="p-3">
                              {!c.pre_invoice_id && (
                                <form action={deleteCharge}>
                                  <input type="hidden" name="id" value={c.id} />
                                  <input type="hidden" name="shipment_id" value={id} />
                                  <button
                                    type="submit"
                                    className="text-xs text-[var(--color-text-muted)] hover:text-red-600 transition-colors"
                                  >
                                    Eliminar
                                  </button>
                                </form>
                              )}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Totales por moneda */}
              {canSeeCosts && (marginRows ?? []).map((m) => (
                <div
                  key={m.currency}
                  className="border-t border-[var(--color-border)] p-4 flex flex-wrap gap-6 text-sm"
                >
                  <div>
                    <span className="text-[var(--color-text-muted)]">Venta</span>{" "}
                    <span className="font-semibold">{fmtMoney(Number(m.venta), m.currency)}</span>
                  </div>
                  <div>
                    <span className="text-[var(--color-text-muted)]">Costo</span>{" "}
                    <span className="font-semibold">{fmtMoney(Number(m.costo), m.currency)}</span>
                  </div>
                  <div>
                    <span className="text-[var(--color-text-muted)]">Margen</span>{" "}
                    <span className={`font-semibold ${Number(m.margen) < 0 ? "text-red-600" : "text-green-700"}`}>
                      {fmtMoney(Number(m.margen), m.currency)} ({Number(m.margen_pct).toFixed(1)}%)
                    </span>
                  </div>
                </div>
              ))}
            </Card>
          )}

          {/* Formulario para agregar cargo */}
          {!isTerminal && (
            <Card>
              <h2 className="mb-4 font-semibold text-[var(--color-text)]">Agregar cargo</h2>
              <CargoForm
                shipmentId={id}
                accountId={ship.account_id}
                chargeTypes={(chargeTypes ?? []).map((ct) => ({
                  code:         ct.code,
                  name:         ct.name,
                  default_unit: ct.default_unit,
                  itbis_aplica: ct.itbis_aplica ?? false,
                }))}
                accounts={(allAccounts ?? []).map((a) => ({ id: a.id, name: a.name }))}
                action={createCharge}
              />
            </Card>
          )}
        </div>
      )}

      {/* ── Tab: Almacenaje ── */}
      {activeTab === "almacenaje" && (() => {
        const fmtDate = (d: string) =>
          new Date(d + "T00:00:00").toLocaleDateString("es-DO", { day: "2-digit", month: "short", year: "numeric" });
        const canManage = can(membership?.role as Parameters<typeof can>[0], "storage", "create");
        const canDelete = can(membership?.role as Parameters<typeof can>[0], "storage", "delete");

        // Calcular totales del resumen
        const openStays  = (storageStays ?? []).filter((s) => s.status === "stored");
        const totalSell  = (storageStays ?? []).reduce((acc, s) => {
          const c = calcStay(new Date(s.in_date + "T00:00:00"), s.out_date ? new Date(s.out_date + "T00:00:00") : null, s.free_days, s.sell_rate_per_day);
          return acc + c.sellTotal;
        }, 0);

        return (
          <div className="space-y-4">
            {/* Formulario registrar entrada */}
            {canManage && !isTerminal && (
              <Card>
                <h2 className="mb-3 font-semibold text-[var(--color-text)]">Registrar entrada</h2>
                <form action={createStorageStay} className="space-y-3">
                  <input type="hidden" name="shipment_id" value={id} />
                  <div className="flex flex-wrap gap-3">
                    <label className="min-w-36 flex-1 block">
                      <span className="mb-1 block text-sm font-medium text-[var(--color-text)]">Fecha de entrada</span>
                      <input
                        type="date" name="in_date" required
                        defaultValue={new Date().toISOString().slice(0, 10)}
                        className="w-full rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2.5 text-base text-[var(--color-text)] outline-none focus:border-[var(--color-border-focus)] focus:ring-2 focus:ring-[var(--color-border-focus)]/20"
                      />
                    </label>
                    <label className="min-w-48 flex-1 block">
                      <span className="mb-1 block text-sm font-medium text-[var(--color-text)]">Proveedor / Bodega</span>
                      <select
                        name="provider_account_id"
                        className="w-full rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2.5 text-base text-[var(--color-text)] outline-none focus:border-[var(--color-border-focus)] focus:ring-2 focus:ring-[var(--color-border-focus)]/20"
                      >
                        <option value="">— Sin proveedor —</option>
                        {(allAccounts ?? []).map((a) => (
                          <option key={a.id} value={a.id}>{a.name}</option>
                        ))}
                      </select>
                    </label>
                    <label className="min-w-48 flex-1 block">
                      <span className="mb-1 block text-sm font-medium text-[var(--color-text)]">Ubicación / nota</span>
                      <input
                        type="text" name="location_note" maxLength={300}
                        placeholder="Ej. Bodega 3, zona norte"
                        className="w-full rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2.5 text-base text-[var(--color-text)] outline-none focus:border-[var(--color-border-focus)] focus:ring-2 focus:ring-[var(--color-border-focus)]/20"
                      />
                    </label>
                  </div>
                  <div className="flex flex-wrap gap-3">
                    <label className="min-w-28 flex-1 block">
                      <span className="mb-1 block text-sm font-medium text-[var(--color-text)]">Días libres</span>
                      <input
                        type="number" name="free_days" min="0" defaultValue="0"
                        className="w-full rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2.5 text-base text-[var(--color-text)] outline-none focus:border-[var(--color-border-focus)] focus:ring-2 focus:ring-[var(--color-border-focus)]/20"
                      />
                    </label>
                    <label className="min-w-36 flex-1 block">
                      <span className="mb-1 block text-sm font-medium text-[var(--color-text)]">Tarifa de venta / día</span>
                      <input
                        type="number" name="sell_rate_per_day" min="0" step="0.01" defaultValue="0"
                        className="w-full rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2.5 text-base text-[var(--color-text)] outline-none focus:border-[var(--color-border-focus)] focus:ring-2 focus:ring-[var(--color-border-focus)]/20"
                      />
                    </label>
                    <label className="min-w-24 flex-[0_0_auto] block">
                      <span className="mb-1 block text-sm font-medium text-[var(--color-text)]">Moneda</span>
                      <select
                        name="currency" defaultValue="USD"
                        className="w-full rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2.5 text-base text-[var(--color-text)] outline-none focus:border-[var(--color-border-focus)] focus:ring-2 focus:ring-[var(--color-border-focus)]/20"
                      >
                        <option value="USD">USD</option>
                        <option value="DOP">DOP</option>
                        <option value="EUR">EUR</option>
                      </select>
                    </label>
                    {canSeeCosts && (
                      <label className="min-w-36 flex-1 block">
                        <span className="mb-1 block text-sm font-medium text-[var(--color-text)]">Tarifa de costo / día</span>
                        <input
                          type="number" name="cost_rate_per_day" min="0" step="0.01" defaultValue="0"
                          className="w-full rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2.5 text-base text-[var(--color-text)] outline-none focus:border-[var(--color-border-focus)] focus:ring-2 focus:ring-[var(--color-border-focus)]/20"
                        />
                      </label>
                    )}
                  </div>
                  <Button type="submit">Registrar entrada</Button>
                </form>
              </Card>
            )}

            {/* Tabla de estadías */}
            {(storageStays ?? []).length === 0 ? (
              <Card>
                <EmptyState
                  title="Sin estadías de almacenaje"
                  description="Registra la entrada cuando el embarque ingrese a una bodega de terceros."
                />
              </Card>
            ) : (
              <Card className="p-0">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-[var(--color-border)]">
                      <tr>
                        <th className="p-3 font-semibold">Proveedor / Bodega</th>
                        <th className="p-3 font-semibold">Entrada</th>
                        <th className="p-3 font-semibold">Salida</th>
                        <th className="p-3 font-semibold text-right">Días libres</th>
                        <th className="p-3 font-semibold text-right">Almacenados</th>
                        <th className="p-3 font-semibold text-right">Cobrables</th>
                        <th className="p-3 font-semibold text-right">Cargo venta</th>
                        {canSeeCosts && <th className="p-3 font-semibold text-right">Costo</th>}
                        <th className="p-3 font-semibold">Estado</th>
                        <th className="p-3 font-semibold">Acciones</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(storageStays ?? []).map((s) => {
                        const provider = (s.provider as unknown) as { id: string; name: string } | null;
                        const cost     = (Array.isArray(s.cost) ? s.cost[0] : s.cost) as { cost_rate_per_day: number } | null | undefined;
                        const calc     = calcStay(
                          new Date(s.in_date + "T00:00:00"),
                          s.out_date ? new Date(s.out_date + "T00:00:00") : null,
                          s.free_days,
                          s.sell_rate_per_day,
                        );
                        const costTotal = canSeeCosts && cost
                          ? calc.billableDays * cost.cost_rate_per_day
                          : null;
                        return (
                          <tr key={s.id} className="border-b border-[var(--color-border)] last:border-0">
                            <td className="p-3">
                              {provider?.name ?? "—"}
                              {s.location_note && (
                                <span className="block text-xs text-[var(--color-text-muted)]">{s.location_note}</span>
                              )}
                            </td>
                            <td className="p-3 tabular-nums">{fmtDate(s.in_date)}</td>
                            <td className="p-3 tabular-nums">
                              {s.out_date ? fmtDate(s.out_date) : <span className="text-[var(--color-text-muted)]">En bodega</span>}
                            </td>
                            <td className="p-3 text-right tabular-nums">{s.free_days}</td>
                            <td className="p-3 text-right tabular-nums">{calc.storedDays}</td>
                            <td className="p-3 text-right tabular-nums font-medium">{calc.billableDays}</td>
                            <td className="p-3 text-right tabular-nums">
                              {fmtMoney(calc.sellTotal, s.currency)}
                              {s.status === "stored" && <span className="text-xs text-[var(--color-text-muted)]">+</span>}
                            </td>
                            {canSeeCosts && (
                              <td className="p-3 text-right tabular-nums">
                                {costTotal != null ? fmtMoney(Math.round(costTotal * 100) / 100, s.currency) : "—"}
                              </td>
                            )}
                            <td className="p-3">
                              <Badge color={s.status === "stored" ? "success" : "default"}>
                                {s.status === "stored" ? "Almacenado" : "Liberado"}
                              </Badge>
                            </td>
                            <td className="p-3">
                              <div className="flex flex-wrap gap-2">
                                {/* Registrar salida */}
                                {s.status === "stored" && canManage && !isTerminal && (
                                  <form action={releaseStorageStay} className="flex items-end gap-2">
                                    <input type="hidden" name="id"          value={s.id} />
                                    <input type="hidden" name="shipment_id" value={id} />
                                    <input
                                      type="date" name="out_date" required
                                      defaultValue={new Date().toISOString().slice(0, 10)}
                                      className="rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-2 py-1.5 text-sm text-[var(--color-text)] outline-none focus:border-[var(--color-border-focus)]"
                                    />
                                    <button type="submit" className="text-sm font-medium text-[var(--color-primary)] hover:underline whitespace-nowrap">
                                      Registrar salida
                                    </button>
                                  </form>
                                )}
                                {/* Crear cargo */}
                                {s.status === "released" && !s.charge_id && (
                                  <form action={createChargeFromStay}>
                                    <input type="hidden" name="stay_id"     value={s.id} />
                                    <input type="hidden" name="shipment_id" value={id} />
                                    <button type="submit" className="text-sm font-medium text-[var(--color-primary)] hover:underline whitespace-nowrap">
                                      Crear cargo
                                    </button>
                                  </form>
                                )}
                                {s.status === "released" && s.charge_id && (
                                  <span className="text-sm text-[var(--color-success-text)]">Cargo creado ✓</span>
                                )}
                                {/* Eliminar */}
                                {canDelete && !s.charge_id && (
                                  <form action={deleteStorageStay}>
                                    <input type="hidden" name="id"          value={s.id} />
                                    <input type="hidden" name="shipment_id" value={id} />
                                    <button type="submit" className="text-sm text-[var(--color-danger)] hover:underline">
                                      Eliminar
                                    </button>
                                  </form>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {/* Resumen */}
                <div className="flex flex-wrap gap-6 border-t border-[var(--color-border)] px-4 py-3 text-sm text-[var(--color-text-muted)]">
                  <span>
                    <strong className="text-[var(--color-text)]">{openStays.length}</strong> estadía{openStays.length !== 1 ? "s" : ""} activa{openStays.length !== 1 ? "s" : ""}
                  </span>
                  <span>
                    Cargo acumulado:{" "}
                    <strong className="text-[var(--color-text)]">{fmtMoney(totalSell)}</strong>
                  </span>
                </div>
              </Card>
            )}
          </div>
        );
      })()}

      {/* ── Tab: Documentos ── */}
      {activeTab === "documentos" && (
        <div className="space-y-4">
          {can(membership?.role as Parameters<typeof can>[0], "shipments", "edit") && (
            <Card>
              <h2 className="mb-3 font-semibold text-[var(--color-text)]">Documentos del sistema</h2>
              <p className="mb-4 text-sm text-[var(--color-text-muted)]">
                Genera y archiva los documentos del embarque en formato PDF.
              </p>
              <div className="flex flex-wrap gap-2">
                {ship.mode === "ocean" && (
                  <>
                    <form action={generateBlPdf}>
                      <input type="hidden" name="shipment_id" value={id} />
                      <Button variant="secondary" type="submit">Generar BL</Button>
                    </form>
                    {ship.hbl_issued_by === "us" && (
                      <form action={generateHblPdf}>
                        <input type="hidden" name="shipment_id" value={id} />
                        <Button variant="secondary" type="submit">Generar HBL</Button>
                      </form>
                    )}
                  </>
                )}
                {ship.mode === "air" && (
                  <>
                    <form action={generateAwbPdf}>
                      <input type="hidden" name="shipment_id" value={id} />
                      <Button variant="secondary" type="submit">Generar AWB</Button>
                    </form>
                    <form action={generateHawbPdf}>
                      <input type="hidden" name="shipment_id" value={id} />
                      <Button variant="secondary" type="submit">Generar HAWB</Button>
                    </form>
                  </>
                )}
                <form action={generateBookingRequestPdf}>
                  <input type="hidden" name="shipment_id" value={id} />
                  <Button variant="secondary" type="submit">Solicitud de Booking</Button>
                </form>
                <form action={generateBookingConfirmationPdf}>
                  <input type="hidden" name="shipment_id" value={id} />
                  <Button variant="secondary" type="submit">Confirmación de Booking</Button>
                </form>
                <form action={generateSalesSheetPdf}>
                  <input type="hidden" name="shipment_id" value={id} />
                  <Button variant="secondary" type="submit">Sales Sheet</Button>
                </form>
                <form action={generateShippingInstructionsPdf}>
                  <input type="hidden" name="shipment_id" value={id} />
                  <Button variant="secondary" type="submit">Instrucciones de Embarque</Button>
                </form>
              </div>
            </Card>
          )}

          <Card>
            <h2 className="mb-3 font-semibold text-[var(--color-text)]">Subir documento</h2>
            <FileDropZone
              action={uploadShipmentDocument}
              shipmentId={id}
              kindOptions={DOCUMENT_KIND_OPTIONS}
              defaultKind="other"
            />
          </Card>

          {(shipmentDocs ?? []).length === 0 ? (
            <Card>
              <EmptyState
                title="Sin documentos"
                description="Sube BL, facturas comerciales, pólizas de seguro y más."
              />
            </Card>
          ) : (
            <Card className="p-0">
              <Table cols={["Nombre", "Tipo", "Tamaño", "Fecha", "Portal", ""]}>
                {(shipmentDocs ?? []).map((doc) => {
                  const kindLabel = DOCUMENT_KIND_OPTIONS.find((k) => k.value === doc.kind)?.label ?? doc.kind;
                  const canEdit   = can(membership?.role as Parameters<typeof can>[0], "documents", "edit");
                  return (
                    <Tr key={doc.id}>
                      <Td>
                        <a
                          href={`/api/documentos/archivos/${doc.id}`}
                          className="text-[var(--color-primary)] hover:underline"
                          download
                        >
                          {doc.title}
                        </a>
                      </Td>
                      <Td>{kindLabel}</Td>
                      <Td className="tabular-nums">
                        {doc.size_bytes < 1024 * 1024
                          ? `${(doc.size_bytes / 1024).toFixed(0)} KB`
                          : `${(doc.size_bytes / (1024 * 1024)).toFixed(1)} MB`}
                      </Td>
                      <Td>{new Date(doc.created_at).toLocaleDateString("es-DO")}</Td>
                      <Td>
                        {canEdit ? (
                          <form action={toggleDocumentVisibility}>
                            <input type="hidden" name="id"          value={doc.id} />
                            <input type="hidden" name="shipment_id" value={id} />
                            <input type="hidden" name="visible"     value={doc.visible_to_customer ? "false" : "true"} />
                            <button
                              type="submit"
                              className={[
                                "text-sm font-medium transition hover:underline",
                                doc.visible_to_customer
                                  ? "text-[var(--color-success-text)]"
                                  : "text-[var(--color-text-muted)]",
                              ].join(" ")}
                              title={doc.visible_to_customer ? "Visible en portal del cliente. Click para ocultar." : "Oculto en portal. Click para mostrar."}
                            >
                              {doc.visible_to_customer ? "Visible" : "Oculto"}
                            </button>
                          </form>
                        ) : (
                          <span className={doc.visible_to_customer ? "text-sm text-[var(--color-success-text)]" : "text-sm text-[var(--color-text-muted)]"}>
                            {doc.visible_to_customer ? "Visible" : "Oculto"}
                          </span>
                        )}
                      </Td>
                      <Td>
                        <ConfirmAction
                          action={deleteShipmentDocument}
                          hiddenInputs={{ id: doc.id, shipment_id: id }}
                          triggerLabel="Eliminar"
                          title="Eliminar documento"
                          description={`¿Eliminar "${doc.title}"? Esta acción no se puede deshacer.`}
                          confirmLabel="Eliminar"
                        />
                      </Td>
                    </Tr>
                  );
                })}
              </Table>
            </Card>
          )}
        </div>
      )}

      {/* ── Tab: Costos ── */}
      {activeTab === "costos" && canSeeCosts && (
        <div className="space-y-4">
          {/* Sin hoja de costos aún */}
          {!costSheet && (
            <Card>
              <h2 className="mb-3 font-semibold text-[var(--color-text)]">Hoja de costos</h2>
              <p className="mb-4 text-sm text-[var(--color-text-muted)]">
                Aún no hay una hoja de costos para este embarque. Crea una para registrar gastos y calcular la ganancia.
              </p>
              <form action={createOrGetCostSheet}>
                <input type="hidden" name="shipment_id" value={id} />
                <Button type="submit">Crear hoja de costos</Button>
              </form>
            </Card>
          )}

          {costSheet && (() => {
            // ── Calcular profit en tiempo de ejecución ──
            const saleLines    = (charges ?? []).map((c) => ({
              qty:        Number(c.quantity),
              unit_price: Number(c.unit_price),
              currency:   c.currency as "USD" | "DOP",
            }));
            const expenseLines = (costSheetLines ?? [])
              .filter((l) => l.line_type !== "referral" || true)  // incluir todas las líneas en el costo
              .map((l) => ({
                qty:       Number(l.qty),
                unit_cost: Number(l.unit_cost),
                currency:  l.currency as "USD" | "DOP",
              }));
            const exchangeRate = (ship as { exchange_rate?: number }).exchange_rate ?? 1;
            const profit = calcProfit(saleLines, [], expenseLines, exchangeRate);

            const reimLines = (reimbursables ?? []).map((r) => ({
              reimbursable_type: r.reimbursable_type as "deposit_received" | "payment_on_behalf",
              amount:   Number(r.amount),
              currency: r.currency as "USD" | "DOP",
            }));
            const reimBalance = calcReimbursableBalance(reimLines, exchangeRate);

            const sheetDraft = costSheet.status === "draft";
            const canManageCosts = membership?.can_see_costs && ["owner","admin","manager","finance"].includes(membership?.role ?? "");
            const canCloseCosts  = membership?.can_see_costs && ["owner","admin"].includes(membership?.role ?? "");

            return (
              <>
                {/* Resumen de ganancia */}
                <Card>
                  <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                    <h2 className="font-semibold text-[var(--color-text)]">Hoja de costos</h2>
                    <Badge color={sheetDraft ? "default" : "success"}>
                      {sheetDraft ? "Borrador" : "Cerrada"}
                    </Badge>
                  </div>
                  <dl className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
                    <div>
                      <dt className="font-medium text-[var(--color-text-muted)]">Venta</dt>
                      <dd className="text-[var(--color-text)] tabular-nums">{fmtMoney(profit.sale_usd)}</dd>
                    </div>
                    <div>
                      <dt className="font-medium text-[var(--color-text-muted)]">Costo total</dt>
                      <dd className="text-[var(--color-text)] tabular-nums">{fmtMoney(profit.cost_usd)}</dd>
                    </div>
                    <div>
                      <dt className="font-medium text-[var(--color-text-muted)]">Ganancia</dt>
                      <dd className={`tabular-nums font-semibold ${profit.profit_usd >= 0 ? "text-[var(--color-success-text)]" : "text-[var(--color-danger)]"}`}>
                        {fmtMoney(profit.profit_usd)}
                      </dd>
                    </div>
                    <div>
                      <dt className="font-medium text-[var(--color-text-muted)]">Margen</dt>
                      <dd className="text-[var(--color-text)] tabular-nums">
                        {profit.margin_pct != null ? `${profit.margin_pct}%` : "—"}
                      </dd>
                    </div>
                  </dl>

                  {/* N1 — Breakdown de ganancias */}
                  <div className="mt-4 p-4 space-y-1 text-sm rounded-[var(--radius)] border border-[var(--color-border)]">
                    <div className="flex justify-between">
                      <span className="text-[var(--color-text-muted)]">Venta total</span>
                      <span>${profit.sale_usd.toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[var(--color-text-muted)]">Costos directos</span>
                      <span>-${(profit.cost_usd - profit.admin_charge_usd).toFixed(2)}</span>
                    </div>
                    {profit.admin_charge_usd > 0 && (
                      <div className="flex justify-between">
                        <span className="text-[var(--color-text-muted)]">Cargo administrativo</span>
                        <span>-${profit.admin_charge_usd.toFixed(2)}</span>
                      </div>
                    )}
                    <div className="border-t border-[var(--color-border)] pt-1 mt-1 space-y-1">
                      <div className="flex justify-between font-medium">
                        <span>Ganancia empresa</span>
                        <span className={profit.profit_company_usd >= 0 ? "text-[var(--color-success-text)]" : "text-[var(--color-danger)]"}>
                          ${profit.profit_company_usd.toFixed(2)}
                        </span>
                      </div>
                      {profit.admin_charge_usd > 0 && (
                        <div className="flex justify-between text-[var(--color-text-muted)]">
                          <span>Ganancia p/ comisión</span>
                          <span>${profit.profit_for_commission_usd.toFixed(2)}</span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Alerta saldo reembolsable negativo */}
                  {reimBalance.is_negative && (
                    <div className="mt-4 rounded-[var(--radius)] border border-[var(--color-danger)]/30 bg-[var(--color-danger)]/5 p-3 text-sm text-[var(--color-danger)]">
                      El cliente tiene un saldo reembolsable negativo: {fmtMoney(reimBalance.balance_usd)} USD.
                      El cliente le debe a la empresa ese monto.
                    </div>
                  )}

                  {/* N1 — Estado de aprobación y botones de flujo */}
                  <div className="mt-4 border-t border-[var(--color-border)] pt-4">
                    <div className="flex flex-wrap items-center gap-2">
                      {costSheet.status === "draft" && (
                        <Badge color="default">Borrador</Badge>
                      )}
                      {costSheet.status === "pending_approval" && (
                        <Badge color="warning">Pendiente de aprobación</Badge>
                      )}
                      {costSheet.status === "closed" && (
                        <Badge color="success">Cerrada</Badge>
                      )}
                      {costSheet.status === "returned" && (
                        <Badge color="danger">Devuelta</Badge>
                      )}

                      {/* Enviar a aprobación: draft + can_see_costs */}
                      {costSheet.status === "draft" && canSeeCosts && (
                        <form action={submitForApproval}>
                          <input type="hidden" name="id" value={costSheet.id} />
                          <input type="hidden" name="shipment_id" value={id} />
                          <Button variant="secondary" type="submit">Enviar a aprobación</Button>
                        </form>
                      )}

                      {/* Aprobar / Devolver: pending_approval + can_approve_cost_sheets */}
                      {costSheet.status === "pending_approval" && membership?.can_approve_cost_sheets && (
                        <>
                          {(commercialConfig?.allow_self_approval || !submittedByCurrentUser) && (
                            <form action={approveCostSheet}>
                              <input type="hidden" name="id" value={costSheet.id} />
                              <input type="hidden" name="shipment_id" value={id} />
                              <Button type="submit">Aprobar</Button>
                            </form>
                          )}
                          <form action={returnCostSheet} className="flex gap-2 items-end">
                            <input type="hidden" name="id" value={costSheet.id} />
                            <input type="hidden" name="shipment_id" value={id} />
                            <Field label="" name="comment" placeholder="Motivo de devolución..." required={false} />
                            <Button variant="secondary" type="submit">Devolver</Button>
                          </form>
                        </>
                      )}

                      {/* Reenviar: returned + fue el que envió */}
                      {costSheet.status === "returned" && submittedByCurrentUser && (
                        <form action={submitForApproval}>
                          <input type="hidden" name="id" value={costSheet.id} />
                          <input type="hidden" name="shipment_id" value={id} />
                          <Button variant="secondary" type="submit">Reenviar a aprobación</Button>
                        </form>
                      )}
                    </div>

                    {/* Comentario de devolución */}
                    {costSheet.status === "returned" && costSheet.returned_comment && (
                      <div className="mt-2">
                        <Notice error={`Motivo de devolución: ${costSheet.returned_comment}`} />
                      </div>
                    )}
                  </div>

                  {/* Acciones: cerrar / reabrir */}
                  {canCloseCosts && (
                    <div className="mt-4 border-t border-[var(--color-border)] pt-4 flex flex-wrap gap-2 items-end">
                      {sheetDraft ? (
                        <form action={closeCostSheet} className="flex gap-2 items-end">
                          <input type="hidden" name="id"          value={costSheet.id} />
                          <input type="hidden" name="shipment_id" value={id} />
                          <div className="w-64">
                            <Field name="close_notes" label="Notas de cierre (opcional)" placeholder="Observaciones..." />
                          </div>
                          <Button type="submit" variant="secondary">Cerrar hoja</Button>
                        </form>
                      ) : (
                        <form action={reopenCostSheet} className="flex gap-2 items-end">
                          <input type="hidden" name="id"          value={costSheet.id} />
                          <input type="hidden" name="shipment_id" value={id} />
                          <div className="w-64">
                            <Field name="reason" label="Motivo de reapertura" required placeholder="Ej: Error en datos..." />
                          </div>
                          <Button type="submit" variant="ghost">Reabrir hoja</Button>
                        </form>
                      )}
                      <a href={`/api/documentos/hoja-costos/${id}`} download>
                        <Button variant="ghost" type="button">Exportar PDF</Button>
                      </a>
                      <a href={`/api/reportes/hoja-costos?shipment_id=${id}`} download>
                        <Button variant="ghost" type="button">Exportar XLSX</Button>
                      </a>
                    </div>
                  )}
                </Card>

                {/* N1 — Sugerencia de gestión comercial para referidos activos del cliente */}
                {canSeeReferrals && (costSheet.status === "draft" || costSheet.status === "returned") && (() => {
                  const addedRuleRefs = new Set((costSheetLines ?? []).map((l) => l.rule_ref).filter(Boolean));
                  const pendingRefs   = activeReferrals.filter((r) => !addedRuleRefs.has(`referral:${r.id}`));
                  if (pendingRefs.length === 0) return null;

                  return (
                    <div className="rounded-[var(--radius)] border border-[var(--color-primary)]/30 bg-[var(--color-primary)]/5 p-4 text-sm">
                      <p className="font-medium text-[var(--color-text)] mb-3">
                        Este cliente tiene {pendingRefs.length === 1 ? "un referido" : `${pendingRefs.length} referidos`} activo{pendingRefs.length !== 1 ? "s" : ""}.
                        {" "}¿Deseas agregar la gestión comercial a la hoja de costos?
                      </p>
                      <div className="space-y-2">
                        {pendingRefs.map((ref) => {
                          const ruleRef     = `referral:${ref.id}`;
                          const isNeg       = ref.payment_type === "negotiated";
                          const refCurrency = (ref.currency ?? "USD") as "USD" | "DOP";
                          const preAmount   = ref.payment_type === "pct_venta"
                            ? Math.round(profit.sale_usd * (ref.rate ?? 0) / 100 * 100) / 100
                            : ref.payment_type === "fixed_container"
                            ? (ref.fixed_amount ?? 0) * (containers?.length ?? 1)
                            : ref.fixed_amount ?? 0;
                          const useCurrency = ref.payment_type === "pct_venta" ? "USD" : refCurrency;
                          const label = ref.payment_type === "pct_venta"
                            ? `${ref.rate}% s/ venta → ${fmtMoney(preAmount)}`
                            : ref.payment_type === "negotiated"
                            ? "Monto pactado"
                            : ref.payment_type === "fixed_container"
                            ? `${fmtMoney(ref.fixed_amount!, refCurrency)} × ${containers?.length ?? 1} cont. → ${fmtMoney(preAmount, refCurrency)}`
                            : fmtMoney(ref.fixed_amount!, refCurrency);

                          return (
                            <form key={ref.id} action={upsertCostSheetLine} className="flex flex-wrap items-end gap-3">
                              <input type="hidden" name="cost_sheet_id" value={costSheet.id} />
                              <input type="hidden" name="shipment_id"   value={id} />
                              <input type="hidden" name="line_type"     value="expense" />
                              <input type="hidden" name="description"   value="Gestión comercial" />
                              <input type="hidden" name="qty"           value="1" />
                              <input type="hidden" name="currency"      value={useCurrency} />
                              <input type="hidden" name="rule_ref"      value={ruleRef} />
                              {!isNeg && <input type="hidden" name="unit_cost" value={preAmount.toString()} />}
                              <span className="flex-1 text-[var(--color-text-muted)]">
                                <span className="font-medium text-[var(--color-text)]">{ref.name}</span>
                                {" — "}{label}
                              </span>
                              {isNeg && (
                                <input
                                  name="unit_cost"
                                  type="number"
                                  min="0"
                                  step="0.01"
                                  required
                                  placeholder="Monto"
                                  className="w-28 rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-1.5 text-sm text-[var(--color-text)]"
                                />
                              )}
                              <Button variant="secondary" type="submit">Agregar</Button>
                            </form>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()}

                {/* Líneas de gasto */}
                <Card>
                  <h3 className="mb-3 font-semibold text-[var(--color-text)]">Gastos operativos</h3>
                  {(!costSheetLines || costSheetLines.length === 0) ? (
                    <p className="text-sm text-[var(--color-text-muted)]">Sin líneas de gasto. Agrega la primera a continuación.</p>
                  ) : (
                    <div className="overflow-x-auto mb-4">
                      <table className="w-full text-sm border-collapse">
                        <thead>
                          <tr className="border-b border-[var(--color-border)]">
                            <th className="p-2 text-left font-medium text-[var(--color-text-muted)]">Descripción</th>
                            <th className="p-2 text-left font-medium text-[var(--color-text-muted)]">Tipo</th>
                            <th className="p-2 text-right font-medium text-[var(--color-text-muted)]">Monto</th>
                            <th className="p-2 text-left font-medium text-[var(--color-text-muted)]">Pago</th>
                            {sheetDraft && canManageCosts && <th className="p-2" />}
                          </tr>
                        </thead>
                        <tbody>
                          {costSheetLines.map((line) => (
                            <tr key={line.id} className="border-b border-[var(--color-border)] last:border-0">
                              <td className="p-2">
                                {line.description}
                                {line.vendor_invoice_ref && (
                                  <span className="block text-xs text-[var(--color-text-muted)]">Ref: {line.vendor_invoice_ref}</span>
                                )}
                              </td>
                              <td className="p-2">
                                <Badge color={line.line_type === "financial_cost" ? "default" : line.line_type === "referral" ? "warning" : "default"}>
                                  {line.line_type === "expense" ? "Gasto" : line.line_type === "financial_cost" ? "Financiero" : "Referido"}
                                </Badge>
                              </td>
                              <td className="p-2 text-right tabular-nums">
                                {fmtMoney(Number(line.qty) * Number(line.unit_cost), line.currency)}
                              </td>
                              <td className="p-2">
                                <Badge color={line.payment_status === "paid" ? "success" : "default"}>
                                  {line.payment_status === "paid" ? "Pagado" : "Pendiente"}
                                </Badge>
                                {line.paid_at && (
                                  <span className="block text-xs text-[var(--color-text-muted)]">{line.paid_at}</span>
                                )}
                              </td>
                              {sheetDraft && canManageCosts && (
                                <td className="p-2 text-right">
                                  <form action={deleteCostSheetLine}>
                                    <input type="hidden" name="id"          value={line.id} />
                                    <input type="hidden" name="shipment_id" value={id} />
                                    <button type="submit" className="text-sm text-[var(--color-danger)] hover:underline">
                                      Eliminar
                                    </button>
                                  </form>
                                </td>
                              )}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {/* Formulario agregar línea */}
                  {sheetDraft && canManageCosts && (
                    <details className="mt-2">
                      <summary className="cursor-pointer text-sm font-medium text-[var(--color-primary)] hover:underline">
                        + Agregar gasto
                      </summary>
                      <form action={upsertCostSheetLine} className="mt-3 grid gap-3 sm:grid-cols-3">
                        <input type="hidden" name="cost_sheet_id" value={costSheet.id} />
                        <input type="hidden" name="shipment_id"   value={id} />
                        <input type="hidden" name="line_type"     value="expense" />
                        <Field name="description" label="Descripción" required placeholder="Ej: Flete marítimo" />
                        <Field name="unit_cost"   label="Monto"       required type="number" min="0" step="0.01" placeholder="0.00" />
                        <select
                          name="currency"
                          defaultValue="USD"
                          className="rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text)] mt-5"
                        >
                          <option value="USD">USD</option>
                          <option value="DOP">DOP</option>
                        </select>
                        <Field name="expense_date"  label="Fecha"        type="date" />
                        <Field name="vendor_invoice_ref" label="Ref. factura proveedor" placeholder="Opcional" />
                        <select
                          name="payment_status"
                          defaultValue="pending"
                          className="rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text)] mt-5"
                        >
                          <option value="pending">Pendiente</option>
                          <option value="paid">Pagado</option>
                        </select>
                        <div className="sm:col-span-3">
                          <Button type="submit">Agregar</Button>
                        </div>
                      </form>
                    </details>
                  )}

                  {/* Aplicar costos financieros */}
                  {sheetDraft && canManageCosts && financialRules && financialRules.length > 0 && (
                    <details className="mt-3">
                      <summary className="cursor-pointer text-sm font-medium text-[var(--color-primary)] hover:underline">
                        Aplicar costos financieros automáticos
                      </summary>
                      <form action={applyFinancialCosts} className="mt-3 grid gap-3 sm:grid-cols-3 items-end">
                        <input type="hidden" name="cost_sheet_id"  value={costSheet.id} />
                        <input type="hidden" name="shipment_id"    value={id} />
                        <input type="hidden" name="sale_total_usd" value={profit.sale_usd} />
                        <Field
                          name="main_vendor_payment_usd"
                          label="Pago al proveedor principal (USD)"
                          type="number"
                          min="0"
                          step="0.01"
                          placeholder="Ej: 5000"
                        />
                        <div className="sm:col-span-2">
                          <Button type="submit" variant="secondary">Aplicar reglas financieras</Button>
                        </div>
                      </form>
                    </details>
                  )}
                </Card>

                {/* Reembolsables */}
                <Card>
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="font-semibold text-[var(--color-text)]">Reembolsables</h3>
                    {!reimBalance.is_negative && reimLines.length > 0 && (
                      <span className="text-sm text-[var(--color-success-text)]">
                        Saldo: {fmtMoney(reimBalance.balance_usd)} USD
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[var(--color-text-muted)] mb-3">
                    Los reembolsables (depósitos y pagos en nombre del cliente) no forman parte de la ganancia.
                  </p>
                  {(!reimbursables || reimbursables.length === 0) ? (
                    <p className="text-sm text-[var(--color-text-muted)]">Sin movimientos reembolsables.</p>
                  ) : (
                    <table className="w-full text-sm border-collapse mb-4">
                      <thead>
                        <tr className="border-b border-[var(--color-border)]">
                          <th className="p-2 text-left font-medium text-[var(--color-text-muted)]">Tipo</th>
                          <th className="p-2 text-left font-medium text-[var(--color-text-muted)]">Descripción</th>
                          <th className="p-2 text-right font-medium text-[var(--color-text-muted)]">Monto</th>
                          {canManageCosts && <th className="p-2" />}
                        </tr>
                      </thead>
                      <tbody>
                        {reimbursables.map((r) => (
                          <tr key={r.id} className="border-b border-[var(--color-border)] last:border-0">
                            <td className="p-2">
                              <Badge color={r.reimbursable_type === "deposit_received" ? "success" : "default"}>
                                {r.reimbursable_type === "deposit_received" ? "Depósito recibido" : "Pago en nombre del cliente"}
                              </Badge>
                            </td>
                            <td className="p-2 text-[var(--color-text)]">{r.description}</td>
                            <td className="p-2 text-right tabular-nums">{fmtMoney(Number(r.amount), r.currency)}</td>
                            {canManageCosts && (
                              <td className="p-2 text-right">
                                <form action={deleteReimbursable}>
                                  <input type="hidden" name="id"          value={r.id} />
                                  <input type="hidden" name="shipment_id" value={id} />
                                  <button type="submit" className="text-sm text-[var(--color-danger)] hover:underline">
                                    Eliminar
                                  </button>
                                </form>
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}

                  {canManageCosts && (
                    <details className="mt-2">
                      <summary className="cursor-pointer text-sm font-medium text-[var(--color-primary)] hover:underline">
                        + Agregar reembolsable
                      </summary>
                      <form action={upsertReimbursable} className="mt-3 grid gap-3 sm:grid-cols-3">
                        <input type="hidden" name="shipment_id" value={id} />
                        <select
                          name="reimbursable_type"
                          className="rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text)] mt-5"
                        >
                          <option value="deposit_received">Depósito recibido del cliente</option>
                          <option value="payment_on_behalf">Pago en nombre del cliente</option>
                        </select>
                        <Field name="description" label="Descripción" required placeholder="Ej: Anticipo para aduana" />
                        <Field name="amount"      label="Monto"       required type="number" min="0" step="0.01" placeholder="0.00" />
                        <select
                          name="currency"
                          defaultValue="USD"
                          className="rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text)] mt-5"
                        >
                          <option value="USD">USD</option>
                          <option value="DOP">DOP</option>
                        </select>
                        <Field name="expense_date" label="Fecha" type="date" />
                        <div className="sm:col-span-3">
                          <Button type="submit">Agregar</Button>
                        </div>
                      </form>
                    </details>
                  )}
                </Card>
              </>
            );
          })()}
        </div>
      )}

      {/* ── Cancelar (solo si no terminal) ── */}
      {!isTerminal && (
        <Card>
          <h2 className="mb-3 font-semibold text-[var(--color-text)]">Cancelar embarque</h2>
          <form action={cancelShipment} className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <input type="hidden" name="id" value={id} />
            <div className="flex-1">
              <Field
                name="reason"
                label="Motivo de cancelación"
                required
                placeholder="Ej. Cliente desistió, error de datos..."
              />
            </div>
            <Button variant="danger" type="submit">Cancelar embarque</Button>
          </form>
        </Card>
      )}
    </div>
  );
}