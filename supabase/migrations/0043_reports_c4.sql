-- 0043_reports_c4.sql
-- Cierre 4: 8 vistas SQL para reportes operativos de Box To Go.
-- + commission_rate en memberships (% fijo de comisión por vendedor).
-- Todas las vistas usan security_invoker = true (RLS del usuario que consulta).
-- Las vistas financieras (ventas, comisiones, cxc, cxp) requieren can_see_costs
-- en la capa de aplicación; a nivel SQL la RLS de pre_invoices y
-- shipment_charge_costs aplica automáticamente.

-- ══════════════════════════════════════════════════════════════════════════════
-- 1. commission_rate en memberships
-- ══════════════════════════════════════════════════════════════════════════════

ALTER TABLE public.memberships
  ADD COLUMN IF NOT EXISTS commission_rate numeric(5,2) NOT NULL DEFAULT 0
    CHECK (commission_rate BETWEEN 0 AND 100);

-- ══════════════════════════════════════════════════════════════════════════════
-- 2. Índices de rendimiento
-- ══════════════════════════════════════════════════════════════════════════════

CREATE INDEX IF NOT EXISTS idx_pre_invoices_status_sent
  ON public.pre_invoices (tenant_id, status, sent_at)
  WHERE status IN ('sent_to_erp','invoiced');

CREATE INDEX IF NOT EXISTS idx_scc_vendor
  ON public.shipment_charge_costs (tenant_id, vendor_account_id);

CREATE INDEX IF NOT EXISTS idx_shipments_account
  ON public.shipments (tenant_id, account_id);

-- ══════════════════════════════════════════════════════════════════════════════
-- 3. report_ventas_mensuales
--    Ingresos mensuales de prefacturas enviadas/facturadas.
--    Convierte DOP → USD usando exchange_rate del documento.
--    security_invoker hereda RLS de pre_invoices.
-- ══════════════════════════════════════════════════════════════════════════════

CREATE VIEW public.report_ventas_mensuales WITH (security_invoker = true) AS
SELECT
  pi.tenant_id,
  date_trunc('month', pi.sent_at AT TIME ZONE 'America/Santo_Domingo')::date AS mes,
  pi.created_by                                    AS vendedor_id,
  p.full_name                                      AS vendedor,
  ROUND(SUM(
    CASE pi.currency
      WHEN 'USD' THEN pi.total
      WHEN 'DOP' THEN pi.total / NULLIF(pi.exchange_rate, 0)
      ELSE pi.total
    END)::numeric, 2)                              AS total_usd,
  ROUND(SUM(
    CASE pi.currency
      WHEN 'USD' THEN pi.total * COALESCE(pi.exchange_rate, 1)
      WHEN 'DOP' THEN pi.total
      ELSE pi.total
    END)::numeric, 2)                              AS total_dop,
  COUNT(*)::int                                    AS num_facturas
FROM public.pre_invoices pi
LEFT JOIN public.profiles p ON p.id = pi.created_by
WHERE pi.status IN ('sent_to_erp','invoiced')
  AND pi.sent_at IS NOT NULL
GROUP BY
  pi.tenant_id,
  date_trunc('month', pi.sent_at AT TIME ZONE 'America/Santo_Domingo'),
  pi.created_by,
  p.full_name;

-- ══════════════════════════════════════════════════════════════════════════════
-- 4. report_comisiones
--    Comisión por vendedor = venta_usd × (commission_rate / 100).
--    commission_rate viene de memberships; NULL → 0.
-- ══════════════════════════════════════════════════════════════════════════════

CREATE VIEW public.report_comisiones WITH (security_invoker = true) AS
SELECT
  pi.tenant_id,
  date_trunc('month', pi.sent_at AT TIME ZONE 'America/Santo_Domingo')::date AS mes,
  pi.created_by                                    AS vendedor_id,
  p.full_name                                      AS vendedor,
  COALESCE(m.commission_rate, 0)                   AS commission_rate,
  ROUND(SUM(
    CASE pi.currency
      WHEN 'USD' THEN pi.total
      WHEN 'DOP' THEN pi.total / NULLIF(pi.exchange_rate, 0)
      ELSE pi.total
    END)::numeric, 2)                              AS venta_usd,
  ROUND(SUM(
    CASE pi.currency
      WHEN 'USD' THEN pi.total
      WHEN 'DOP' THEN pi.total / NULLIF(pi.exchange_rate, 0)
      ELSE pi.total
    END * COALESCE(m.commission_rate, 0) / 100)::numeric, 2) AS comision_usd
FROM public.pre_invoices pi
LEFT JOIN public.profiles    p ON p.id        = pi.created_by
LEFT JOIN public.memberships m ON m.user_id   = pi.created_by
                               AND m.tenant_id = pi.tenant_id
WHERE pi.status IN ('sent_to_erp','invoiced')
  AND pi.sent_at IS NOT NULL
GROUP BY
  pi.tenant_id,
  date_trunc('month', pi.sent_at AT TIME ZONE 'America/Santo_Domingo'),
  pi.created_by,
  p.full_name,
  m.commission_rate;

