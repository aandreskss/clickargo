-- 0064_import_charge_lines.sql
-- El respaldo de Linbis ahora trae los cargos de cotizaciones y embarques.
-- Se registran en lotes propios para que "Deshacer todo" también los borre:
--   quote_lines       (venta) + quote_line_costs      (costo total de la línea)
--   shipment_charges  (venta) + shipment_charge_costs (costo por unidad)
-- Los costos se borran en cascada con su línea.

ALTER TABLE public.import_batches DROP CONSTRAINT IF EXISTS import_batches_entity_check;
ALTER TABLE public.import_batches
  ADD CONSTRAINT import_batches_entity_check
  CHECK (entity IN ('accounts', 'masters', 'quotes', 'shipments', 'quote_lines', 'shipment_charges'));

CREATE OR REPLACE FUNCTION public.revert_import_batch(_batch_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_batch  public.import_batches%ROWTYPE;
  v_entity text;
BEGIN
  SELECT * INTO v_batch FROM public.import_batches WHERE id = _batch_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'batch not found';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.memberships
    WHERE tenant_id = v_batch.tenant_id
      AND user_id   = auth.uid()
      AND is_active = true
      AND role      IN ('owner', 'admin')
  ) THEN
    RAISE EXCEPTION 'unauthorized';
  END IF;

  IF v_batch.status <> 'imported' THEN
    RAISE EXCEPTION 'batch not in imported state';
  END IF;

  v_entity := v_batch.entity;

  IF v_entity = 'accounts' THEN
    DELETE FROM public.accounts WHERE tenant_id = v_batch.tenant_id
      AND id IN (SELECT created_record_id FROM public.import_rows WHERE batch_id = _batch_id AND status = 'ok');
  ELSIF v_entity = 'masters' THEN
    DELETE FROM public.masters WHERE tenant_id = v_batch.tenant_id
      AND id IN (SELECT created_record_id FROM public.import_rows WHERE batch_id = _batch_id AND status = 'ok');
  ELSIF v_entity = 'quotes' THEN
    DELETE FROM public.quotes WHERE tenant_id = v_batch.tenant_id
      AND id IN (SELECT created_record_id FROM public.import_rows WHERE batch_id = _batch_id AND status = 'ok');
  ELSIF v_entity = 'shipments' THEN
    DELETE FROM public.shipments WHERE tenant_id = v_batch.tenant_id
      AND id IN (SELECT created_record_id FROM public.import_rows WHERE batch_id = _batch_id AND status = 'ok');
  ELSIF v_entity = 'quote_lines' THEN
    DELETE FROM public.quote_lines WHERE tenant_id = v_batch.tenant_id
      AND id IN (SELECT created_record_id FROM public.import_rows WHERE batch_id = _batch_id AND status = 'ok');
  ELSIF v_entity = 'shipment_charges' THEN
    -- Un cargo ya incluido en una prefactura no se borra (trigger sc_lock_invoiced lo impide)
    DELETE FROM public.shipment_charges WHERE tenant_id = v_batch.tenant_id
      AND id IN (SELECT created_record_id FROM public.import_rows WHERE batch_id = _batch_id AND status = 'ok');
  END IF;

  UPDATE public.import_batches SET status = 'reverted' WHERE id = _batch_id;

  PERFORM private.log_security_event(
    v_batch.tenant_id,
    'import_reverted',
    jsonb_build_object('batch_id', _batch_id, 'entity', v_entity, 'created_by', v_batch.created_by)
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.revert_import_batch(uuid) FROM public, anon;
GRANT  EXECUTE ON FUNCTION public.revert_import_batch(uuid) TO authenticated;

-- Orden inverso: primero las líneas, luego sus padres
CREATE OR REPLACE FUNCTION public.revert_import_group(_group_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_batch_id uuid;
BEGIN
  FOR v_batch_id IN
    SELECT id FROM public.import_batches
    WHERE group_id = _group_id AND status = 'imported'
    ORDER BY CASE entity
      WHEN 'shipment_charges' THEN 1 WHEN 'quote_lines' THEN 2
      WHEN 'shipments' THEN 3 WHEN 'quotes' THEN 4 WHEN 'masters' THEN 5 ELSE 6 END
  LOOP
    PERFORM public.revert_import_batch(v_batch_id);
  END LOOP;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.revert_import_group(uuid) FROM public, anon;
GRANT  EXECUTE ON FUNCTION public.revert_import_group(uuid) TO authenticated;
