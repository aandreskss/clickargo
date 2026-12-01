-- 0051_cost_sheet_views.sql
-- M2: Vistas de reportes actualizadas para hoja de costos.
--
-- 1. report_cost_sheets  — profit por hoja cerrada (nueva).
-- 2. report_comisiones   — actualizada: usa vendor_commission_config con
--                          fallback a memberships.commission_rate.
-- 3. report_cxp          — actualizada: unión de shipment_charge_costs
--                          y cost_sheet_lines para CxP completo.
--
-- Todas usan security_invoker = true.

-- ══════════════════════════════════════════════════════════════════════════════
-- 1. report_cost_sheets
--    Profit por embarque con hoja cerrada. Solo hojas en status = 'closed'.
--    Venta = cargos al cliente (shipment_charges).
--    Costo = shipment_charge_costs (1:1 legacy) + cost_sheet_lines (M2).
--    Profit = venta_usd − costo_usd, usando exchange_rate del embarque.
-- ══════════════════════════════════════════════════════════════════════════════

DROP VIEW IF EXISTS public.report_cost_sheets;
CREATE VIEW public.report_cost_sheets WITH (security_invoker = true) AS
WITH venta AS (
  SELECT
    sc.tenant_id,
    sc.shipment_id,
    ROUND(SUM(
      CASE sc.currency
        WHEN 'USD' THEN sc.quantity * sc.unit_price
        WHEN 'DOP' THEN sc.quantity * sc.unit_price / NULLIF(t.exchange_rate, 0)
        ELSE sc.quantity * sc.unit_price
      END
    )::numeric, 2) AS venta_usd,
    ROUND(SUM(
      CASE sc.currency
        WHEN 'USD' THEN sc.quantity * sc.unit_price * COALESCE(t.exchange_rate, 1)
        WHEN 'DOP' THEN sc.quantity * sc.unit_price
        ELSE sc.quantity * sc.unit_price
      END
    )::numeric, 2) AS venta_dop
  FROM public.shipment_charges sc
  JOIN public.shipments s ON s.id = sc.shipment_id
  JOIN public.tenants   t ON t.id = s.tenant_id
  GROUP BY sc.tenant_id, sc.shipment_id
),
costo_legacy AS (
  -- Costos 1:1 con cargos de venta (shipment_charge_costs, pre-M2)
  SELECT
    scc.tenant_id,
    sc.shipment_id,
    ROUND(SUM(
      CASE scc.currency
        WHEN 'USD' THEN scc.unit_cost * sc.quantity
        WHEN 'DOP' THEN scc.unit_cost * sc.quantity / NULLIF(t.exchange_rate, 0)
        ELSE scc.unit_cost * sc.quantity
      END
    )::numeric, 2) AS costo_usd
  FROM public.shipment_charge_costs scc
  JOIN public.shipment_charges sc ON sc.id  = scc.shipment_charge_id
  JOIN public.shipments         s  ON s.id  = sc.shipment_id
  JOIN public.tenants           t  ON t.id  = s.tenant_id
  GROUP BY scc.tenant_id, sc.shipment_id
),
costo_hoja AS (
  -- Gastos operativos de la hoja de costos (M2)
  SELECT
    csl.tenant_id,
    cs.shipment_id,
    ROUND(SUM(
      CASE csl.currency
        WHEN 'USD' THEN csl.qty * csl.unit_cost
        WHEN 'DOP' THEN csl.qty * csl.unit_cost / NULLIF(t.exchange_rate, 0)
        ELSE csl.qty * csl.unit_cost
      END
    )::numeric, 2) AS costo_usd
  FROM public.cost_sheet_lines csl
  JOIN public.cost_sheets cs ON cs.id = csl.cost_sheet_id
  JOIN public.shipments   s  ON s.id  = cs.shipment_id
  JOIN public.tenants     t  ON t.id  = s.tenant_id
  GROUP BY csl.tenant_id, cs.shipment_id
)
SELECT
  cs.tenant_id,
  cs.id                                              AS cost_sheet_id,
  cs.shipment_id,
  s.number                                           AS embarque,
  date_trunc('month', cs.closed_at AT TIME ZONE 'America/Santo_Domingo')::date AS mes,
  s.account_id,
  a.name                                             AS cliente,
  s.created_by                                       AS vendedor_id,
  p.full_name                                        AS vendedor,
  s.service_type,
  COALESCE(v.venta_usd,  0)                          AS venta_usd,
  COALESCE(cl.costo_usd, 0) + COALESCE(ch.costo_usd, 0) AS costo_usd,
  ROUND((
    COALESCE(v.venta_usd, 0)
    - COALESCE(cl.costo_usd, 0)
    - COALESCE(ch.costo_usd, 0)
  )::numeric, 2)                                     AS profit_usd,
  CASE WHEN COALESCE(v.venta_usd, 0) = 0 THEN NULL
    ELSE ROUND((
      (COALESCE(v.venta_usd, 0) - COALESCE(cl.costo_usd,0) - COALESCE(ch.costo_usd,0))
      / NULLIF(v.venta_usd, 0) * 100
    )::numeric, 2)
  END                                                AS margin_pct,
  cs.closed_at,
  cs.closed_by
