-- 0054_warehouses_v2.sql
-- M3: Almacenes V2 — campos operativos adicionales, requisitos documentales
-- y autorizaciones de cliente para sobrecargo.
--
-- Cambios:
--   1. ALTER warehouses: 7 columnas nuevas (min_days, advance_months,
--      max_weight_ton, notice_hours, surcharge_pct, surcharge_requires_auth,
--      block_on_pending_invoice)
--   2. CREATE TABLE warehouse_document_requirements
--   3. CREATE TABLE warehouse_client_authorizations

-- ══════════════════════════════════════════════════════════════════════════════
-- 1. Extender warehouses con campos operativos
-- ══════════════════════════════════════════════════════════════════════════════

ALTER TABLE public.warehouses
  ADD COLUMN IF NOT EXISTS min_days                 integer      NOT NULL DEFAULT 0
    CHECK (min_days >= 0),
  ADD COLUMN IF NOT EXISTS advance_months           integer      NOT NULL DEFAULT 0
    CHECK (advance_months >= 0),
  ADD COLUMN IF NOT EXISTS max_weight_ton           numeric(10,2)
    CHECK (max_weight_ton IS NULL OR max_weight_ton > 0),
  ADD COLUMN IF NOT EXISTS notice_hours             integer      NOT NULL DEFAULT 0
    CHECK (notice_hours >= 0),
  ADD COLUMN IF NOT EXISTS surcharge_pct            numeric(6,4) NOT NULL DEFAULT 0
    CHECK (surcharge_pct >= 0),
  ADD COLUMN IF NOT EXISTS surcharge_requires_auth  boolean      NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS block_on_pending_invoice boolean      NOT NULL DEFAULT false;

COMMENT ON COLUMN public.warehouses.min_days IS
  'Estancia mínima en días antes de poder retirar mercancía.';
COMMENT ON COLUMN public.warehouses.advance_months IS
  'Con cuántos meses de anticipación se puede reservar espacio.';
COMMENT ON COLUMN public.warehouses.max_weight_ton IS
  'Límite de peso en toneladas métricas. NULL = sin límite.';
COMMENT ON COLUMN public.warehouses.notice_hours IS
  'Horas de aviso previo requeridas para retirar mercancía.';
COMMENT ON COLUMN public.warehouses.surcharge_pct IS
  'Sobrecargo porcentual aplicable (ej: 0.20 = 20%). Requiere autorización si surcharge_requires_auth=true.';
COMMENT ON COLUMN public.warehouses.surcharge_requires_auth IS
  'Si true, el sobrecargo solo aplica cuando el cliente tiene una autorización vigente en warehouse_client_authorizations.';
COMMENT ON COLUMN public.warehouses.block_on_pending_invoice IS
  'Bloquea la entrega de mercancía cuando el cliente tiene facturas pendientes de pago.';

-- ══════════════════════════════════════════════════════════════════════════════
-- 2. warehouse_document_requirements
--    Lista de tipos de documento que el almacén exige antes de entregar la mercancía.
-- ══════════════════════════════════════════════════════════════════════════════