-- ══════════════════════════════════════════════════════════════════════════════
-- 5. report_cxc (Cuentas por Cobrar)
--    Un row por prefactura enviada/facturada pendiente.
--    Aging calculado a partir de sent_at + credit_days del cliente.
--    security_invoker: RLS de pre_invoices aplica (can_see_costs en tabla de app).
-- ══════════════════════════════════════════════════════════════════════════════

CREATE VIEW public.report_cxc WITH (security_invoker = true) AS
SELECT
  pi.tenant_id,
  pi.id                                              AS pre_invoice_id,
  pi.number,
  pi.account_id,
  a.name                                             AS cliente,
  pi.currency,
  pi.total,
  pi.sent_at,
  COALESCE(a.credit_days, 0)                         AS credit_days,
  (pi.sent_at::date + COALESCE(a.credit_days, 0))   AS fecha_vencimiento,
  (CURRENT_DATE - (pi.sent_at::date + COALESCE(a.credit_days, 0)))::int AS dias_vencido,
  CASE
    WHEN CURRENT_DATE <= (pi.sent_at::date + COALESCE(a.credit_days, 0))               THEN 'vigente'
    WHEN CURRENT_DATE - (pi.sent_at::date + COALESCE(a.credit_days, 0)) <= 30          THEN '1-30'
    WHEN CURRENT_DATE - (pi.sent_at::date + COALESCE(a.credit_days, 0)) <= 60          THEN '31-60'
    WHEN CURRENT_DATE - (pi.sent_at::date + COALESCE(a.credit_days, 0)) <= 90          THEN '61-90'
    ELSE '90+'
  END                                                AS bucket
FROM public.pre_invoices pi
JOIN public.accounts a ON a.id = pi.account_id
WHERE pi.status IN ('sent_to_erp','invoiced')
  AND pi.sent_at IS NOT NULL;

-- ══════════════════════════════════════════════════════════════════════════════
-- 6. report_cxp (Cuentas por Pagar)
--    Costos internos agrupados por proveedor y mes.
--    Aproximación de CxP con datos de ClicKargo (ADM Cloud es origen real).
--    security_invoker: RLS de shipment_charge_costs aplica (can_see_costs).
-- ══════════════════════════════════════════════════════════════════════════════

CREATE VIEW public.report_cxp WITH (security_invoker = true) AS
SELECT
  scc.tenant_id,
  scc.vendor_account_id,
  va.name                                           AS proveedor,
  date_trunc('month', s.created_at AT TIME ZONE 'America/Santo_Domingo')::date AS mes,
  scc.currency,
  ROUND(SUM(scc.unit_cost * sc.quantity)::numeric, 2) AS total_costo,
  COUNT(DISTINCT sc.shipment_id)::int               AS num_embarques
FROM public.shipment_charge_costs scc
JOIN  public.shipment_charges sc ON sc.id  = scc.shipment_charge_id
JOIN  public.shipments        s  ON s.id   = sc.shipment_id
LEFT JOIN public.accounts    va  ON va.id  = scc.vendor_account_id
GROUP BY
  scc.tenant_id,
  scc.vendor_account_id,
  va.name,
  date_trunc('month', s.created_at AT TIME ZONE 'America/Santo_Domingo'),
  scc.currency;

-- ══════════════════════════════════════════════════════════════════════════════
-- 7. report_embarques_por_cliente
--    Volumen de embarques por cliente, mes, modo y dirección.
-- ══════════════════════════════════════════════════════════════════════════════

CREATE VIEW public.report_embarques_por_cliente WITH (security_invoker = true) AS
SELECT
  s.tenant_id,
  date_trunc('month', s.created_at AT TIME ZONE 'America/Santo_Domingo')::date AS mes,
  s.account_id,
  a.name                     AS cliente,
  s.mode,
  s.direction,
  s.service_type,
  COUNT(*)::int              AS conteo,
  SUM(CASE WHEN s.stage_key IN ('delivered','completed') THEN 1 ELSE 0 END)::int AS entregados
FROM public.shipments s
JOIN public.accounts a ON a.id = s.account_id
GROUP BY
  s.tenant_id,
  date_trunc('month', s.created_at AT TIME ZONE 'America/Santo_Domingo'),
  s.account_id,
  a.name,
  s.mode,
  s.direction,
  s.service_type;

-- ══════════════════════════════════════════════════════════════════════════════
-- 8. report_tramites_aduaneros
--    Un row por embarque con customs_managed = true.
--    Incluye todos los campos de trámite + score de completitud.
-- ══════════════════════════════════════════════════════════════════════════════

