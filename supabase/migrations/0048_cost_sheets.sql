-- 0048_cost_sheets.sql
-- M2: Hoja de costos por embarque.
--
-- cost_sheets     — cabecera (1 por embarque por tenant, estado draft|closed).
-- cost_sheet_lines — líneas de gasto operativo con seguimiento de pago.
--                   Tipos: expense (gasto normal), financial_cost (auto-calculado),
--                   referral (comisión a agente externo / referido).
--
-- Seguridad: todas las tablas exigen can_see_costs = true.
-- Portal del cliente: sin acceso (is_member excluye rol 'customer').
-- Lock: las líneas no se pueden modificar cuando la hoja está cerrada.

-- ══════════════════════════════════════════════════════════════════════════════
-- 1. Función de bloqueo de líneas cuando la hoja está cerrada
-- ══════════════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION private.check_cost_sheet_open()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_status text;
BEGIN
  SELECT status INTO v_status
  FROM public.cost_sheets
  WHERE id = COALESCE(NEW.cost_sheet_id, OLD.cost_sheet_id);

  IF v_status = 'closed' THEN
    RAISE EXCEPTION 'La hoja de costos está cerrada. Reábrela para editar sus líneas.';
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;

-- ══════════════════════════════════════════════════════════════════════════════
-- 2. cost_sheets — cabecera de la hoja de costos
-- ══════════════════════════════════════════════════════════════════════════════

CREATE TABLE public.cost_sheets (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid        NOT NULL REFERENCES public.tenants(id)   ON DELETE CASCADE,
  shipment_id  uuid        NOT NULL REFERENCES public.shipments(id) ON DELETE CASCADE,
  status       text        NOT NULL DEFAULT 'draft'
                           CHECK (status IN ('draft', 'closed')),
  closed_by    uuid        REFERENCES auth.users(id) ON DELETE SET NULL,
  closed_at    timestamptz,
  close_notes  text,
  created_by   uuid        NOT NULL DEFAULT auth.uid()
                           REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, shipment_id)
);

CREATE INDEX idx_cost_sheets_shipment  ON public.cost_sheets (shipment_id);
CREATE INDEX idx_cost_sheets_tenant    ON public.cost_sheets (tenant_id, status);

CREATE TRIGGER cost_sheets_audit
  AFTER INSERT OR UPDATE OR DELETE ON public.cost_sheets
  FOR EACH ROW EXECUTE FUNCTION private.log_change();
CREATE TRIGGER cost_sheets_updated
  BEFORE UPDATE ON public.cost_sheets
  FOR EACH ROW EXECUTE FUNCTION private.touch_updated_at();
CREATE TRIGGER cost_sheets_lock_tid
  BEFORE UPDATE ON public.cost_sheets
  FOR EACH ROW EXECUTE FUNCTION private.lock_tenant_id();

ALTER TABLE public.cost_sheets ENABLE ROW LEVEL SECURITY;

CREATE POLICY cs_sel ON public.cost_sheets FOR SELECT TO authenticated
  USING (
    private.is_member(tenant_id)
    AND (
      SELECT m.can_see_costs FROM public.memberships m
      WHERE m.tenant_id = cost_sheets.tenant_id AND m.user_id = auth.uid()
    ) = true
  );

CREATE POLICY cs_ins ON public.cost_sheets FOR INSERT TO authenticated
  WITH CHECK (
    private.has_role(tenant_id,
      ARRAY['owner','admin','manager','finance']::public.tenant_role[])
    AND (
      SELECT m.can_see_costs FROM public.memberships m
      WHERE m.tenant_id = cost_sheets.tenant_id AND m.user_id = auth.uid()
    ) = true
  );

CREATE POLICY cs_upd ON public.cost_sheets FOR UPDATE TO authenticated
  USING (
    private.has_role(tenant_id,
      ARRAY['owner','admin','manager','finance']::public.tenant_role[])
    AND (
      SELECT m.can_see_costs FROM public.memberships m
      WHERE m.tenant_id = cost_sheets.tenant_id AND m.user_id = auth.uid()
    ) = true
  )
  WITH CHECK (private.is_member(tenant_id));

CREATE POLICY cs_del ON public.cost_sheets FOR DELETE TO authenticated
  USING (
    private.has_role(tenant_id,
      ARRAY['owner','admin']::public.tenant_role[])
    AND (
      SELECT m.can_see_costs FROM public.memberships m
      WHERE m.tenant_id = cost_sheets.tenant_id AND m.user_id = auth.uid()
    ) = true
  );