CREATE TABLE public.warehouse_document_requirements (
  id              uuid    PRIMARY KEY DEFAULT gen_random_uuid(),
  warehouse_id    uuid    NOT NULL REFERENCES public.warehouses(id) ON DELETE CASCADE,
  tenant_id       uuid    NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  document_kind   text    NOT NULL,  -- libre: 'bl', 'declaracion', 'poder', etc.
  required        boolean NOT NULL DEFAULT true,
  notes           text,
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX wdr_warehouse_idx ON public.warehouse_document_requirements (warehouse_id);
CREATE INDEX wdr_tenant_idx    ON public.warehouse_document_requirements (tenant_id);

CREATE TRIGGER wdr_audit
  AFTER INSERT OR UPDATE OR DELETE ON public.warehouse_document_requirements
  FOR EACH ROW EXECUTE FUNCTION private.log_change();

CREATE TRIGGER wdr_lock_tid
  BEFORE UPDATE ON public.warehouse_document_requirements
  FOR EACH ROW EXECUTE FUNCTION private.lock_tenant_id();

ALTER TABLE public.warehouse_document_requirements ENABLE ROW LEVEL SECURITY;

CREATE POLICY wdr_sel ON public.warehouse_document_requirements FOR SELECT TO authenticated
  USING (private.is_member(tenant_id));

CREATE POLICY wdr_ins ON public.warehouse_document_requirements FOR INSERT TO authenticated
  WITH CHECK (private.has_role(tenant_id,
    ARRAY['owner','admin','manager']::public.tenant_role[]));

CREATE POLICY wdr_upd ON public.warehouse_document_requirements FOR UPDATE TO authenticated
  USING  (private.has_role(tenant_id,
    ARRAY['owner','admin','manager']::public.tenant_role[]))
  WITH CHECK (private.is_member(tenant_id));

CREATE POLICY wdr_del ON public.warehouse_document_requirements FOR DELETE TO authenticated
  USING (private.has_role(tenant_id,
    ARRAY['owner','admin','manager']::public.tenant_role[]));

REVOKE ALL ON TABLE public.warehouse_document_requirements FROM anon;

-- ══════════════════════════════════════════════════════════════════════════════
-- 3. warehouse_client_authorizations
--    Clientes autorizados por la empresa para recibir el sobrecargo.
--    UNIQUE(warehouse_id, account_id) — un cliente, una autorización por almacén.
-- ══════════════════════════════════════════════════════════════════════════════

CREATE TABLE public.warehouse_client_authorizations (
  id                          uuid    PRIMARY KEY DEFAULT gen_random_uuid(),
  warehouse_id                uuid    NOT NULL REFERENCES public.warehouses(id) ON DELETE CASCADE,
  tenant_id                   uuid    NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  account_id                  uuid    NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  authorized_by_membership_id uuid    REFERENCES public.memberships(id) ON DELETE SET NULL,
  authorized_at               timestamptz NOT NULL DEFAULT now(),
  valid_until                 date,
  notes                       text,
  UNIQUE (warehouse_id, account_id)
);

CREATE INDEX wca_warehouse_idx ON public.warehouse_client_authorizations (warehouse_id);
CREATE INDEX wca_tenant_idx    ON public.warehouse_client_authorizations (tenant_id);
CREATE INDEX wca_account_idx   ON public.warehouse_client_authorizations (account_id);

CREATE TRIGGER wca_audit
  AFTER INSERT OR UPDATE OR DELETE ON public.warehouse_client_authorizations
  FOR EACH ROW EXECUTE FUNCTION private.log_change();

CREATE TRIGGER wca_lock_tid
  BEFORE UPDATE ON public.warehouse_client_authorizations
  FOR EACH ROW EXECUTE FUNCTION private.lock_tenant_id();

ALTER TABLE public.warehouse_client_authorizations ENABLE ROW LEVEL SECURITY;

CREATE POLICY wca_sel ON public.warehouse_client_authorizations FOR SELECT TO authenticated
  USING (private.is_member(tenant_id));

CREATE POLICY wca_ins ON public.warehouse_client_authorizations FOR INSERT TO authenticated
  WITH CHECK (private.has_role(tenant_id,
    ARRAY['owner','admin']::public.tenant_role[]));

CREATE POLICY wca_upd ON public.warehouse_client_authorizations FOR UPDATE TO authenticated
  USING  (private.has_role(tenant_id,
    ARRAY['owner','admin']::public.tenant_role[]))
  WITH CHECK (private.is_member(tenant_id));

CREATE POLICY wca_del ON public.warehouse_client_authorizations FOR DELETE TO authenticated
  USING (private.has_role(tenant_id,
    ARRAY['owner','admin']::public.tenant_role[]));

REVOKE ALL ON TABLE public.warehouse_client_authorizations FROM anon;
