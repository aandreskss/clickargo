-- 0058_n1_vendors.sql
-- N1: Vendedores, vendor_id en cotizaciones/embarques, config comercial.
--
-- vendors        — fichas de vendedor (interno/externo; membership_id NULL si sin usuario).
-- tenant_commercial_config — config de aprobación de hojas de costos.
-- vendor_type en memberships para los vendedores con acceso a la app.
-- vendor_id en quotes y shipments (FK nullable).

-- ══════════════════════════════════════════════════════════════════════════════
-- 1. vendor_type en memberships
-- ══════════════════════════════════════════════════════════════════════════════

ALTER TABLE public.memberships
  ADD COLUMN IF NOT EXISTS vendor_type text NOT NULL DEFAULT 'internal'
  CHECK (vendor_type IN ('internal','external'));

-- ══════════════════════════════════════════════════════════════════════════════
-- 2. Tabla vendors
-- ══════════════════════════════════════════════════════════════════════════════

CREATE TABLE public.vendors (
  id                        uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id                 uuid          NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  name                      text          NOT NULL CHECK (char_length(name) > 0),
  contact_name              text,
  contact_email             text,
  contact_phone             text,
  vendor_type               text          NOT NULL DEFAULT 'external'
                                          CHECK (vendor_type IN ('internal','external')),
  membership_id             uuid          REFERENCES public.memberships(id) ON DELETE SET NULL,
  commission_rate           numeric(5,2)  NOT NULL DEFAULT 0
                                          CHECK (commission_rate BETWEEN 0 AND 100),
  admin_charge_rate_override numeric(8,4), -- NULL = usa tasa global de tenant_financial_config
  active                    boolean       NOT NULL DEFAULT true,
  notes                     text,
  created_at                timestamptz   NOT NULL DEFAULT now(),
  updated_at                timestamptz   NOT NULL DEFAULT now()
);

CREATE INDEX idx_vendors_tenant ON public.vendors (tenant_id, active);
CREATE INDEX idx_vendors_membership ON public.vendors (membership_id)
  WHERE membership_id IS NOT NULL;

CREATE TRIGGER vendors_audit
  AFTER INSERT OR UPDATE OR DELETE ON public.vendors
  FOR EACH ROW EXECUTE FUNCTION private.log_change();
CREATE TRIGGER vendors_updated
  BEFORE UPDATE ON public.vendors
  FOR EACH ROW EXECUTE FUNCTION private.touch_updated_at();
CREATE TRIGGER vendors_lock_tid
  BEFORE UPDATE ON public.vendors
  FOR EACH ROW EXECUTE FUNCTION private.lock_tenant_id();

ALTER TABLE public.vendors ENABLE ROW LEVEL SECURITY;

CREATE POLICY vendors_sel ON public.vendors FOR SELECT TO authenticated
  USING (private.is_member(tenant_id));

CREATE POLICY vendors_ins ON public.vendors FOR INSERT TO authenticated
  WITH CHECK (private.has_role(tenant_id,
    ARRAY['owner','admin','manager']::public.tenant_role[]));

CREATE POLICY vendors_upd ON public.vendors FOR UPDATE TO authenticated
  USING (private.has_role(tenant_id,
    ARRAY['owner','admin','manager']::public.tenant_role[]))
  WITH CHECK (private.is_member(tenant_id));

CREATE POLICY vendors_del ON public.vendors FOR DELETE TO authenticated
  USING (private.has_role(tenant_id,
    ARRAY['owner','admin']::public.tenant_role[]));

-- ══════════════════════════════════════════════════════════════════════════════
-- 3. vendor_id FK en quotes y shipments (nullable; ON DELETE SET NULL)
-- ══════════════════════════════════════════════════════════════════════════════

ALTER TABLE public.quotes
  ADD COLUMN IF NOT EXISTS vendor_id uuid REFERENCES public.vendors(id) ON DELETE SET NULL;

ALTER TABLE public.shipments
  ADD COLUMN IF NOT EXISTS vendor_id uuid REFERENCES public.vendors(id) ON DELETE SET NULL;

CREATE INDEX idx_quotes_vendor ON public.quotes (vendor_id)
  WHERE vendor_id IS NOT NULL;
CREATE INDEX idx_shipments_vendor ON public.shipments (vendor_id)
  WHERE vendor_id IS NOT NULL;

-- ══════════════════════════════════════════════════════════════════════════════
-- 4. tenant_commercial_config — config de aprobación (1:1 con tenants)
-- ══════════════════════════════════════════════════════════════════════════════

CREATE TABLE public.tenant_commercial_config (
  tenant_id                     uuid        PRIMARY KEY REFERENCES public.tenants(id) ON DELETE CASCADE,
  allow_self_approval           boolean     NOT NULL DEFAULT false,
  require_closed_before_invoice boolean     NOT NULL DEFAULT false,
  updated_at                    timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER tcc_updated
  BEFORE UPDATE ON public.tenant_commercial_config
  FOR EACH ROW EXECUTE FUNCTION private.touch_updated_at();

ALTER TABLE public.tenant_commercial_config ENABLE ROW LEVEL SECURITY;

CREATE POLICY tcc_sel ON public.tenant_commercial_config FOR SELECT TO authenticated
  USING (private.is_member(tenant_id));

CREATE POLICY tcc_ins ON public.tenant_commercial_config FOR INSERT TO authenticated
  WITH CHECK (private.has_role(tenant_id,
    ARRAY['owner','admin']::public.tenant_role[]));

CREATE POLICY tcc_upd ON public.tenant_commercial_config FOR UPDATE TO authenticated
  USING (private.has_role(tenant_id,
    ARRAY['owner','admin']::public.tenant_role[]))
  WITH CHECK (private.is_member(tenant_id));
