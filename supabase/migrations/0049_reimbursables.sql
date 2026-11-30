-- 0049_reimbursables.sql
-- M2: Reembolsables por embarque.
--
-- shipment_reimbursables — depósitos recibidos del cliente y pagos hechos
--   en su nombre (impuestos de aduana, puerto, naviera).
--
-- REGLA CONTABLE:
--   - 'deposit_received': dinero que el cliente entregó por anticipado.
--   - 'payment_on_behalf': pago hecho por Box To Go en nombre del cliente.
--   - Saldo = SUM(deposit_received) − SUM(payment_on_behalf).
--   - Si saldo < 0 → el cliente le debe a la empresa → alerta en la UI.
--   - Los reembolsables NO forman parte de venta, costo ni ganancia.
--   - Solo los fees de transferencia de esos pagos son costo de la empresa
--     (van como líneas 'expense' en cost_sheet_lines).
--
-- Seguridad: exige can_see_costs = true (mismo patrón que cost_sheet_lines).

CREATE TABLE public.shipment_reimbursables (
  id                 uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id          uuid         NOT NULL REFERENCES public.tenants(id)      ON DELETE CASCADE,
  shipment_id        uuid         NOT NULL REFERENCES public.shipments(id)    ON DELETE CASCADE,
  reimbursable_type  text         NOT NULL
                                  CHECK (reimbursable_type IN ('deposit_received','payment_on_behalf')),
  description        text         NOT NULL CHECK (char_length(description) > 0),
  vendor_account_id  uuid         REFERENCES public.accounts(id) ON DELETE RESTRICT,
  amount             numeric(14,2) NOT NULL CHECK (amount > 0),
  currency           char(3)      NOT NULL CHECK (currency IN ('USD','DOP')),
  expense_date       date,
  notes              text,
  sort_order         integer      NOT NULL DEFAULT 0,
  created_by         uuid         NOT NULL DEFAULT auth.uid()
                                  REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at         timestamptz  NOT NULL DEFAULT now()
);

CREATE INDEX idx_sr_shipment ON public.shipment_reimbursables (shipment_id);
CREATE INDEX idx_sr_tenant   ON public.shipment_reimbursables (tenant_id);

CREATE TRIGGER sr_audit
  AFTER INSERT OR UPDATE OR DELETE ON public.shipment_reimbursables
  FOR EACH ROW EXECUTE FUNCTION private.log_change();
CREATE TRIGGER sr_lock_tid
  BEFORE UPDATE ON public.shipment_reimbursables
  FOR EACH ROW EXECUTE FUNCTION private.lock_tenant_id();

ALTER TABLE public.shipment_reimbursables ENABLE ROW LEVEL SECURITY;

CREATE POLICY sr_sel ON public.shipment_reimbursables FOR SELECT TO authenticated
  USING (
    private.is_member(tenant_id)
    AND (
      SELECT m.can_see_costs FROM public.memberships m
      WHERE m.tenant_id = shipment_reimbursables.tenant_id AND m.user_id = auth.uid()
    ) = true
  );

CREATE POLICY sr_ins ON public.shipment_reimbursables FOR INSERT TO authenticated
  WITH CHECK (
    private.has_role(tenant_id,
      ARRAY['owner','admin','manager','finance']::public.tenant_role[])
    AND (
      SELECT m.can_see_costs FROM public.memberships m
      WHERE m.tenant_id = shipment_reimbursables.tenant_id AND m.user_id = auth.uid()
    ) = true
  );

CREATE POLICY sr_upd ON public.shipment_reimbursables FOR UPDATE TO authenticated
  USING (
    private.has_role(tenant_id,
      ARRAY['owner','admin','manager','finance']::public.tenant_role[])
    AND (
      SELECT m.can_see_costs FROM public.memberships m
      WHERE m.tenant_id = shipment_reimbursables.tenant_id AND m.user_id = auth.uid()
    ) = true
  )
  WITH CHECK (private.is_member(tenant_id));

CREATE POLICY sr_del ON public.shipment_reimbursables FOR DELETE TO authenticated
  USING (
    private.has_role(tenant_id,
      ARRAY['owner','admin','manager','finance']::public.tenant_role[])
    AND (
      SELECT m.can_see_costs FROM public.memberships m
      WHERE m.tenant_id = shipment_reimbursables.tenant_id AND m.user_id = auth.uid()
    ) = true
  );
