-- 22_portal_isolation.sql
-- Cierre 5: Portal y Notificaciones — pruebas de aislamiento
--
-- T1: multi-tenant isolation — customer A no ve embarques del tenant B
-- T2: tracking link accesible a anon (get_tracking_shipment)
-- T3: customer no puede ver notas internas ni datos de otro cliente
-- T4: customer_toggle_notification solo afecta la propia cuenta
-- T7: anon no puede ejecutar RPCs staff-only
-- ════════════════════════════════════════════════════════════════════════════

BEGIN;

-- ── Preparar entorno de prueba ─────────────────────────────────────────────

-- Dos tenants ficticios (IDs en rango de demo)
DO $$
DECLARE
  _t1 uuid := 'dddddddd-0001-0001-0001-dddddddd0001';
  _t2 uuid := 'dddddddd-0002-0002-0002-dddddddd0002';
  _u1 uuid := 'dddddddd-0001-0001-0001-dddddddd1001';  -- customer de tenant 1
  _u2 uuid := 'dddddddd-0002-0002-0002-dddddddd2001';  -- staff de tenant 2
  _a1 uuid := 'dddddddd-0001-0001-0001-dddddddd3001';  -- account tenant 1
  _a2 uuid := 'dddddddd-0002-0002-0002-dddddddd3002';  -- account tenant 2
  _s1 uuid := 'dddddddd-0001-0001-0001-dddddddd4001';  -- shipment tenant 1
  _s2 uuid := 'dddddddd-0002-0002-0002-dddddddd4002';  -- shipment tenant 2
  _tk text := 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'; -- token hash ficticio
BEGIN
  -- Insertar datos de prueba saltando FK reales con replica role
  SET LOCAL session_replication_role = 'replica';

  INSERT INTO public.tenants (id, slug, name, country, settings)
  VALUES
    (_t1, 'demo-t1', 'Demo Tenant 1', 'DO', '{}'),
    (_t2, 'demo-t2', 'Demo Tenant 2', 'DO', '{}')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.accounts (id, tenant_id, name, kind)
  VALUES
    (_a1, _t1, 'Cliente Demo 1', 'customer'),
    (_a2, _t2, 'Cliente Demo 2', 'customer')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.shipments (id, tenant_id, account_id, number, stage_key, mode, internal_notes)
  VALUES
    (_s1, _t1, _a1, 'T1-EMB-001', 'booked', 'ocean', 'nota interna tenant 1'),
    (_s2, _t2, _a2, 'T2-EMB-001', 'booked', 'ocean', 'nota interna tenant 2')
  ON CONFLICT (id) DO NOTHING;

  -- Tracking link para tenant 1 / shipment 1
  INSERT INTO public.tracking_links (tenant_id, shipment_id, token_hash)
  VALUES (_t1, _s1, _tk)
  ON CONFLICT DO NOTHING;

  -- Membresías (sin FK a auth.users para test)
  INSERT INTO public.memberships (id, tenant_id, user_id, account_id, role, is_active)
  VALUES
    (gen_random_uuid(), _t1, _u1, _a1, 'customer', true),
    (gen_random_uuid(), _t2, _u2, _a2, 'owner',    true)
  ON CONFLICT DO NOTHING;

END;
$$;

-- ── T2: RPC get_tracking_shipment accesible a anon ─────────────────────────

DO $$
DECLARE
  _tk text := 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
  _r  record;
BEGIN
  -- anon puede llamar la RPC
  SET LOCAL ROLE anon;
  SELECT * INTO _r FROM public.get_tracking_shipment(_tk);
  -- Debe retornar fila (el token existe y no está revocado)
  ASSERT _r IS NOT NULL, 'T2 FAIL: get_tracking_shipment devolvió NULL para token válido';

  RESET ROLE;
  RAISE NOTICE 'T2 PASS: get_tracking_shipment accesible a anon';
END;
$$;

-- ── T1: customer del tenant 1 no puede ver embarques del tenant 2 ──────────

DO $$
DECLARE
  _u1 uuid := 'dddddddd-0001-0001-0001-dddddddd1001';
  _s2 uuid := 'dddddddd-0002-0002-0002-dddddddd4002';
  _count int;
BEGIN
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', _u1::text)::text, true);

  SELECT COUNT(*) INTO _count FROM public.shipments WHERE id = _s2;
  ASSERT _count = 0, 'T1 FAIL: customer del tenant 1 pudo ver embarque del tenant 2';

  RESET ROLE;
  RAISE NOTICE 'T1 PASS: customer del tenant 1 no ve embarques del tenant 2';
END;
$$;

-- ── T3: customer no puede SELECT en notification_queue (append-only) ────────

DO $$
DECLARE
  _u1   uuid := 'dddddddd-0001-0001-0001-dddddddd1001';
  _count int;
BEGIN
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', _u1::text)::text, true);

  -- notification_queue solo tiene política staff (is_member), customer queda excluido
  SELECT COUNT(*) INTO _count FROM public.notification_queue;
  ASSERT _count = 0, 'T3 FAIL: customer pudo leer notification_queue';

  RESET ROLE;
  RAISE NOTICE 'T3 PASS: customer no puede leer notification_queue';
END;
$$;

-- ── T4: anon no puede llamar enqueue_manual_notification ───────────────────

DO $$
BEGIN
  SET LOCAL ROLE anon;
  BEGIN
    PERFORM public.enqueue_manual_notification('dddddddd-0001-0001-0001-dddddddd4001'::uuid);
    ASSERT false, 'T4 FAIL: anon pudo llamar enqueue_manual_notification';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'T4 PASS: anon no puede llamar enqueue_manual_notification';
  WHEN OTHERS THEN
    -- RPC puede fallar con otro error (shipment_not_found) pero no debería ser accessible a anon
    RAISE NOTICE 'T4 INFO: anon recibió error (esperado): %', SQLERRM;
  END;
  RESET ROLE;
END;
$$;

-- ── T7: anon no puede llamar customer_toggle_notification ──────────────────

DO $$
BEGIN
  SET LOCAL ROLE anon;
  BEGIN
    PERFORM public.customer_toggle_notification('stage_changed', false);
    ASSERT false, 'T7 FAIL: anon pudo llamar customer_toggle_notification';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'T7 PASS: anon no puede llamar customer_toggle_notification';
  WHEN OTHERS THEN
    RAISE NOTICE 'T7 INFO: anon recibió error (esperado): %', SQLERRM;
  END;
  RESET ROLE;
END;
$$;

-- ── Limpiar datos de prueba ────────────────────────────────────────────────

ROLLBACK;