FROM public.cost_sheets cs
JOIN public.shipments    s  ON s.id = cs.shipment_id
JOIN public.accounts     a  ON a.id = s.account_id
LEFT JOIN public.profiles p  ON p.id = s.created_by
LEFT JOIN venta           v  ON v.shipment_id  = cs.shipment_id  AND v.tenant_id  = cs.tenant_id
LEFT JOIN costo_legacy    cl ON cl.shipment_id = cs.shipment_id  AND cl.tenant_id = cs.tenant_id
LEFT JOIN costo_hoja      ch ON ch.shipment_id = cs.shipment_id  AND ch.tenant_id = cs.tenant_id
WHERE cs.status = 'closed';

GRANT SELECT ON public.report_cost_sheets TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.report_cost_sheets FROM authenticated;

-- ══════════════════════════════════════════════════════════════════════════════
-- 2. report_comisiones (actualización)
--    Usa vendor_commission_config si existe; fallback a memberships.commission_rate.
--    Solo vendedores con trigger_event = 'on_close' en hojas cerradas se calculan
--    desde report_cost_sheets; los de pre_invoices se mantienen aquí.
-- ══════════════════════════════════════════════════════════════════════════════

DROP VIEW IF EXISTS public.report_comisiones;
CREATE VIEW public.report_comisiones WITH (security_invoker = true) AS
SELECT
  pi.tenant_id,
  date_trunc('month', pi.sent_at AT TIME ZONE 'America/Santo_Domingo')::date AS mes,
  pi.created_by                                              AS vendedor_id,
  p.full_name                                                AS vendedor,
  COALESCE(vcc.commission_type, 'pct_venta')                 AS commission_type,
  COALESCE(vcc.rate, m.commission_rate, 0)                   AS commission_rate,
  COALESCE(vcc.trigger_event, 'on_close')                    AS trigger_event,
  ROUND(SUM(
    CASE pi.currency
      WHEN 'USD' THEN pi.total
      WHEN 'DOP' THEN pi.total / NULLIF(pi.exchange_rate, 0)
      ELSE pi.total
    END)::numeric, 2)                                        AS venta_usd,
  ROUND(SUM(
    CASE pi.currency
      WHEN 'USD' THEN pi.total
      WHEN 'DOP' THEN pi.total / NULLIF(pi.exchange_rate, 0)
      ELSE pi.total
    END * COALESCE(vcc.rate, m.commission_rate, 0) / 100)::numeric, 2) AS comision_usd
FROM public.pre_invoices pi
LEFT JOIN public.profiles              p   ON p.id         = pi.created_by
LEFT JOIN public.memberships           m   ON m.user_id    = pi.created_by
                                           AND m.tenant_id = pi.tenant_id
LEFT JOIN public.vendor_commission_config vcc ON vcc.membership_id = m.id
                                             AND vcc.tenant_id     = pi.tenant_id
WHERE pi.status IN ('sent_to_erp','invoiced')
  AND pi.sent_at IS NOT NULL
GROUP BY
  pi.tenant_id,
  date_trunc('month', pi.sent_at AT TIME ZONE 'America/Santo_Domingo'),
  pi.created_by,
  p.full_name,
  vcc.commission_type,
  vcc.rate,
  m.commission_rate,
  vcc.trigger_event;

-- ══════════════════════════════════════════════════════════════════════════════
-- 3. report_cxp (actualización)
--    Unión de shipment_charge_costs (pre-M2) y cost_sheet_lines (M2).
--    Ambas fuentes requieren can_see_costs vía security_invoker.
-- ══════════════════════════════════════════════════════════════════════════════

DROP VIEW IF EXISTS public.report_cxp;
CREATE VIEW public.report_cxp WITH (security_invoker = true) AS
-- Fuente 1: costos 1:1 legacy (pre-M2)
SELECT
  scc.tenant_id,
  scc.vendor_account_id,
  va.name                                                              AS proveedor,
  date_trunc('month', s.created_at AT TIME ZONE 'America/Santo_Domingo')::date AS mes,
  scc.currency,
  ROUND(SUM(scc.unit_cost * sc.quantity)::numeric, 2)                 AS total_costo,
  COUNT(DISTINCT sc.shipment_id)::int                                  AS num_embarques
FROM public.shipment_charge_costs scc
JOIN  public.shipment_charges sc ON sc.id  = scc.shipment_charge_id
JOIN  public.shipments        s  ON s.id   = sc.shipment_id
LEFT JOIN public.accounts    va  ON va.id  = scc.vendor_account_id
GROUP BY
  scc.tenant_id,
  scc.vendor_account_id,
  va.name,
  date_trunc('month', s.created_at AT TIME ZONE 'America/Santo_Domingo'),
  scc.currency

UNION ALL

-- Fuente 2: gastos operativos de hoja de costos (M2)
SELECT
  csl.tenant_id,
  csl.vendor_account_id,
  va.name                                                              AS proveedor,
  date_trunc('month', COALESCE(csl.expense_date, cs.created_at::date)
    AT TIME ZONE 'America/Santo_Domingo')::date                       AS mes,
  csl.currency,
  ROUND(SUM(csl.qty * csl.unit_cost)::numeric, 2)                     AS total_costo,
  COUNT(DISTINCT cs.shipment_id)::int                                  AS num_embarques
FROM public.cost_sheet_lines csl
JOIN public.cost_sheets cs ON cs.id = csl.cost_sheet_id
LEFT JOIN public.accounts va ON va.id = csl.vendor_account_id
WHERE csl.vendor_account_id IS NOT NULL
GROUP BY
  csl.tenant_id,
  csl.vendor_account_id,
  va.name,
  date_trunc('month', COALESCE(csl.expense_date, cs.created_at::date)
    AT TIME ZONE 'America/Santo_Domingo'),
  csl.currency;
