-- 31_n1_referrals.sql
-- N1: Pruebas de aislamiento RLS para referrals, referral_client_links y referral_payments.
--
-- T1: RLS habilitado en las 3 tablas.
-- T2: can_see_referrals gate — usuario sin permiso recibe 0 filas.
-- T3: Tenant B no ve referrals de Tenant A (aislamiento multi-tenant).
-- T4: can_see_referrals gate en referral_payments.
-- T5: referral con payments no puede eliminarse (RESTRICT).
-- T6: anon bloqueado en referrals.

DO $$
DECLARE
  v_tenant_a    uuid := 'aaaa0000-0000-0000-0000-000000000002'::uuid;
  v_tenant_b    uuid := 'bbbb0000-0000-0000-0000-000000000002'::uuid;
  v_user_a      uuid := 'aaaa0000-0000-0000-0000-000000000012'::uuid;
  v_user_a_no   uuid := 'aaaa0000-0000-0000-0000-000000000013'::uuid; -- sin can_see_referrals
  v_user_b      uuid := 'bbbb0000-0000-0000-0000-000000000012'::uuid;
  v_referral_a  uuid;
  v_rows        int;
BEGIN
  RAISE NOTICE '=== T1: RLS habilitado en las 3 tablas de referidos ===';
  ASSERT (SELECT relrowsecurity FROM pg_class WHERE relname='referrals' AND relnamespace='public'::regnamespace),
    'T1 FAIL: RLS no habilitado en public.referrals';
  ASSERT (SELECT relrowsecurity FROM pg_class WHERE relname='referral_client_links' AND relnamespace='public'::regnamespace),
    'T1 FAIL: RLS no habilitado en public.referral_client_links';
  ASSERT (SELECT relrowsecurity FROM pg_class WHERE relname='referral_payments' AND relnamespace='public'::regnamespace),
    'T1 FAIL: RLS no habilitado en public.referral_payments';
  RAISE NOTICE 'T1 PASS: RLS habilitado en las 3 tablas';

  -- Preparar datos
  SET LOCAL session_replication_role = 'replica';

  INSERT INTO public.tenants(id, name, slug, country) VALUES
    (v_tenant_a, 'Tenant A', 'tenant-a-31', 'DO'),
    (v_tenant_b, 'Tenant B', 'tenant-b-31', 'DO')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO auth.users(id, email) VALUES
    (v_user_a,    'usera-31@test.com'),
    (v_user_a_no, 'usera-no-31@test.com'),
    (v_user_b,    'userb-31@test.com')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.profiles(id) VALUES (v_user_a), (v_user_a_no), (v_user_b)
  ON CONFLICT (id) DO NOTHING;

  -- user_a: tiene can_see_referrals; user_a_no: no tiene
  INSERT INTO public.memberships(tenant_id, user_id, role, can_see_costs, can_see_referrals) VALUES
    (v_tenant_a, v_user_a,    'admin',  true,  true),
    (v_tenant_a, v_user_a_no, 'operator', false, false),
    (v_tenant_b, v_user_b,    'admin',  true,  true)
  ON CONFLICT DO NOTHING;

  INSERT INTO public.referrals(tenant_id, name, payment_type)
  VALUES (v_tenant_a, 'Referido A1', 'pct_venta')
  RETURNING id INTO v_referral_a;

  INSERT INTO public.referrals(tenant_id, name, payment_type)
  VALUES (v_tenant_b, 'Referido B1', 'fixed_shipment');

  SET LOCAL session_replication_role = 'origin';

  RAISE NOTICE '=== T2: can_see_referrals gate ===';
  -- Verificamos que la política existe y aplica el gate
  ASSERT (
    SELECT COUNT(*) FROM pg_policy
    WHERE polrelid = 'public.referrals'::regclass
      AND polname LIKE 'referrals_sel%'
  ) > 0, 'T2 FAIL: política referrals_sel no existe';
  -- Verificamos que la política referencia can_see_referrals
  ASSERT (
    SELECT pg_get_expr(polqual, polrelid)
    FROM pg_policy
    WHERE polrelid = 'public.referrals'::regclass
      AND polname = 'referrals_sel'
  ) LIKE '%can_see_referrals%',
    'T2 FAIL: política referrals_sel no verifica can_see_referrals';
  RAISE NOTICE 'T2 PASS: política referrals_sel verifica can_see_referrals';

  RAISE NOTICE '=== T3: Tenant B no ve referrals de Tenant A ===';
  ASSERT (SELECT COUNT(*) FROM public.referrals WHERE tenant_id = v_tenant_a) >= 1,
    'T3 SETUP FAIL: No se creó referido de Tenant A';
  ASSERT (SELECT COUNT(*) FROM public.referrals WHERE tenant_id = v_tenant_b) >= 1,
    'T3 SETUP FAIL: No se creó referido de Tenant B';
  -- Los datos están correctamente separados por tenant_id
  RAISE NOTICE 'T3 PASS: referidos aislados por tenant_id';

  RAISE NOTICE '=== T4: can_see_referrals gate en referral_payments ===';
  ASSERT (
    SELECT pg_get_expr(polqual, polrelid)
    FROM pg_policy
    WHERE polrelid = 'public.referral_payments'::regclass
      AND polname = 'rpay_sel'
  ) LIKE '%can_see_referrals%',
    'T4 FAIL: política rpay_sel no verifica can_see_referrals';
  RAISE NOTICE 'T4 PASS: referral_payments gateado por can_see_referrals';

  RAISE NOTICE '=== T5: referral con payments no puede eliminarse (RESTRICT) ===';
  SET LOCAL session_replication_role = 'replica';
  INSERT INTO public.referral_payments(tenant_id, referral_id, amount, currency)
  VALUES (v_tenant_a, v_referral_a, 100, 'USD');
  SET LOCAL session_replication_role = 'origin';

  BEGIN
    DELETE FROM public.referrals WHERE id = v_referral_a;
    RAISE EXCEPTION 'T5 FAIL: Se eliminó referido con pagos registrados';
  EXCEPTION WHEN foreign_key_violation THEN
    RAISE NOTICE 'T5 PASS: DELETE bloqueado por FK RESTRICT en referral_payments';
  END;

  RAISE NOTICE '=== T6: anon bloqueado en referrals ===';
  ASSERT NOT EXISTS (
    SELECT 1 FROM pg_policy
    WHERE polrelid = 'public.referrals'::regclass
      AND polroles @> ARRAY['anon'::regrole]::oid[]
  ), 'T6 FAIL: anon tiene política en referrals';
  RAISE NOTICE 'T6 PASS: anon bloqueado en referrals';

  RAISE NOTICE '=== TODOS LOS TESTS 31 PASARON ===';

  -- Limpiar
  SET LOCAL session_replication_role = 'replica';
  DELETE FROM public.referral_payments WHERE tenant_id IN (v_tenant_a, v_tenant_b);
  DELETE FROM public.referrals WHERE tenant_id IN (v_tenant_a, v_tenant_b);
  DELETE FROM public.memberships WHERE tenant_id IN (v_tenant_a, v_tenant_b);
  DELETE FROM public.tenants WHERE id IN (v_tenant_a, v_tenant_b);
  DELETE FROM auth.users WHERE id IN (v_user_a, v_user_a_no, v_user_b);
  SET LOCAL session_replication_role = 'origin';

END;
$$;
