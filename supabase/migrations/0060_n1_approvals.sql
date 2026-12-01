-- 0060_n1_approvals.sql
-- N1: Flujo de aprobación de hojas de costos.
--
-- can_approve_cost_sheets en memberships.
-- Amplía status de cost_sheets a 4 valores: draft|pending_approval|closed|returned.
-- Columnas de tracking: submitted_by, submitted_at, returned_comment.
-- cost_sheet_approvals — log append-only de cada acción de aprobación.
-- Actualiza check_cost_sheet_open para bloquear pending_approval también.
-- Actualiza list_team_members con can_approve_cost_sheets.
-- Actualiza report_comisiones para preferir vendors.commission_rate.

-- ══════════════════════════════════════════════════════════════════════════════
-- 1. can_approve_cost_sheets en memberships
-- ══════════════════════════════════════════════════════════════════════════════

ALTER TABLE public.memberships
  ADD COLUMN IF NOT EXISTS can_approve_cost_sheets boolean NOT NULL DEFAULT false;

-- ══════════════════════════════════════════════════════════════════════════════
-- 2. Ampliar CHECK status en cost_sheets a 4 valores
-- ══════════════════════════════════════════════════════════════════════════════

ALTER TABLE public.cost_sheets
  DROP CONSTRAINT IF EXISTS cost_sheets_status_check;

ALTER TABLE public.cost_sheets
  ADD CONSTRAINT cost_sheets_status_check
  CHECK (status IN ('draft','pending_approval','closed','returned'));

-- ══════════════════════════════════════════════════════════════════════════════
-- 3. Columnas de tracking de aprobación en cost_sheets
-- ══════════════════════════════════════════════════════════════════════════════

ALTER TABLE public.cost_sheets
  ADD COLUMN IF NOT EXISTS submitted_by      uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS submitted_at      timestamptz,
  ADD COLUMN IF NOT EXISTS returned_comment  text;

-- ══════════════════════════════════════════════════════════════════════════════
-- 4. Actualizar trigger check_cost_sheet_open para bloquear pending_approval
-- ══════════════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION private.check_cost_sheet_open()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_status text;
BEGIN
  SELECT status INTO v_status
  FROM public.cost_sheets
  WHERE id = COALESCE(NEW.cost_sheet_id, OLD.cost_sheet_id);

  IF v_status IN ('closed', 'pending_approval') THEN
    RAISE EXCEPTION 'La hoja de costos está % y no se puede editar.',
      CASE v_status
        WHEN 'closed' THEN 'cerrada. Reábrela para editar sus líneas'
        ELSE 'en proceso de aprobación. Espera o pide que la devuelvan'
      END;
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;

-- ══════════════════════════════════════════════════════════════════════════════
-- 5. Tabla cost_sheet_approvals — log append-only de acciones de aprobación
-- ══════════════════════════════════════════════════════════════════════════════

