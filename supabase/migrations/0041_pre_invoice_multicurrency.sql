-- 0041_pre_invoice_multicurrency.sql
-- Prefactura multi-moneda: totales por moneda almacenados en JSONB.
-- Formato: [{"currency":"USD","subtotal":1000,"tax_total":180,"total":1180}, ...]
-- create_pre_invoice ahora rechaza clientes mezclados y totaliza por moneda.

ALTER TABLE public.pre_invoices
  ADD COLUMN totals_by_currency jsonb NOT NULL DEFAULT '[]'::jsonb;

-- Backfill: registros existentes → array con su moneda existente
UPDATE public.pre_invoices
SET totals_by_currency = jsonb_build_array(jsonb_build_object(
  'currency',  currency,
  'subtotal',  subtotal,
  'tax_total', tax_total,
  'total',     total
))
WHERE totals_by_currency = '[]'::jsonb
  AND currency IS NOT NULL
  AND total > 0;

-- Recrear create_pre_invoice
DROP FUNCTION IF EXISTS public.create_pre_invoice(uuid, uuid[], text, numeric);

CREATE FUNCTION public.create_pre_invoice(
  _tenant          uuid,
  _charge_ids      uuid[],
  _notes           text    DEFAULT NULL,
  _exchange_rate   numeric DEFAULT NULL
)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_pre_invoice_id  uuid;
  v_number          text;
  v_account_id      uuid;
  v_shipment_id     uuid;
  v_quote_id        uuid;
  v_shipment_num    text;
  v_quote_num       text;
  v_charge          record;
  v_line_subtotal   numeric(14,2);
  v_line_tax        numeric(14,2);
  v_distinct_accts  int;
  v_distinct_curs   int;
  v_primary_currency char(3);
  v_totals_by_cur   jsonb;
  v_subtotal_map    jsonb := '{}'::jsonb;
  v_tax_map         jsonb := '{}'::jsonb;
  v_cur_key         text;
