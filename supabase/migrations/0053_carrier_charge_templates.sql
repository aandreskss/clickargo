-- 0053_carrier_charge_templates.sql
-- M3: Plantillas de cargos de naviera/aerolínea por empresa.
-- Cada empresa configura qué cargos espera de cada carrier por tipo de operación.
-- Al crear la hoja de costos, el sistema puede sugerir estas líneas.
--
-- Tablas:
--   1. carrier_charge_templates       — cabecera: empresa + carrier + operación
--   2. carrier_charge_template_lines  — líneas de cargo de la plantilla

-- ══════════════════════════════════════════════════════════════════════════════
-- 1. carrier_charge_templates
--    carrier_id NULL = aplica para cualquier naviera (plantilla genérica por operación)
--    operation: 'importacion' | 'exportacion' | 'transbordo' | 'general'
-- ══════════════════════════════════════════════════════════════════════════════

CREATE TABLE public.carrier_charge_templates (
  id          uuid    PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid    NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  carrier_id  uuid    REFERENCES public.accounts(id) ON DELETE SET NULL,
  operation   text    NOT NULL
              CHECK (operation IN ('importacion','exportacion','transbordo','general')),
  name        text    NOT NULL,
  active      boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX cct_tenant_idx    ON public.carrier_charge_templates (tenant_id, active);
CREATE INDEX cct_carrier_idx   ON public.carrier_charge_templates (tenant_id, carrier_id)
  WHERE carrier_id IS NOT NULL;

CREATE TRIGGER cct_audit
  AFTER INSERT OR UPDATE OR DELETE ON public.carrier_charge_templates
  FOR EACH ROW EXECUTE FUNCTION private.log_change();

CREATE TRIGGER cct_updated
  BEFORE UPDATE ON public.carrier_charge_templates
  FOR EACH ROW EXECUTE FUNCTION private.touch_updated_at();

CREATE TRIGGER cct_lock_tid
  BEFORE UPDATE ON public.carrier_charge_templates
  FOR EACH ROW EXECUTE FUNCTION private.lock_tenant_id();

ALTER TABLE public.carrier_charge_templates ENABLE ROW LEVEL SECURITY;

CREATE POLICY cct_sel ON public.carrier_charge_templates FOR SELECT TO authenticated
  USING (private.is_member(tenant_id));

CREATE POLICY cct_ins ON public.carrier_charge_templates FOR INSERT TO authenticated
  WITH CHECK (private.has_role(tenant_id,
    ARRAY['owner','admin','manager']::public.tenant_role[]));

CREATE POLICY cct_upd ON public.carrier_charge_templates FOR UPDATE TO authenticated
  USING  (private.has_role(tenant_id,
    ARRAY['owner','admin','manager']::public.tenant_role[]))
  WITH CHECK (private.is_member(tenant_id));

CREATE POLICY cct_del ON public.carrier_charge_templates FOR DELETE TO authenticated
  USING (private.has_role(tenant_id,
    ARRAY['owner','admin']::public.tenant_role[]));

REVOKE ALL ON TABLE public.carrier_charge_templates FROM anon;

-- ══════════════════════════════════════════════════════════════════════════════
-- 2. carrier_charge_template_lines
--    unit_price NULL = precio por definir (placeholder)
--    sort_order: orden de aparición en la hoja de costos
-- ══════════════════════════════════════════════════════════════════════════════

CREATE TABLE public.carrier_charge_template_lines (
  id           uuid    PRIMARY KEY DEFAULT gen_random_uuid(),
  template_id  uuid    NOT NULL REFERENCES public.carrier_charge_templates(id) ON DELETE CASCADE,
  tenant_id    uuid    NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  description  text    NOT NULL,
  currency     char(3) NOT NULL DEFAULT 'USD'
               CHECK (currency IN ('USD','DOP')),
  unit_price   numeric(14,2) CHECK (unit_price IS NULL OR unit_price >= 0),
  quantity     numeric(10,3) NOT NULL DEFAULT 1 CHECK (quantity > 0),
  sort_order   integer NOT NULL DEFAULT 0,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX cctl_template_idx ON public.carrier_charge_template_lines (template_id, sort_order);
CREATE INDEX cctl_tenant_idx   ON public.carrier_charge_template_lines (tenant_id);

CREATE TRIGGER cctl_audit
  AFTER INSERT OR UPDATE OR DELETE ON public.carrier_charge_template_lines
  FOR EACH ROW EXECUTE FUNCTION private.log_change();

CREATE TRIGGER cctl_lock_tid
  BEFORE UPDATE ON public.carrier_charge_template_lines
  FOR EACH ROW EXECUTE FUNCTION private.lock_tenant_id();

ALTER TABLE public.carrier_charge_template_lines ENABLE ROW LEVEL SECURITY;

CREATE POLICY cctl_sel ON public.carrier_charge_template_lines FOR SELECT TO authenticated
  USING (private.is_member(tenant_id));

CREATE POLICY cctl_ins ON public.carrier_charge_template_lines FOR INSERT TO authenticated
  WITH CHECK (private.has_role(tenant_id,
    ARRAY['owner','admin','manager']::public.tenant_role[]));

CREATE POLICY cctl_upd ON public.carrier_charge_template_lines FOR UPDATE TO authenticated
  USING  (private.has_role(tenant_id,
    ARRAY['owner','admin','manager']::public.tenant_role[]))
  WITH CHECK (private.is_member(tenant_id));

CREATE POLICY cctl_del ON public.carrier_charge_template_lines FOR DELETE TO authenticated
  USING (private.has_role(tenant_id,
    ARRAY['owner','admin','manager']::public.tenant_role[]));

REVOKE ALL ON TABLE public.carrier_charge_template_lines FROM anon;
