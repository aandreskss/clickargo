-- 0044_portal_fix.sql
-- Cierre 5: Portal y Notificaciones
--
-- 1. get_tracking_shipment  — agrega port names y tenant info
-- 2. enqueue_customer_notification — acepta todos los stage keys (bug fix)
-- 3. Trigger ATD/ATA en shipments
-- 4. customer_toggle_notification — RPC para que el cliente gestione sus prefs
-- 5. enqueue_manual_notification  — RPC para envío manual desde panel staff
-- ════════════════════════════════════════════════════════════════════════════

-- ── 1. get_tracking_shipment (DROP + CREATE por cambio de tipo de retorno) ─

DROP FUNCTION IF EXISTS public.get_tracking_shipment(text);

CREATE OR REPLACE FUNCTION public.get_tracking_shipment(_token_hash text)
RETURNS TABLE (
  shipment_number  text,
  stage_key        text,
  mode             text,
  origin_port_id   text,
  dest_port_id     text,
  origin_port_name text,
  dest_port_name   text,
  eta              date,
  tenant_name      text,
  tenant_logo_url  text,
  events           jsonb
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT
    s.number::text,
    s.stage_key::text,
    s.mode::text,
    s.origin_port_id::text,
    s.destination_port_id::text,
    op.name::text,
    dp.name::text,
    s.eta,
    t.name::text,
    t.logo_url::text,
    (
      SELECT jsonb_agg(
        jsonb_build_object(
          'kind',        e.kind,
          'note',        e.message,
          'occurred_at', e.created_at
        ) ORDER BY e.created_at DESC
      )
      FROM public.shipment_events e
      WHERE e.shipment_id = s.id
        AND e.visible_to_customer = true
    )
  FROM  public.tracking_links tl
  JOIN  public.shipments s  ON s.id  = tl.shipment_id
  JOIN  public.tenants   t  ON t.id  = tl.tenant_id
  LEFT JOIN public.ports op ON op.code = s.origin_port_id
  LEFT JOIN public.ports dp ON dp.code = s.destination_port_id
  WHERE tl.token_hash = _token_hash
    AND tl.revoked_at IS NULL
    AND (tl.expires_at IS NULL OR tl.expires_at > now());
$$;

-- Restaurar grants (DROP revoca todo)
REVOKE EXECUTE ON FUNCTION public.get_tracking_shipment(text) FROM public;
GRANT  EXECUTE ON FUNCTION public.get_tracking_shipment(text) TO anon, authenticated;

-- ── 2. enqueue_customer_notification — corrección del filtro de kind ───────
--
-- Bug original: `IF NEW.kind NOT IN ('stage_changed','eta_changed')` descartaba
-- todos los eventos reales de etapa (que usan el stage_key como kind, ej.
-- 'in_transit', 'at_destination'). Ahora se aceptan todos los eventos visibles
-- y se mapean al kind correcto en la cola.

CREATE OR REPLACE FUNCTION private.enqueue_customer_notification()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  _tenant  uuid;
  _account uuid;
  _kind    text;
  _payload jsonb;
BEGIN
  IF TG_TABLE_NAME = 'shipment_events' THEN
    IF NEW.visible_to_customer IS NOT TRUE THEN
      RETURN NEW;
    END IF;

    -- Mapear a los kinds válidos en notification_queue
    IF NEW.kind = 'eta_changed' THEN
      _kind := 'eta_changed';
    ELSE
      -- Cualquier otro evento de etapa visible → notificación de tipo stage_changed
      _kind := 'stage_changed';
    END IF;

    -- Guardar el kind real en payload para correos específicos (ATD, ATA, etc.)
    _payload := jsonb_build_object(
      'event_kind',  NEW.kind,
      'note',        NEW.message,
      'occurred_at', NEW.created_at
    );

    SELECT s.tenant_id, s.account_id INTO _tenant, _account
    FROM public.shipments s WHERE s.id = NEW.shipment_id;

  ELSIF TG_TABLE_NAME = 'shipment_documents' THEN
    IF NEW.visible_to_customer IS NOT TRUE THEN
      RETURN NEW;
    END IF;
    _kind    := 'document_added';
    _payload := jsonb_build_object('filename', NEW.filename);

    SELECT s.tenant_id, s.account_id INTO _tenant, _account
    FROM public.shipments s WHERE s.id = NEW.shipment_id;
  END IF;

  IF _account IS NULL THEN
    RETURN NEW;
  END IF;

  INSERT INTO public.notification_queue
    (tenant_id, kind, shipment_id, account_id, payload)
  SELECT
    _tenant,
    _kind,
    NEW.shipment_id,
    _account,
    _payload
  WHERE EXISTS (
    SELECT 1 FROM public.notification_preferences np
    WHERE np.tenant_id  = _tenant
      AND np.account_id = _account
      AND np.event_kind = _kind
      AND np.enabled    = true
  );

  RETURN NEW;
END;
$$;

-- ── 3. Trigger ATD/ATA en shipments ──────────────────────────────────────
-- Cuando atd o ata pasa de NULL → un valor, encola una notificación de tipo
-- stage_changed con event_kind='atd' o 'ata' en el payload.

CREATE OR REPLACE FUNCTION private.enqueue_atd_ata_notification()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  _event_kind text;
  _account    uuid;
BEGIN
  IF NEW.atd IS NOT NULL AND OLD.atd IS NULL THEN
    _event_kind := 'atd';
  ELSIF NEW.ata IS NOT NULL AND OLD.ata IS NULL THEN
    _event_kind := 'ata';
  ELSE
    RETURN NEW;
  END IF;

  _account := NEW.account_id;
  IF _account IS NULL THEN
    RETURN NEW;
  END IF;

  INSERT INTO public.notification_queue
    (tenant_id, kind, shipment_id, account_id, payload)
  SELECT
    NEW.tenant_id,
    'stage_changed',
    NEW.id,
    _account,
    jsonb_build_object('event_kind', _event_kind, 'occurred_at', now())
  WHERE EXISTS (
    SELECT 1 FROM public.notification_preferences np
    WHERE np.tenant_id  = NEW.tenant_id
      AND np.account_id = _account
      AND np.event_kind = 'stage_changed'
      AND np.enabled    = true
  );

  RETURN NEW;
END;
$$;

-- Solo crear el trigger si no existe (idempotente)
DROP TRIGGER IF EXISTS ship_atd_ata_notification ON public.shipments;
CREATE TRIGGER ship_atd_ata_notification
  AFTER UPDATE ON public.shipments
  FOR EACH ROW EXECUTE FUNCTION private.enqueue_atd_ata_notification();

-- ── 4. customer_toggle_notification ──────────────────────────────────────
-- Permite al cliente activar/desactivar sus propias preferencias de notificación.
-- Solo puede tocar el campo `enabled`; no puede cambiar emails ni crear filas nuevas.

CREATE OR REPLACE FUNCTION public.customer_toggle_notification(
  _kind    text,
  _enabled boolean
)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  _tenant  uuid;
  _account uuid;
BEGIN
  -- Verificar que el caller es un customer activo
  SELECT m.tenant_id, m.account_id INTO _tenant, _account
  FROM public.memberships m
  WHERE m.user_id    = auth.uid()
    AND m.role       = 'customer'
    AND m.is_active  = true
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'not_a_customer' USING ERRCODE = 'P0001';
  END IF;

  IF _kind NOT IN ('stage_changed', 'eta_changed', 'document_added') THEN
    RAISE EXCEPTION 'invalid_kind' USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.notification_preferences
  SET    enabled    = _enabled,
         updated_at = now()
  WHERE  tenant_id  = _tenant
    AND  account_id = _account
    AND  event_kind = _kind;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.customer_toggle_notification(text, boolean) FROM public;
GRANT  EXECUTE ON FUNCTION public.customer_toggle_notification(text, boolean) TO authenticated;

-- ── 5. enqueue_manual_notification ───────────────────────────────────────
-- RPC para que el staff envíe manualmente una notificación a un cliente.
-- Solo encola; el cron procesa y envía.

CREATE OR REPLACE FUNCTION public.enqueue_manual_notification(
  _shipment_id uuid
)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  _tenant  uuid;
  _account uuid;
BEGIN
  -- Verificar que el caller es staff activo del tenant dueño del embarque
  SELECT s.tenant_id, s.account_id INTO _tenant, _account
  FROM   public.shipments s
  WHERE  s.id = _shipment_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'shipment_not_found' USING ERRCODE = 'P0003';
  END IF;

  IF NOT private.has_role(_tenant,
       ARRAY['owner','admin','manager','finance','operator','sales']::public.tenant_role[]) THEN
    RAISE EXCEPTION 'not_staff' USING ERRCODE = 'P0004';
  END IF;

  IF _account IS NULL THEN
    RAISE EXCEPTION 'no_account' USING ERRCODE = 'P0005';
  END IF;

  -- Solo encola si el cliente tiene preferencias habilitadas
  INSERT INTO public.notification_queue
    (tenant_id, kind, shipment_id, account_id, payload, scheduled_at)
  SELECT
    _tenant,
    'stage_changed',
    _shipment_id,
    _account,
    jsonb_build_object('event_kind', 'manual', 'occurred_at', now()),
    now()
  WHERE EXISTS (
    SELECT 1 FROM public.notification_preferences np
    WHERE np.tenant_id  = _tenant
      AND np.account_id = _account
      AND np.event_kind = 'stage_changed'
      AND np.enabled    = true
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.enqueue_manual_notification(uuid) FROM public;
GRANT  EXECUTE ON FUNCTION public.enqueue_manual_notification(uuid) TO authenticated;
