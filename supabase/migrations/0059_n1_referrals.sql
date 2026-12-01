-- 0059_n1_referrals.sql
-- N1: Referidos — fichas, vínculos a clientes, pagos y reporte.
--
-- referrals              — fichas de referido.
-- referral_client_links  — m:n entre referrals y accounts.
-- referral_payments      — registro de pagos a referidos (append-ready).
-- report_referrals       — vista security_invoker para el módulo de reportes.
-- can_see_referrals en memberships gating todas las tablas.

-- ══════════════════════════════════════════════════════════════════════════════
-- 1. can_see_referrals en memberships
-- ══════════════════════════════════════════════════════════════════════════════

ALTER TABLE public.memberships
  ADD COLUMN IF NOT EXISTS can_see_referrals boolean NOT NULL DEFAULT false;

-- ══════════════════════════════════════════════════════════════════════════════
-- 2. Tabla referrals — fichas de referido
-- ══════════════════════════════════════════════════════════════════════════════

CREATE TABLE public.referrals (
  id            uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid          NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  name          text          NOT NULL CHECK (char_length(name) > 0),
  contact_name  text,
  contact_email text,
  contact_phone text,
  payment_type  text          NOT NULL
                              CHECK (payment_type IN (
                                'pct_venta','fixed_container','fixed_service',
                                'fixed_shipment','negotiated'
                              )),
  rate          numeric(8,4), -- para pct_venta (en %)
  fixed_amount  numeric(14,2), -- para fixed_*
  currency      char(3)       CHECK (currency IN ('USD','DOP')),
  active        boolean       NOT NULL DEFAULT true,
  notes         text,
  created_at    timestamptz   NOT NULL DEFAULT now(),
  updated_at    timestamptz   NOT NULL DEFAULT now()
);

CREATE INDEX idx_referrals_tenant ON public.referrals (tenant_id, active);

CREATE TRIGGER referrals_audit
  AFTER INSERT OR UPDATE OR DELETE ON public.referrals
  FOR EACH ROW EXECUTE FUNCTION private.log_change();
CREATE TRIGGER referrals_updated
  BEFORE UPDATE ON public.referrals
  FOR EACH ROW EXECUTE FUNCTION private.touch_updated_at();
CREATE TRIGGER referrals_lock_tid
  BEFORE UPDATE ON public.referrals
  FOR EACH ROW EXECUTE FUNCTION private.lock_tenant_id();

ALTER TABLE public.referrals ENABLE ROW LEVEL SECURITY;

CREATE POLICY referrals_sel ON public.referrals FOR SELECT TO authenticated
  USING (
    private.is_member(tenant_id)
    AND (
      SELECT m.can_see_referrals FROM public.memberships m
      WHERE m.tenant_id = referrals.tenant_id AND m.user_id = auth.uid()
    ) = true
  );

CREATE POLICY referrals_ins ON public.referrals FOR INSERT TO authenticated
  WITH CHECK (
    private.has_role(tenant_id,
      ARRAY['owner','admin','manager']::public.tenant_role[])
    AND (
      SELECT m.can_see_referrals FROM public.memberships m
      WHERE m.tenant_id = referrals.tenant_id AND m.user_id = auth.uid()
    ) = true
  );

CREATE POLICY referrals_upd ON public.referrals FOR UPDATE TO authenticated
  USING (
    private.has_role(tenant_id,
      ARRAY['owner','admin','manager']::public.tenant_role[])
    AND (
      SELECT m.can_see_referrals FROM public.memberships m
      WHERE m.tenant_id = referrals.tenant_id AND m.user_id = auth.uid()
    ) = true
  )
  WITH CHECK (private.is_member(tenant_id));

CREATE POLICY referrals_del ON public.referrals FOR DELETE TO authenticated
  USING (
    private.has_role(tenant_id,
      ARRAY['owner','admin']::public.tenant_role[])
    AND (
      SELECT m.can_see_referrals FROM public.memberships m
      WHERE m.tenant_id = referrals.tenant_id AND m.user_id = auth.uid()
    ) = true
  );

-- ══════════════════════════════════════════════════════════════════════════════
-- 3. Tabla referral_client_links — referido ↔ clientes (m:n)
-- ══════════════════════════════════════════════════════════════════════════════

CREATE TABLE public.referral_client_links (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid        NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  referral_id uuid        NOT NULL REFERENCES public.referrals(id) ON DELETE CASCADE,
  account_id  uuid        NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (referral_id, account_id)
);

CREATE INDEX idx_rcl_referral ON public.referral_client_links (referral_id);
CREATE INDEX idx_rcl_account  ON public.referral_client_links (account_id);
CREATE INDEX idx_rcl_tenant   ON public.referral_client_links (tenant_id);

CREATE TRIGGER rcl_lock_tid
  BEFORE UPDATE ON public.referral_client_links
  FOR EACH ROW EXECUTE FUNCTION private.lock_tenant_id();

ALTER TABLE public.referral_client_links ENABLE ROW LEVEL SECURITY;