CREATE VIEW public.report_tramites_aduaneros WITH (security_invoker = true) AS
SELECT
  s.tenant_id,
  s.id                       AS shipment_id,
  s.number,
  date_trunc('month', s.created_at AT TIME ZONE 'America/Santo_Domingo')::date AS mes,
  s.direction,
  s.service_type,
  s.hbl_issued_by,
  -- importación
  s.declaracion_num,
  s.liquidacion_num,
  s.declaracion_date,
  s.arrival_manifest_date,
  s.verificacion_date,
  s.caja_request_date,
  s.igra_num,
  s.igra_date,
  s.despacho_date,
  -- exportación
  s.booking_date,
  s.container_cutoff_date,
  s.docs_cutoff_date,
  s.docs_cutoff_date         AS container_return_date_alias,
  s.vgm_date,
  -- score de completitud
  CASE s.direction
    WHEN 'import' THEN
      (CASE WHEN s.declaracion_num   IS NOT NULL THEN 1 ELSE 0 END +
       CASE WHEN s.liquidacion_num   IS NOT NULL THEN 1 ELSE 0 END +
       CASE WHEN s.declaracion_date  IS NOT NULL THEN 1 ELSE 0 END +
       CASE WHEN s.igra_num          IS NOT NULL THEN 1 ELSE 0 END +
       CASE WHEN s.despacho_date     IS NOT NULL THEN 1 ELSE 0 END)::int
    WHEN 'export' THEN
      (CASE WHEN s.booking_date          IS NOT NULL THEN 1 ELSE 0 END +
       CASE WHEN s.container_cutoff_date IS NOT NULL THEN 1 ELSE 0 END +
       CASE WHEN s.docs_cutoff_date      IS NOT NULL THEN 1 ELSE 0 END +
       CASE WHEN s.vgm_date             IS NOT NULL THEN 1 ELSE 0 END)::int
    ELSE 0
  END                        AS campos_completos,
  CASE s.direction
    WHEN 'import' THEN 5
    WHEN 'export' THEN 4
    ELSE 0
  END                        AS campos_total
FROM public.shipments s
WHERE s.customs_managed = true;

-- ══════════════════════════════════════════════════════════════════════════════
-- 9. report_comparativa_servicios
--    Conteo por modo/dirección/servicio y métricas de puntualidad.
-- ══════════════════════════════════════════════════════════════════════════════

CREATE VIEW public.report_comparativa_servicios WITH (security_invoker = true) AS
SELECT
  s.tenant_id,
  date_trunc('month', s.created_at AT TIME ZONE 'America/Santo_Domingo')::date AS mes,
  s.mode,
  s.direction,
  s.service_type,
  COUNT(*)::int                                AS total,
  SUM(CASE WHEN s.stage_key IN ('delivered','completed') THEN 1 ELSE 0 END)::int AS completados,
  SUM(CASE
    WHEN s.ata IS NOT NULL AND s.eta IS NOT NULL AND s.ata > s.eta THEN 1
    ELSE 0
  END)::int                                    AS entregados_tarde,
  ROUND(AVG(CASE
    WHEN s.ata IS NOT NULL AND s.eta IS NOT NULL
    THEN (s.ata - s.eta)
    ELSE NULL
  END)::numeric, 1)                            AS avg_dias_retraso
FROM public.shipments s
GROUP BY
  s.tenant_id,
  date_trunc('month', s.created_at AT TIME ZONE 'America/Santo_Domingo'),
  s.mode,
  s.direction,
  s.service_type;

-- ══════════════════════════════════════════════════════════════════════════════
-- 10. report_prefacturas_por_estado
--     Pipeline de prefacturas por estado, moneda y mes.
-- ══════════════════════════════════════════════════════════════════════════════

CREATE VIEW public.report_prefacturas_por_estado WITH (security_invoker = true) AS
SELECT
  pi.tenant_id,
  date_trunc('month', pi.created_at AT TIME ZONE 'America/Santo_Domingo')::date AS mes,
  pi.status,
  pi.currency,
  COUNT(*)::int                              AS cantidad,
  ROUND(SUM(pi.total)::numeric, 2)           AS total_moneda
FROM public.pre_invoices pi
GROUP BY
  pi.tenant_id,
  date_trunc('month', pi.created_at AT TIME ZONE 'America/Santo_Domingo'),
  pi.status,
  pi.currency;

-- ══════════════════════════════════════════════════════════════════════════════
-- 11. GRANTs
-- ══════════════════════════════════════════════════════════════════════════════

GRANT SELECT ON public.report_ventas_mensuales        TO authenticated;
GRANT SELECT ON public.report_comisiones              TO authenticated;
GRANT SELECT ON public.report_cxc                     TO authenticated;
GRANT SELECT ON public.report_cxp                     TO authenticated;
GRANT SELECT ON public.report_embarques_por_cliente   TO authenticated;
GRANT SELECT ON public.report_tramites_aduaneros      TO authenticated;
GRANT SELECT ON public.report_comparativa_servicios   TO authenticated;
GRANT SELECT ON public.report_prefacturas_por_estado  TO authenticated;

-- ══════════════════════════════════════════════════════════════════════════════
-- 12. Seed de datos conocidos para pruebas
--     Solo se ejecuta si no hay tenants aún (ambiente limpio).
--     Si hay tenants reales, el DO block no inserta nada.
-- ══════════════════════════════════════════════════════════════════════════════

DO $$
BEGIN
  -- Noop: datos de prueba se crean vía scripts de seed separados por entorno.
  -- En producción, los datos reales son la fuente de verdad para los reportes.
  RAISE NOTICE 'C4: 8 vistas de reportes creadas correctamente.';
END;
$$;