-- ══════════════════════════════════════════════════════════════════════════════
-- 3. cost_sheet_lines — líneas de gasto operativo
-- ══════════════════════════════════════════════════════════════════════════════

CREATE TABLE public.cost_sheet_lines (
  id                 uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id          uuid         NOT NULL REFERENCES public.tenants(id)      ON DELETE CASCADE,
  cost_sheet_id      uuid         NOT NULL REFERENCES public.cost_sheets(id)  ON DELETE CASCADE,
  line_type          text         NOT NULL DEFAULT 'expense'
                                  CHECK (line_type IN ('expense','financial_cost','referral')),
  charge_type_code   text         REFERENCES public.charge_types(code) ON DELETE RESTRICT,
  description        text         NOT NULL CHECK (char_length(description) > 0),
  vendor_account_id  uuid         REFERENCES public.accounts(id) ON DELETE RESTRICT,
  vendor_invoice_ref text,
  qty                numeric(10,4) NOT NULL DEFAULT 1 CHECK (qty > 0),
  unit_cost          numeric(14,2) NOT NULL CHECK (unit_cost >= 0),
  currency           char(3)      NOT NULL CHECK (currency IN ('USD','DOP')),
  expense_date       date,
  payment_status     text         NOT NULL DEFAULT 'pending'
                                  CHECK (payment_status IN ('pending','paid')),
  paid_at            date,
  paid_ref           text,
  rule_ref           text,  -- clave de la regla que generó esta línea (ej. 'pct_facturacion')
  notes              text,
  sort_order         integer      NOT NULL DEFAULT 0,
  created_by         uuid         NOT NULL DEFAULT auth.uid()
                                  REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at         timestamptz  NOT NULL DEFAULT now()
);

CREATE INDEX idx_csl_sheet     ON public.cost_sheet_lines (cost_sheet_id, sort_order);
CREATE INDEX idx_csl_tenant    ON public.cost_sheet_lines (tenant_id);
CREATE INDEX idx_csl_vendor    ON public.cost_sheet_lines (vendor_account_id)
  WHERE vendor_account_id IS NOT NULL;

CREATE TRIGGER csl_audit
  AFTER INSERT OR UPDATE OR DELETE ON public.cost_sheet_lines
  FOR EACH ROW EXECUTE FUNCTION private.log_change();
CREATE TRIGGER csl_lock_tid
  BEFORE UPDATE ON public.cost_sheet_lines
  FOR EACH ROW EXECUTE FUNCTION private.lock_tenant_id();

-- Bloquea modificaciones cuando la hoja está cerrada
CREATE TRIGGER csl_check_open
  BEFORE INSERT OR UPDATE OR DELETE ON public.cost_sheet_lines
  FOR EACH ROW EXECUTE FUNCTION private.check_cost_sheet_open();

ALTER TABLE public.cost_sheet_lines ENABLE ROW LEVEL SECURITY;

CREATE POLICY csl_sel ON public.cost_sheet_lines FOR SELECT TO authenticated
  USING (
    private.is_member(tenant_id)
    AND (
      SELECT m.can_see_costs FROM public.memberships m
      WHERE m.tenant_id = cost_sheet_lines.tenant_id AND m.user_id = auth.uid()
    ) = true
  );

CREATE POLICY csl_ins ON public.cost_sheet_lines FOR INSERT TO authenticated
  WITH CHECK (
    private.has_role(tenant_id,
      ARRAY['owner','admin','manager','finance']::public.tenant_role[])
    AND (
      SELECT m.can_see_costs FROM public.memberships m
      WHERE m.tenant_id = cost_sheet_lines.tenant_id AND m.user_id = auth.uid()
    ) = true
  );

CREATE POLICY csl_upd ON public.cost_sheet_lines FOR UPDATE TO authenticated
  USING (
    private.has_role(tenant_id,
      ARRAY['owner','admin','manager','finance']::public.tenant_role[])
    AND (
      SELECT m.can_see_costs FROM public.memberships m
      WHERE m.tenant_id = cost_sheet_lines.tenant_id AND m.user_id = auth.uid()
    ) = true
  )
  WITH CHECK (private.is_member(tenant_id));

CREATE POLICY csl_del ON public.cost_sheet_lines FOR DELETE TO authenticated
  USING (
    private.has_role(tenant_id,
      ARRAY['owner','admin','manager','finance']::public.tenant_role[])
    AND (
      SELECT m.can_see_costs FROM public.memberships m
      WHERE m.tenant_id = cost_sheet_lines.tenant_id AND m.user_id = auth.uid()
    ) = true
  );
