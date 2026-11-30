-- 0037_security_functions.sql
-- CIERRE 2: seguridad de funciones.
-- 1. private.deny_mutation: add SET search_path = ''
-- 2. seed_stage_definitions: revocar de authenticated
-- 3. admin_create_tenant: revocar de authenticated (usar admin client en TypeScript)
-- 4. convert_quote_to_shipment: requiere rol operativo (no viewer, no customer)
-- 5. search_*: escapa % y _ en ILIKE; cap _limit a 100
-- 6. documents: auto-aprobación para staff; policy DELETE restringida a owner/admin/manager

-- ══════════════════════════════════════════════════════════════════════════════
-- 1. private.deny_mutation — añadir SET search_path = ''
-- ══════════════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION private.deny_mutation()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'Esta tabla es de solo escritura (append-only). No se permite modificar ni eliminar registros.';
END;
$$;

-- ══════════════════════════════════════════════════════════════════════════════
-- 2. Revocar funciones privilegiadas de authenticated
--    admin_create_tenant → solo vía service_role (src/lib/supabase/admin.ts)
--    seed_stage_definitions → ya no se llama directamente; usar private.seed_stage_definitions_internal
-- ══════════════════════════════════════════════════════════════════════════════

REVOKE EXECUTE ON FUNCTION public.admin_create_tenant(text, text, char, text) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.seed_stage_definitions(uuid)               FROM authenticated;

-- ══════════════════════════════════════════════════════════════════════════════
-- 3. convert_quote_to_shipment — requiere rol operativo (no viewer, no customer)
--    La versión anterior solo comprobaba is_member(); cualquier rol podía convertir.
-- ══════════════════════════════════════════════════════════════════════════════

DROP FUNCTION IF EXISTS public.convert_quote_to_shipment(uuid, uuid);