CREATE POLICY rcl_sel ON public.referral_client_links FOR SELECT TO authenticated
  USING (
    private.is_member(tenant_id)
    AND (
      SELECT m.can_see_referrals FROM public.memberships m
      WHERE m.tenant_id = referral_client_links.tenant_id AND m.user_id = auth.uid()
    ) = true
  );

CREATE POLICY rcl_ins ON public.referral_client_links FOR INSERT TO authenticated
  WITH CHECK (
    private.has_role(tenant_id,
      ARRAY['owner','admin','manager']::public.tenant_role[])
    AND (
      SELECT m.can_see_referrals FROM public.memberships m
      WHERE m.tenant_id = referral_client_links.tenant_id AND m.user_id = auth.uid()
    ) = true
  );

CREATE POLICY rcl_del ON public.referral_client_links FOR DELETE TO authenticated
  USING (
    private.has_role(tenant_id,
      ARRAY['owner','admin','manager']::public.tenant_role[])
    AND (
      SELECT m.can_see_referrals FROM public.memberships m
      WHERE m.tenant_id = referral_client_links.tenant_id AND m.user_id = auth.uid()
    ) = true
  );

-- ══════════════════════════════════════════════════════════════════════════════
-- 4. Tabla referral_payments — registro de pagos a referidos
-- ══════════════════════════════════════════════════════════════════════════════

CREATE TABLE public.referral_payments (
  id             uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid          NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  referral_id    uuid          NOT NULL REFERENCES public.referrals(id) ON DELETE RESTRICT,
  shipment_id    uuid          REFERENCES public.shipments(id) ON DELETE SET NULL,
  amount         numeric(14,2) NOT NULL CHECK (amount > 0),
  currency       char(3)       NOT NULL CHECK (currency IN ('USD','DOP')),
  paid_at        date,
  reference      text,
  notes          text,
  payment_status text          NOT NULL DEFAULT 'pending'
                               CHECK (payment_status IN ('pending','paid')),
  created_by     uuid          NOT NULL DEFAULT auth.uid()
                               REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at     timestamptz   NOT NULL DEFAULT now()
);

CREATE INDEX idx_rpay_referral ON public.referral_payments (referral_id);
CREATE INDEX idx_rpay_shipment ON public.referral_payments (shipment_id)
  WHERE shipment_id IS NOT NULL;
CREATE INDEX idx_rpay_tenant   ON public.referral_payments (tenant_id, payment_status);

CREATE TRIGGER rpay_audit
  AFTER INSERT OR UPDATE OR DELETE ON public.referral_payments
  FOR EACH ROW EXECUTE FUNCTION private.log_change();
CREATE TRIGGER rpay_lock_tid
  BEFORE UPDATE ON public.referral_payments
  FOR EACH ROW EXECUTE FUNCTION private.lock_tenant_id();

ALTER TABLE public.referral_payments ENABLE ROW LEVEL SECURITY;

CREATE POLICY rpay_sel ON public.referral_payments FOR SELECT TO authenticated
  USING (
    private.is_member(tenant_id)
    AND (
      SELECT m.can_see_referrals FROM public.memberships m
      WHERE m.tenant_id = referral_payments.tenant_id AND m.user_id = auth.uid()
    ) = true
  );

CREATE POLICY rpay_ins ON public.referral_payments FOR INSERT TO authenticated
  WITH CHECK (
    private.has_role(tenant_id,
      ARRAY['owner','admin','manager','finance']::public.tenant_role[])
    AND (
      SELECT m.can_see_referrals FROM public.memberships m
      WHERE m.tenant_id = referral_payments.tenant_id AND m.user_id = auth.uid()
    ) = true
  );

CREATE POLICY rpay_upd ON public.referral_payments FOR UPDATE TO authenticated
  USING (
    private.has_role(tenant_id,
      ARRAY['owner','admin','finance']::public.tenant_role[])
    AND (
      SELECT m.can_see_referrals FROM public.memberships m
      WHERE m.tenant_id = referral_payments.tenant_id AND m.user_id = auth.uid()
    ) = true
  )
  WITH CHECK (private.is_member(tenant_id));

-- ══════════════════════════════════════════════════════════════════════════════
-- 5. Vista report_referrals — security_invoker filtra según RLS del usuario
-- ══════════════════════════════════════════════════════════════════════════════

CREATE VIEW public.report_referrals WITH (security_invoker = true) AS
SELECT
  rp.tenant_id,
  r.id              AS referral_id,
  r.name            AS referido,
  a.name            AS cliente,
  s.number          AS embarque,
  r.payment_type,
  rp.amount,
  rp.currency,
  rp.payment_status,
  rp.paid_at,
  rp.reference      AS referencia_pago,
  rp.created_at
FROM public.referral_payments rp
JOIN  public.referrals   r ON r.id = rp.referral_id
LEFT JOIN public.shipments   s ON s.id = rp.shipment_id
LEFT JOIN public.accounts    a ON a.id = s.account_id;

REVOKE ALL  ON public.report_referrals FROM public, anon;
GRANT SELECT ON public.report_referrals TO authenticated;

-- ══════════════════════════════════════════════════════════════════════════════
-- 6. Actualizar list_team_members para incluir can_see_referrals
--    (can_approve_cost_sheets se agrega en 0060 junto con la tabla)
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