BEGIN
  IF NOT private.has_role(_tenant, ARRAY['owner','admin','finance']::public.tenant_role[]) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;
  IF _charge_ids IS NULL OR array_length(_charge_ids, 1) = 0 THEN
    RAISE EXCEPTION 'cargos_obligatorios';
  END IF;

  -- Verificar que todos los cargos existen en el tenant y no están prefacturados
  IF (SELECT COUNT(*) FROM public.shipment_charges
      WHERE id = ANY(_charge_ids) AND tenant_id = _tenant AND pre_invoice_id IS NULL
     ) != array_length(_charge_ids, 1)
  THEN
    RAISE EXCEPTION 'cargo_bloqueado_prefactura';
  END IF;

  -- Rechazar si hay cargos de distintos clientes
  SELECT COUNT(DISTINCT sc.bill_to_account_id)
    INTO v_distinct_accts
  FROM public.shipment_charges sc
  WHERE sc.id = ANY(_charge_ids) AND sc.tenant_id = _tenant;

  IF v_distinct_accts > 1 THEN
    RAISE EXCEPTION 'clientes_mezclados';
  END IF;

  -- Obtener el único cliente
  SELECT sc.bill_to_account_id INTO v_account_id
  FROM public.shipment_charges sc
  WHERE sc.id = ANY(_charge_ids) AND sc.tenant_id = _tenant
  LIMIT 1;

  -- Contar monedas distintas
  SELECT COUNT(DISTINCT sc.currency)
    INTO v_distinct_curs
  FROM public.shipment_charges sc
  WHERE sc.id = ANY(_charge_ids) AND sc.tenant_id = _tenant;

  -- Moneda principal (NULL si hay mezcla)
  IF v_distinct_curs = 1 THEN
    SELECT sc.currency INTO v_primary_currency
    FROM public.shipment_charges sc
    WHERE sc.id = ANY(_charge_ids) AND sc.tenant_id = _tenant LIMIT 1;
  ELSE
    v_primary_currency := NULL;
  END IF;

  -- Derivar número compuesto
  SELECT sc.shipment_id INTO v_shipment_id
  FROM public.shipment_charges sc
  WHERE sc.id = ANY(_charge_ids) AND sc.tenant_id = _tenant
  ORDER BY sc.created_at LIMIT 1;

  IF v_shipment_id IS NOT NULL THEN
    SELECT s.number, s.quote_id INTO v_shipment_num, v_quote_id
    FROM public.shipments s WHERE s.id = v_shipment_id;
  END IF;
  IF v_quote_id IS NOT NULL THEN
    SELECT q.number INTO v_quote_num FROM public.quotes q WHERE q.id = v_quote_id;
  END IF;

  IF v_quote_num IS NOT NULL AND v_shipment_num IS NOT NULL THEN
    v_number := v_quote_num || '/' || v_shipment_num;
  ELSIF v_shipment_num IS NOT NULL THEN
    v_number := v_shipment_num;
  ELSIF v_quote_num IS NOT NULL THEN
    v_number := v_quote_num;
  ELSE
    v_number := public.next_number(_tenant, 'pre_invoices', 'PF-');
  END IF;

  -- Insertar prefactura (totales se actualizan al final)
  INSERT INTO public.pre_invoices (
    tenant_id, number, number_legacy, account_id, status, currency,
    subtotal, tax_total, total, exchange_rate, notes, created_by
  ) VALUES (
    _tenant, v_number, v_number, v_account_id, 'draft', v_primary_currency,
    0, 0, 0, _exchange_rate, _notes, auth.uid()
  )
  RETURNING id INTO v_pre_invoice_id;

  -- Insertar líneas y acumular totales por moneda
  FOR v_charge IN
    SELECT sc.*, ct.code AS ct_code
    FROM public.shipment_charges sc
    JOIN public.charge_types ct ON ct.code = sc.charge_type_id
    WHERE sc.id = ANY(_charge_ids) AND sc.tenant_id = _tenant
    ORDER BY sc.sort_order, sc.created_at
  LOOP
    v_line_subtotal := ROUND((v_charge.quantity * v_charge.unit_price)::numeric, 2);
    v_line_tax      := ROUND((v_line_subtotal * v_charge.tax_rate)::numeric, 2);

    INSERT INTO public.pre_invoice_lines (
      pre_invoice_id, tenant_id,
      shipment_charge_id, shipment_id,
      charge_type_code, description,
      quantity, unit, unit_price, currency, tax_rate,
      subtotal, tax_amount, total, sort_order
    ) VALUES (
      v_pre_invoice_id, _tenant,
      v_charge.id, v_charge.shipment_id,
      v_charge.ct_code, v_charge.description,
      v_charge.quantity, v_charge.unit, v_charge.unit_price,
      v_charge.currency, v_charge.tax_rate,
      v_line_subtotal, v_line_tax,
      ROUND((v_line_subtotal + v_line_tax)::numeric, 2),
      v_charge.sort_order
    );

    -- Acumular por moneda
    v_cur_key := v_charge.currency;
    v_subtotal_map := jsonb_set(
      v_subtotal_map,
      ARRAY[v_cur_key],
      to_jsonb(COALESCE((v_subtotal_map->>v_cur_key)::numeric, 0::numeric) + v_line_subtotal)
    );
    v_tax_map := jsonb_set(
      v_tax_map,
      ARRAY[v_cur_key],
      to_jsonb(COALESCE((v_tax_map->>v_cur_key)::numeric, 0::numeric) + v_line_tax)
    );
  END LOOP;

  -- Construir totals_by_currency desde los maps
  SELECT jsonb_agg(jsonb_build_object(
    'currency',  key,
    'subtotal',  ROUND((v_subtotal_map->>key)::numeric, 2),
    'tax_total', ROUND((v_tax_map->>key)::numeric, 2),
    'total',     ROUND(((v_subtotal_map->>key)::numeric + (v_tax_map->>key)::numeric), 2)
  ))
  INTO v_totals_by_cur
  FROM jsonb_object_keys(v_subtotal_map) AS key;

  -- Actualizar totales
  UPDATE public.pre_invoices
  SET totals_by_currency = COALESCE(v_totals_by_cur, '[]'::jsonb),
      subtotal  = CASE WHEN v_distinct_curs = 1
                    THEN ROUND((v_subtotal_map->>v_primary_currency)::numeric, 2) ELSE 0 END,
      tax_total = CASE WHEN v_distinct_curs = 1
                    THEN ROUND((v_tax_map->>v_primary_currency)::numeric, 2) ELSE 0 END,
      total     = CASE WHEN v_distinct_curs = 1
                    THEN ROUND(((v_subtotal_map->>v_primary_currency)::numeric +
                                (v_tax_map->>v_primary_currency)::numeric), 2) ELSE 0 END,
      status    = 'ready'
  WHERE id = v_pre_invoice_id;

  -- Vincular cargos
  UPDATE public.shipment_charges
  SET pre_invoice_id = v_pre_invoice_id
  WHERE id = ANY(_charge_ids) AND tenant_id = _tenant;

  RETURN v_pre_invoice_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.create_pre_invoice(uuid, uuid[], text, numeric) FROM public, anon;
GRANT  EXECUTE ON FUNCTION public.create_pre_invoice(uuid, uuid[], text, numeric) TO authenticated;
