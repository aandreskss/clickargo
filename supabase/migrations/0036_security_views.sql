-- 0036_security_views.sql
-- CIERRE 2: seguridad de vistas.
-- Recrea quote_totals con security_invoker explícito y corrige grants.
-- Verifica y completa grants de shipment_margin y report_*.

-- ══════════════════════════════════════════════════════════════════════════════
-- 1. quote_totals — recrear con security_invoker = true
-- ══════════════════════════════════════════════════════════════════════════════
-- La vista original (0011) no declaraba security_invoker explícitamente.
-- PostgreSQL aplica security_invoker por defecto, pero Supabase Security Advisor
-- exige la declaración explícita. Además, en algunas versiones el rol authenticated
-- heredaba INSERT/UPDATE/DELETE/TRUNCATE del owner. Se revoca todo y se da solo SELECT.
-- Nota: el ITBIS queda en 0.18 fijo hasta CIERRE 3 (donde saldrá de charge_types.itbis_aplica).

DROP VIEW IF EXISTS public.quote_totals;

CREATE VIEW public.quote_totals WITH (security_invoker = true) AS
SELECT
  q.id AS quote_id,
  q.tenant_id,
  q.number,
  CASE
    WHEN q.status = 'sent'
     AND q.valid_until IS NOT NULL
     AND q.valid_until < CURRENT_DATE
    THEN 'expired' ELSE q.status
  END AS effective_status,
  q.currency,
  COALESCE(SUM(ql.qty * ql.unit_price), 0)                                              AS subtotal,
  COALESCE(SUM(CASE WHEN ql.taxable THEN ql.qty * ql.unit_price * 0.18 ELSE 0 END), 0) AS itbis,
  COALESCE(
    SUM(ql.qty * ql.unit_price)
    + SUM(CASE WHEN ql.taxable THEN ql.qty * ql.unit_price * 0.18 ELSE 0 END),
    0
  ) AS total_sale,
  COUNT(ql.id) AS line_count
FROM public.quotes q
LEFT JOIN public.quote_lines ql ON ql.quote_id = q.id
GROUP BY q.id, q.tenant_id, q.number, q.status, q.currency, q.valid_until;

REVOKE ALL ON public.quote_totals FROM public, anon, authenticated;
GRANT SELECT ON public.quote_totals TO authenticated;

-- ══════════════════════════════════════════════════════════════════════════════
-- 2. shipment_margin — confirmar grant SELECT (ya tiene security_invoker desde 0018)
-- ══════════════════════════════════════════════════════════════════════════════

REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.shipment_margin FROM public, anon, authenticated;
GRANT SELECT ON public.shipment_margin TO authenticated;

-- ══════════════════════════════════════════════════════════════════════════════
-- 3. report_* — confirmar grants (ya tienen security_invoker desde 0032)
-- ══════════════════════════════════════════════════════════════════════════════

REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.report_embarques_por_mes FROM public, anon, authenticated;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.report_puntualidad        FROM public, anon, authenticated;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.report_embudo             FROM public, anon, authenticated;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.report_rentabilidad       FROM public, anon, authenticated;

GRANT SELECT ON public.report_embarques_por_mes TO authenticated;
GRANT SELECT ON public.report_puntualidad        TO authenticated;
GRANT SELECT ON public.report_embudo             TO authenticated;
GRANT SELECT ON public.report_rentabilidad       TO authenticated;