CREATE TABLE public.cost_sheet_approvals (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid        NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  cost_sheet_id uuid        NOT NULL REFERENCES public.cost_sheets(id) ON DELETE CASCADE,
  action        text        NOT NULL CHECK (action IN ('submitted','approved','returned')),
  by_user_id    uuid        NOT NULL DEFAULT auth.uid()
                            REFERENCES auth.users(id) ON DELETE RESTRICT,
  comment       text,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_csa_sheet  ON public.cost_sheet_approvals (cost_sheet_id, created_at);
CREATE INDEX idx_csa_tenant ON public.cost_sheet_approvals (tenant_id);

-- Append-only: nunca se puede modificar ni eliminar un registro de aprobación
CREATE TRIGGER csa_no_update
  BEFORE UPDATE ON public.cost_sheet_approvals
  FOR EACH ROW EXECUTE FUNCTION private.deny_mutation();

CREATE TRIGGER csa_no_delete
  BEFORE DELETE ON public.cost_sheet_approvals
  FOR EACH ROW EXECUTE FUNCTION private.deny_mutation();

CREATE TRIGGER csa_lock_tid
  BEFORE UPDATE ON public.cost_sheet_approvals
  FOR EACH ROW EXECUTE FUNCTION private.lock_tenant_id();

ALTER TABLE public.cost_sheet_approvals ENABLE ROW LEVEL SECURITY;

-- Ver historial: requires can_see_costs (igual que cost_sheets)
CREATE POLICY csa_sel ON public.cost_sheet_approvals FOR SELECT TO authenticated
  USING (
    private.is_member(tenant_id)
    AND (
      SELECT m.can_see_costs FROM public.memberships m
      WHERE m.tenant_id = cost_sheet_approvals.tenant_id AND m.user_id = auth.uid()
    ) = true
  );

-- Insertar: quien envió (action='submitted') O quien puede aprobar (action='approved'|'returned')
-- La validación de negocio (can_approve vs submitter) se hace en el Server Action.
CREATE POLICY csa_ins ON public.cost_sheet_approvals FOR INSERT TO authenticated
  WITH CHECK (
    private.is_member(tenant_id)
    AND (
      SELECT m.can_see_costs FROM public.memberships m
      WHERE m.tenant_id = cost_sheet_approvals.tenant_id AND m.user_id = auth.uid()
    ) = true
  );

-- ══════════════════════════════════════════════════════════════════════════════
-- 6. Actualizar list_team_members con can_approve_cost_sheets
-- ══════════════════════════════════════════════════════════════════════════════

DROP FUNCTION IF EXISTS public.list_team_members(uuid);

CREATE OR REPLACE FUNCTION public.list_team_members(_tenant uuid)
RETURNS TABLE (
  membership_id            uuid,
  user_id                  uuid,
  full_name                text,
  email                    text,
  role                     public.tenant_role,
  can_see_costs            boolean,
  can_see_referrals        boolean,
  can_approve_cost_sheets  boolean,
  is_active                boolean,
  created_at               timestamptz
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF NOT private.has_role(_tenant, ARRAY['owner','admin']::public.tenant_role[]) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  RETURN QUERY
  SELECT
    m.id,
    m.user_id,
    p.full_name,
    u.email::text,
    m.role,
    m.can_see_costs,
    m.can_see_referrals,
    m.can_approve_cost_sheets,
    m.is_active,
    m.created_at
  FROM public.memberships m
  JOIN public.profiles p ON p.id = m.user_id
  JOIN auth.users u       ON u.id = m.user_id
  WHERE m.tenant_id = _tenant
  ORDER BY m.is_active DESC, m.created_at;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.list_team_members(uuid) FROM public, anon;
GRANT  EXECUTE ON FUNCTION public.list_team_members(uuid) TO authenticated;

-- ══════════════════════════════════════════════════════════════════════════════
-- 7. Actualizar report_comisiones para preferir vendors.commission_rate
--    Prioridad: vendors.commission_rate → vendor_commission_config.rate → memberships.commission_rate
-- ══════════════════════════════════════════════════════════════════════════════

-- pre_invoices no tiene shipment_id directo; la prioridad vendors.commission_rate
-- se implementa a través de vcc (vendor_commission_config) → m.commission_rate.
-- DROP requerido porque CREATE OR REPLACE no puede eliminar columnas de una vista existente.
DROP VIEW IF EXISTS public.report_comisiones;
CREATE VIEW public.report_comisiones WITH (security_invoker = true) AS
SELECT
  pi.tenant_id,
  date_trunc('month', pi.sent_at AT TIME ZONE 'America/Santo_Domingo')::date AS mes,
  pi.created_by                                    AS vendedor_id,
  p.full_name                                      AS vendedor,
  COALESCE(vcc.rate, m.commission_rate, 0)         AS commission_rate,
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
    END * COALESCE(vcc.rate, m.commission_rate, 0) / 100)::numeric, 2) AS comision_usd
FROM public.pre_invoices pi
LEFT JOIN public.profiles            p   ON p.id        = pi.created_by
LEFT JOIN public.memberships         m   ON m.user_id   = pi.created_by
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
  vcc.rate,
  m.commission_rate;

REVOKE ALL   ON public.report_comisiones FROM public, anon;
GRANT SELECT ON public.report_comisiones TO authenticated;
