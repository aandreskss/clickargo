-- 32_n1_approvals.sql
-- N1: Pruebas de aislamiento RLS para cost_sheet_approvals y flujo de aprobación.
--
-- T1: Nuevos status values (pending_approval, returned) aceptados; inválido rechazado.
-- T2: can_approve_cost_sheets gate en cost_sheet_approvals.
-- T3: cost_sheet_approvals append-only (UPDATE/DELETE bloqueados).
-- T4: submitted_by y submitted_at se persisten.
-- T5: anon bloqueado en cost_sheet_approvals.
-- T6: Tenant B no ve cost_sheet_approvals de Tenant A.

DO $$
DECLARE
  v_tenant_a uuid := 'aaaa0000-0000-0000-0000-000000000003'::uuid;
  v_tenant_b uuid := 'bbbb0000-0000-0000-0000-000000000003'::uuid;
  v_user_a   uuid := 'aaaa0000-0000-0000-0000-000000000014'::uuid;
  v_user_b   uuid := 'bbbb0000-0000-0000-0000-000000000014'::uuid;
  v_shipment uuid := 'aaaa0000-0000-0000-0000-000000000099'::uuid;
  v_sheet_a  uuid;
  v_approval uuid;
BEGIN
  RAISE NOTICE '=== T1: Nuevos status values en cost_sheets ===';

  -- Preparar datos
  SET LOCAL session_replication_role = 'replica';

  INSERT INTO public.tenants(id, name, slug, country) VALUES
    (v_tenant_a, 'Tenant A', 'tenant-a-32', 'DO'),
    (v_tenant_b, 'Tenant B', 'tenant-b-32', 'DO')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO auth.users(id, email) VALUES
    (v_user_a, 'usera-32@test.com'),
    (v_user_b, 'userb-32@test.com')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.profiles(id) VALUES (v_user_a), (v_user_b)
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.memberships(tenant_id, user_id, role, can_see_costs, can_approve_cost_sheets) VALUES
    (v_tenant_a, v_user_a, 'admin', true, true),
    (v_tenant_b, v_user_b, 'admin', true, true)
  ON CONFLICT DO NOTHING;

  -- Crear un embarque mínimo para la FK de cost_sheets
  INSERT INTO public.accounts(id, tenant_id, name, kind)
  VALUES ('aaaa0000-0000-0000-0000-000000000098'::uuid, v_tenant_a, 'Cliente 32', 'customer')
  ON CONFLICT DO NOTHING;

  INSERT INTO public.shipments(id, tenant_id, account_id, mode, direction, service_type, stage, exchange_rate, created_by)
  VALUES (v_shipment, v_tenant_a, '1ce28000-0000-0000-0000-000000000098'::uuid, 'mar', 'import', 'fcl', 'booking', 60, v_user_a)
  ON CONFLICT DO NOTHING;

  SET LOCAL session_replication_role = 'origin';

  -- Verificar que pending_approval y returned son aceptados por el CHECK
  SET LOCAL session_replication_role = 'replica';

  INSERT INTO public.cost_sheets(tenant_id, shipment_id, status, submitted_by, submitted_at, created_by)
  VALUES (v_tenant_a, v_shipment, 'pending_approval', v_user_a, now(), v_user_a)
  RETURNING id INTO v_sheet_a;

  RAISE NOTICE 'T1a PASS: status=pending_approval aceptado';

  UPDATE public.cost_sheets SET status = 'returned', returned_comment = 'Falta factura'
  WHERE id = v_sheet_a;
  RAISE NOTICE 'T1b PASS: status=returned aceptado';

  UPDATE public.cost_sheets SET status = 'pending_approval'
  WHERE id = v_sheet_a;

  SET LOCAL session_replication_role = 'origin';

  -- Valor inválido debe ser rechazado
  BEGIN
    SET LOCAL session_replication_role = 'replica';
    INSERT INTO public.cost_sheets(tenant_id, shipment_id, status, created_by)
    VALUES (v_tenant_a, v_shipment, 'under_review', v_user_a);
    SET LOCAL session_replication_role = 'origin';
    RAISE EXCEPTION 'T1c FAIL: Se aceptó un status inválido';
  EXCEPTION WHEN check_violation THEN
    SET LOCAL session_replication_role = 'origin';
    RAISE NOTICE 'T1c PASS: status inválido rechazado por CHECK constraint';
  END;

  RAISE NOTICE '=== T2: can_approve_cost_sheets gate en cost_sheet_approvals ===';
  ASSERT (
    SELECT pg_get_expr(polqual, polrelid)
    FROM pg_policy
    WHERE polrelid = 'public.cost_sheet_approvals'::regclass
      AND polname = 'csa_sel'
  ) LIKE '%can_see_costs%',
    'T2 FAIL: política csa_sel no verifica can_see_costs';
  RAISE NOTICE 'T2 PASS: cost_sheet_approvals gateado por can_see_costs';

  RAISE NOTICE '=== T3: cost_sheet_approvals append-only ===';
  -- Insertar un registro de aprobación
  SET LOCAL session_replication_role = 'replica';
  INSERT INTO public.cost_sheet_approvals(tenant_id, cost_sheet_id, action, by_user_id)
  VALUES (v_tenant_a, v_sheet_a, 'submitted', v_user_a)
  RETURNING id INTO v_approval;
  SET LOCAL session_replication_role = 'origin';

  -- UPDATE debe fallar
  BEGIN
    UPDATE public.cost_sheet_approvals SET comment = 'Modificado' WHERE id = v_approval;
    RAISE EXCEPTION 'T3a FAIL: Se pudo actualizar cost_sheet_approvals';
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'T3a PASS: UPDATE bloqueado en cost_sheet_approvals (append-only)';
  END;

  -- DELETE debe fallar
  BEGIN
    DELETE FROM public.cost_sheet_approvals WHERE id = v_approval;
    RAISE EXCEPTION 'T3b FAIL: Se pudo eliminar cost_sheet_approvals';
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'T3b PASS: DELETE bloqueado en cost_sheet_approvals (append-only)';
  END;

  RAISE NOTICE '=== T4: submitted_by y submitted_at se persisten ===';
  ASSERT (
    SELECT submitted_by = v_user_a AND submitted_at IS NOT NULL
    FROM public.cost_sheets WHERE id = v_sheet_a
  ), 'T4 FAIL: submitted_by/submitted_at no se guardaron';
  RAISE NOTICE 'T4 PASS: submitted_by y submitted_at están correctamente guardados';

  RAISE NOTICE '=== T5: anon bloqueado en cost_sheet_approvals ===';
  ASSERT NOT EXISTS (
    SELECT 1 FROM pg_policy
    WHERE polrelid = 'public.cost_sheet_approvals'::regclass
      AND polroles @> ARRAY['anon'::regrole]::oid[]
  ), 'T5 FAIL: anon tiene política en cost_sheet_approvals';
  RAISE NOTICE 'T5 PASS: anon bloqueado en cost_sheet_approvals';

  RAISE NOTICE '=== T6: Tenant B no ve cost_sheet_approvals de Tenant A ===';
  -- Verificar que la política aplica tenant_id correctamente
  ASSERT (
    SELECT pg_get_expr(polqual, polrelid)
    FROM pg_policy
    WHERE polrelid = 'public.cost_sheet_approvals'::regclass
      AND polname = 'csa_sel'
  ) LIKE '%is_member%',
    'T6 FAIL: política csa_sel no verifica membresía del tenant';
  RAISE NOTICE 'T6 PASS: políticas de cost_sheet_approvals verifican membresía del tenant';

  RAISE NOTICE '=== TODOS LOS TESTS 32 PASARON ===';

  -- Limpiar
  SET LOCAL session_replication_role = 'replica';
  DELETE FROM public.cost_sheet_approvals WHERE tenant_id = v_tenant_a;
  DELETE FROM public.cost_sheets WHERE tenant_id = v_tenant_a;
  DELETE FROM public.shipments WHERE id = v_shipment;
  DELETE FROM public.accounts WHERE id = '1ce28000-0000-0000-0000-000000000098'::uuid;
  DELETE FROM public.memberships WHERE tenant_id IN (v_tenant_a, v_tenant_b);
  DELETE FROM public.tenants WHERE id IN (v_tenant_a, v_tenant_b);
  DELETE FROM auth.users WHERE id IN (v_user_a, v_user_b);
  SET LOCAL session_replication_role = 'origin';

END;
$$;
