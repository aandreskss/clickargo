-- 0050_financial_commission_config.sql
-- M2: Configuración de costos financieros y comisiones por empresa.
--
-- tenant_financial_config — reglas financieras configurables por empresa:
--   'pct_facturacion'      % sobre la venta total (Box To Go: 3%)
--   'impuesto_bancario'    % sobre el monto pagado al proveedor principal
--                          (paquete DO: 0.15%; configurable para corregir
--                          el error histórico del 0.12% en hojas anteriores)
--   'fee_bancario_fijo'    monto fijo por transacción bancaria (varía por destino)
--   'fee_internacional'    monto fijo por transferencia internacional (Box To Go: $65)
--   'comision_referido'    % de ganancia para referidos externos por defecto
--                          (Box To Go: 40–50%; prerrellena al agregar línea de tipo 'referral')
--
-- vendor_commission_config — comisión por vendedor interno (empleado), por empresa.
--   Reemplaza memberships.commission_rate para casos con tipo/momento configurables.
--   Fallback: si no hay fila aquí, se usa memberships.commission_rate.
--
-- Empresa nueva: sin filas en ninguna de las dos tablas hasta que lo configure.

-- ══════════════════════════════════════════════════════════════════════════════
-- 1. tenant_financial_config
-- ══════════════════════════════════════════════════════════════════════════════

CREATE TABLE public.tenant_financial_config (
  id              uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid         NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  rule_key        text         NOT NULL CHECK (rule_key IN (
                                 'pct_facturacion',
                                 'impuesto_bancario',
                                 'fee_bancario_fijo',
                                 'fee_internacional',
                                 'comision_referido'
                               )),
  enabled         boolean      NOT NULL DEFAULT false,
  rate            numeric(8,4),         -- para porcentajes (en %; 3.0 = 3%)
  fixed_amount    numeric(14,2),        -- para fees fijos
  currency        char(3)      CHECK (currency IN ('USD','DOP')),  -- solo para fees fijos
  label           text         NOT NULL DEFAULT '',
  updated_at      timestamptz  NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, rule_key)
);

CREATE INDEX idx_tfc_tenant ON public.tenant_financial_config (tenant_id);

CREATE TRIGGER tfc_audit
  AFTER INSERT OR UPDATE OR DELETE ON public.tenant_financial_config
  FOR EACH ROW EXECUTE FUNCTION private.log_change();
CREATE TRIGGER tfc_updated
  BEFORE UPDATE ON public.tenant_financial_config
  FOR EACH ROW EXECUTE FUNCTION private.touch_updated_at();
CREATE TRIGGER tfc_lock_tid
  BEFORE UPDATE ON public.tenant_financial_config
  FOR EACH ROW EXECUTE FUNCTION private.lock_tenant_id();

ALTER TABLE public.tenant_financial_config ENABLE ROW LEVEL SECURITY;

CREATE POLICY tfc_sel ON public.tenant_financial_config FOR SELECT TO authenticated
  USING (private.is_member(tenant_id));

CREATE POLICY tfc_ins ON public.tenant_financial_config FOR INSERT TO authenticated
  WITH CHECK (private.has_role(tenant_id,
    ARRAY['owner','admin']::public.tenant_role[]));

CREATE POLICY tfc_upd ON public.tenant_financial_config FOR UPDATE TO authenticated
  USING  (private.has_role(tenant_id,
    ARRAY['owner','admin']::public.tenant_role[]))
  WITH CHECK (private.is_member(tenant_id));

CREATE POLICY tfc_del ON public.tenant_financial_config FOR DELETE TO authenticated
  USING (private.has_role(tenant_id,
    ARRAY['owner','admin']::public.tenant_role[]));

-- ══════════════════════════════════════════════════════════════════════════════
-- 2. vendor_commission_config — comisión por vendedor interno
-- ══════════════════════════════════════════════════════════════════════════════

CREATE TABLE public.vendor_commission_config (
  id               uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        uuid         NOT NULL REFERENCES public.tenants(id)    ON DELETE CASCADE,
  membership_id    uuid         NOT NULL REFERENCES public.memberships(id) ON DELETE CASCADE,
  commission_type  text         NOT NULL DEFAULT 'pct_profit'
                                CHECK (commission_type IN ('pct_profit','pct_venta','fixed')),
  rate             numeric(8,4) NOT NULL DEFAULT 0 CHECK (rate >= 0),
  currency         char(3)      CHECK (currency IN ('USD','DOP')),  -- solo para tipo 'fixed'
  trigger_event    text         NOT NULL DEFAULT 'on_close'
                                CHECK (trigger_event IN ('on_close','on_invoice','on_collect')),
  created_at       timestamptz  NOT NULL DEFAULT now(),
  updated_at       timestamptz  NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, membership_id)
);

CREATE INDEX idx_vcc_tenant     ON public.vendor_commission_config (tenant_id);
CREATE INDEX idx_vcc_membership ON public.vendor_commission_config (membership_id);

CREATE TRIGGER vcc_audit
  AFTER INSERT OR UPDATE OR DELETE ON public.vendor_commission_config
  FOR EACH ROW EXECUTE FUNCTION private.log_change();
CREATE TRIGGER vcc_updated
  BEFORE UPDATE ON public.vendor_commission_config
  FOR EACH ROW EXECUTE FUNCTION private.touch_updated_at();
CREATE TRIGGER vcc_lock_tid
  BEFORE UPDATE ON public.vendor_commission_config
  FOR EACH ROW EXECUTE FUNCTION private.lock_tenant_id();

ALTER TABLE public.vendor_commission_config ENABLE ROW LEVEL SECURITY;

CREATE POLICY vcc_sel ON public.vendor_commission_config FOR SELECT TO authenticated
  USING (private.is_member(tenant_id));

CREATE POLICY vcc_ins ON public.vendor_commission_config FOR INSERT TO authenticated
  WITH CHECK (private.has_role(tenant_id,
    ARRAY['owner','admin']::public.tenant_role[]));

CREATE POLICY vcc_upd ON public.vendor_commission_config FOR UPDATE TO authenticated
  USING  (private.has_role(tenant_id,
    ARRAY['owner','admin']::public.tenant_role[]))
  WITH CHECK (private.is_member(tenant_id));

CREATE POLICY vcc_del ON public.vendor_commission_config FOR DELETE TO authenticated
  USING (private.has_role(tenant_id,
    ARRAY['owner','admin']::public.tenant_role[]));