CREATE OR REPLACE FUNCTION public.convert_quote_to_shipment(
  _tenant   uuid,
  _quote_id uuid
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_quote       record;
  v_number      text;
  v_ship_id     uuid;
  v_mode        text;
  v_direction   text;
  v_svc         text;
  v_counter_key text;
  v_prefix      text;
BEGIN
  IF NOT private.has_role(_tenant, ARRAY['owner','admin','manager','operator','sales']::public.tenant_role[]) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  SELECT * INTO v_quote
  FROM public.quotes
  WHERE id = _quote_id AND tenant_id = _tenant;

  IF NOT FOUND THEN RAISE EXCEPTION 'quote_not_found'; END IF;
  IF v_quote.status != 'accepted' THEN
    RAISE EXCEPTION 'quote_not_acceptable: status=%', v_quote.status;
  END IF;

  v_svc := v_quote.service_type;

  CASE v_svc
    WHEN 'mar_import'  THEN v_mode := 'ocean'; v_direction := 'import';
    WHEN 'mar_export'  THEN v_mode := 'ocean'; v_direction := 'export';
    WHEN 'aire_import' THEN v_mode := 'air';   v_direction := 'import';
    WHEN 'aire_export' THEN v_mode := 'air';   v_direction := 'export';
    ELSE v_mode := NULL; v_direction := NULL;
  END CASE;

  v_counter_key := 'shipments_' || v_svc;
  v_prefix      := public.get_entity_prefix(_tenant, v_counter_key);
  v_number      := public.next_number(_tenant, v_counter_key, v_prefix);

  INSERT INTO public.shipments (
    tenant_id, number, account_id, mode, direction, service_type,
    stage_key, quote_id, notes, created_by
  ) VALUES (
    _tenant, v_number, v_quote.account_id, v_mode, v_direction, v_svc,
    'draft', _quote_id, v_quote.notes, auth.uid()
  )
  RETURNING id INTO v_ship_id;

  UPDATE public.quotes
  SET status = 'converted', updated_at = now()
  WHERE id = _quote_id;

  INSERT INTO public.shipment_events (
    tenant_id, shipment_id, kind, to_stage,
    message, visible_to_customer, actor_id
  ) VALUES (
    _tenant, v_ship_id, 'stage_changed', 'draft',
    'Embarque creado desde cotización ' || v_quote.number,
    false, auth.uid()
  );

  RETURN v_ship_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.convert_quote_to_shipment(uuid, uuid) FROM public, anon;
GRANT  EXECUTE ON FUNCTION public.convert_quote_to_shipment(uuid, uuid) TO authenticated;

-- ══════════════════════════════════════════════════════════════════════════════
-- 4. search_accounts — escapa wildcards de ILIKE; _limit máximo 100
--    Usa '|' como carácter de escape (safe para campos nombre/email/teléfono)
-- ══════════════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION public.search_accounts(
  _tenant uuid,
  _q      text    DEFAULT '',
  _kind   text    DEFAULT '',
  _limit  int     DEFAULT 50
) RETURNS TABLE (id uuid, kind text, name text, tax_id text, email text, phone text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT a.id, a.kind, a.name, a.tax_id, a.email, a.phone
  FROM public.accounts a
  WHERE a.tenant_id = _tenant
    AND private.is_member(_tenant)
    AND (_kind = '' OR a.kind = _kind)
    AND (
      _q = ''
      OR a.name   ILIKE '%' || replace(replace(replace(_q, '|', '||'), '%', '|%'), '_', '|_') || '%' ESCAPE '|'
      OR a.tax_id ILIKE '%' || replace(replace(replace(_q, '|', '||'), '%', '|%'), '_', '|_') || '%' ESCAPE '|'
      OR a.email  ILIKE '%' || replace(replace(replace(_q, '|', '||'), '%', '|%'), '_', '|_') || '%' ESCAPE '|'
      OR a.phone  ILIKE '%' || replace(replace(replace(_q, '|', '||'), '%', '|%'), '_', '|_') || '%' ESCAPE '|'
    )
  ORDER BY a.name
  LIMIT LEAST(_limit, 100);
$$;

REVOKE EXECUTE ON FUNCTION public.search_accounts(uuid, text, text, int) FROM public, anon;
GRANT  EXECUTE ON FUNCTION public.search_accounts(uuid, text, text, int) TO authenticated;

-- ══════════════════════════════════════════════════════════════════════════════
-- 5. search_quotes — escapa wildcards; _limit máximo 100
-- ══════════════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION public.search_quotes(
  _tenant uuid,
  _q      text DEFAULT '',
  _status text DEFAULT '',
  _limit  int  DEFAULT 50
) RETURNS TABLE (
  id           uuid,
  number       text,
  account_id   uuid,
  account_name text,
  service_type text,
  status       text,
  currency     char(3),
  total_sale   numeric,
  valid_until  date,
  created_at   timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT
    q.id,
    q.number,
    q.account_id,
    a.name,
    q.service_type,
    CASE
      WHEN q.status = 'sent'
       AND q.valid_until IS NOT NULL
       AND q.valid_until < CURRENT_DATE
      THEN 'expired' ELSE q.status
    END,
    q.currency,
    COALESCE((
      SELECT SUM(ql.qty * ql.unit_price * (1 + CASE WHEN ql.taxable THEN 0.18 ELSE 0 END))
      FROM public.quote_lines ql WHERE ql.quote_id = q.id
    ), 0),
    q.valid_until,
    q.created_at
  FROM public.quotes q
  LEFT JOIN public.accounts a ON a.id = q.account_id
  WHERE q.tenant_id = _tenant
    AND private.is_member(_tenant)
    AND (_status = '' OR q.status = _status)
    AND (
      _q = ''
      OR q.number ILIKE '%' || replace(replace(replace(_q, '|', '||'), '%', '|%'), '_', '|_') || '%' ESCAPE '|'
      OR a.name   ILIKE '%' || replace(replace(replace(_q, '|', '||'), '%', '|%'), '_', '|_') || '%' ESCAPE '|'
    )
  ORDER BY q.created_at DESC
  LIMIT LEAST(_limit, 100);
$$;

REVOKE EXECUTE ON FUNCTION public.search_quotes(uuid, text, text, int) FROM public, anon;
GRANT  EXECUTE ON FUNCTION public.search_quotes(uuid, text, text, int) TO authenticated;

-- ══════════════════════════════════════════════════════════════════════════════
-- 6. search_shipments — escapa wildcards; _limit máximo 100
-- ══════════════════════════════════════════════════════════════════════════════

DROP FUNCTION IF EXISTS public.search_shipments(uuid, text, text, text, text, text, int);

CREATE OR REPLACE FUNCTION public.search_shipments(
  _tenant       uuid,
  _q            text DEFAULT '',
  _stage        text DEFAULT '',
  _mode         text DEFAULT '',
  _direction    text DEFAULT '',
  _service_type text DEFAULT '',
  _limit        int  DEFAULT 50
) RETURNS TABLE (
  id                  uuid,
  number              text,
  account_id          uuid,
  account_name        text,
  mode                text,
  direction           text,
  service_type        text,
  stage_key           text,
  origin_port_id      text,
  destination_port_id text,
  eta                 date,
  updated_at          timestamptz,
  created_at          timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT
    s.id,
    s.number,
    s.account_id,
    a.name,
    s.mode,
    s.direction,
    s.service_type,
    s.stage_key,
    s.origin_port_id,
    s.destination_port_id,
    s.eta,
    s.updated_at,
    s.created_at
  FROM public.shipments s
  LEFT JOIN public.accounts a ON a.id = s.account_id
  WHERE s.tenant_id = _tenant
    AND private.is_member(_tenant)
    AND (_stage        = '' OR s.stage_key    = _stage)
    AND (_mode         = '' OR s.mode         = _mode)
    AND (_direction    = '' OR s.direction    = _direction)
    AND (_service_type = '' OR s.service_type = _service_type)
    AND (
      _q = ''
      OR s.number         ILIKE '%' || replace(replace(replace(_q, '|', '||'), '%', '|%'), '_', '|_') || '%' ESCAPE '|'
      OR s.bl_number      ILIKE '%' || replace(replace(replace(_q, '|', '||'), '%', '|%'), '_', '|_') || '%' ESCAPE '|'
      OR s.booking_number ILIKE '%' || replace(replace(replace(_q, '|', '||'), '%', '|%'), '_', '|_') || '%' ESCAPE '|'
      OR a.name           ILIKE '%' || replace(replace(replace(_q, '|', '||'), '%', '|%'), '_', '|_') || '%' ESCAPE '|'
    )
  ORDER BY s.created_at DESC
  LIMIT LEAST(_limit, 100);
$$;

REVOKE EXECUTE ON FUNCTION public.search_shipments(uuid, text, text, text, text, text, int) FROM public, anon;
GRANT  EXECUTE ON FUNCTION public.search_shipments(uuid, text, text, text, text, text, int) TO authenticated;

-- ══════════════════════════════════════════════════════════════════════════════
-- 7. search_masters — escapa wildcards; _limit máximo 100
-- ══════════════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION public.search_masters(
  _tenant uuid,
  _q      text DEFAULT '',
  _mode   text DEFAULT '',
  _limit  int  DEFAULT 50
) RETURNS TABLE (
  id                       uuid,
  number                   text,
  master_number            text,
  mode                     text,
  carrier_name             text,
  vessel_or_flight         text,
  origin_port_id           text,
  destination_port_id      text,
  eta                      date,
  stage_key                text,
  tracking_enabled         boolean,
  pending_suggestion_stage text,
  updated_at               timestamptz,
  created_at               timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT
    m.id,
    m.number,
    m.master_number,
    m.mode,
    a.name     AS carrier_name,
    m.vessel_or_flight,
    m.origin_port_id,
    m.destination_port_id,
    m.eta,
    m.stage_key,
    m.tracking_enabled,
    m.pending_suggestion_stage,
    m.updated_at,
    m.created_at
  FROM public.masters m
  LEFT JOIN public.accounts a ON a.id = m.carrier_account_id
  WHERE m.tenant_id = _tenant
    AND private.is_member(_tenant)
    AND (_mode = '' OR m.mode = _mode)
    AND (
      _q = ''
      OR m.number          ILIKE '%' || replace(replace(replace(_q, '|', '||'), '%', '|%'), '_', '|_') || '%' ESCAPE '|'
      OR m.master_number   ILIKE '%' || replace(replace(replace(_q, '|', '||'), '%', '|%'), '_', '|_') || '%' ESCAPE '|'
      OR m.vessel_or_flight ILIKE '%' || replace(replace(replace(_q, '|', '||'), '%', '|%'), '_', '|_') || '%' ESCAPE '|'
      OR a.name            ILIKE '%' || replace(replace(replace(_q, '|', '||'), '%', '|%'), '_', '|_') || '%' ESCAPE '|'
    )
  ORDER BY m.created_at DESC
  LIMIT LEAST(_limit, 100);
$$;

REVOKE EXECUTE ON FUNCTION public.search_masters(uuid, text, text, int) FROM public, anon;
GRANT  EXECUTE ON FUNCTION public.search_masters(uuid, text, text, int) TO authenticated;

-- ══════════════════════════════════════════════════════════════════════════════
-- 8. documents — auto-aprobación para staff; DELETE solo owner/admin/manager
-- ══════════════════════════════════════════════════════════════════════════════

-- Trigger: documentos subidos por personal operativo se aprueban automáticamente.
-- Los subidos por roles no-staff quedan en 'pending' para revisión manual.
CREATE OR REPLACE FUNCTION private.auto_approve_staff_documents()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF private.has_role(NEW.tenant_id,
    ARRAY['owner','admin','manager','operator','finance','sales']::public.tenant_role[])
  THEN
    NEW.scan_status := 'clean';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS documents_auto_approve ON public.shipment_documents;
CREATE TRIGGER documents_auto_approve
  BEFORE INSERT ON public.shipment_documents
  FOR EACH ROW EXECUTE FUNCTION private.auto_approve_staff_documents();

-- DELETE: solo owner/admin/manager pueden borrar documentos
DROP POLICY IF EXISTS documents_delete ON public.shipment_documents;
CREATE POLICY documents_delete ON public.shipment_documents FOR DELETE TO authenticated
  USING (private.has_role(tenant_id, ARRAY['owner','admin','manager']::public.tenant_role[]));
