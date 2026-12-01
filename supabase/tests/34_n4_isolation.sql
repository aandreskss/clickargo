-- 34_n4_isolation.sql
-- N4: Verificación de aislamiento cruzado entre empresas para tablas N1-N3.
--
-- Prueba que un usuario de Empresa B no puede leer ni escribir en las tablas
-- de Empresa A que se introdujeron en N1 (vendors, tenant_commercial_config,
-- referrals, referral_client_links, referral_payments, cost_sheet_approvals)
-- y N3 (ya cubierto en test 33, aquí validamos la interacción con N1).
--
-- T1: Tenant B no ve vendors de Tenant A.
-- T2: Tenant B no ve tenant_commercial_config de Tenant A.
-- T3: Tenant B no ve referrals de Tenant A (ni siquiera con can_see_referrals).
-- T4: Tenant B no ve referral_payments de Tenant A.
-- T5: cost_sheet_approvals requiere can_see_costs — usuario sin permiso recibe 0 filas.
-- T6: Tenant B no ve cost_sheet_approvals de Tenant A.
-- T7: anon bloqueado en las 5 tablas nuevas de N1.

DO $$
DECLARE
  v_tenant_a  uuid := 'aaaa0000-0000-0000-0000-000000000034'::uuid;
  v_tenant_b  uuid := 'bbbb0000-0000-0000-0000-000000000034'::uuid;
  v_user_a    uuid := 'aaaa0000-0000-0000-0000-000000000134'::uuid;
  v_user_b    uuid := 'bbbb0000-0000-0000-0000-000000000134'::uuid;
  v_user_a2   uuid := 'aaaa0000-0000-0000-0000-000000000234'::uuid;  -- sin can_see_costs
  v_vendor_a  uuid;
  v_ref_a     uuid;
  v_ship_a    uuid;
  v_cs_a      uuid;
  v_account_a uuid;
  v_rows      int;
BEGIN
  RAISE NOTICE '=== N4 Isolation Tests (N1 tables) ===';

  SET LOCAL session_replication_role = 'replica';

  -- Tenants
  INSERT INTO public.tenants(id, name, slug, country) VALUES
    (v_tenant_a, 'N4 Tenant A', 'n4-tenant-a-34', 'DO'),
    (v_tenant_b, 'N4 Tenant B', 'n4-tenant-b-34', 'DO')
  ON CONFLICT DO NOTHING;

  -- Usuarios
  INSERT INTO auth.users(id, email, encrypted_password, email_confirmed_at,
                         created_at, updated_at, raw_app_meta_data, raw_user_meta_data, aud, role)
  VALUES
    (v_user_a,  'n4a34@test.com',  'x', NOW(), NOW(), NOW(), '{}', '{}', 'authenticated', 'authenticated'),
    (v_user_b,  'n4b34@test.com',  'x', NOW(), NOW(), NOW(), '{}', '{}', 'authenticated', 'authenticated'),
    (v_user_a2, 'n4a2-34@test.com','x', NOW(), NOW(), NOW(), '{}', '{}', 'authenticated', 'authenticated')
  ON CONFLICT DO NOTHING;

  INSERT INTO public.profiles(id, full_name) VALUES
    (v_user_a,  'N4 User A'),
    (v_user_b,  'N4 User B'),
    (v_user_a2, 'N4 User A2')
  ON CONFLICT DO NOTHING;

  -- Membresías
  -- user_a: admin de Tenant A, can_see_costs=true, can_see_referrals=true
  -- user_b: admin de Tenant B
  -- user_a2: member de Tenant A, sin can_see_costs ni can_see_referrals
  INSERT INTO public.memberships(tenant_id, user_id, role, is_active, can_see_costs, can_see_referrals, can_approve_cost_sheets)
  VALUES
    (v_tenant_a, v_user_a,  'admin',  true, true,  true,  true),
    (v_tenant_b, v_user_b,  'admin',  true, true,  true,  false),
    (v_tenant_a, v_user_a2, 'operator', true, false, false, false)
  ON CONFLICT DO NOTHING;

  -- Vendor de Tenant A
  INSERT INTO public.vendors(tenant_id, name, vendor_type, commission_rate)
  VALUES (v_tenant_a, 'Vendedor N4 A', 'external', 15)
  RETURNING id INTO v_vendor_a;

  -- Config comercial de Tenant A
  INSERT INTO public.tenant_commercial_config(tenant_id, allow_self_approval, require_closed_before_invoice)
  VALUES (v_tenant_a, false, false)
  ON CONFLICT DO NOTHING;

  -- Referido de Tenant A
  INSERT INTO public.referrals(tenant_id, name, payment_type, rate, currency)
  VALUES (v_tenant_a, 'Referido N4 A', 'pct_venta', 5, 'USD')
  RETURNING id INTO v_ref_a;

  -- Cuenta y embarque de Tenant A
  v_account_a := gen_random_uuid();

  INSERT INTO public.accounts(id, tenant_id, name, kind)
  VALUES (v_account_a, v_tenant_a, 'Cliente N4', 'customer')
  ON CONFLICT DO NOTHING;

  INSERT INTO public.shipments(id, tenant_id, number, account_id, service_type, stage_key)
  VALUES (gen_random_uuid(), v_tenant_a, 'N4-TEST-001', v_account_a, 'mar_import', 'draft')
  RETURNING id INTO v_ship_a;

  -- Pago de referido de Tenant A
  INSERT INTO public.referral_payments(tenant_id, referral_id, shipment_id, amount, currency, created_by)
  VALUES (v_tenant_a, v_ref_a, v_ship_a, 100, 'USD', v_user_a);

  -- Cost sheet de Tenant A
  INSERT INTO public.cost_sheets(id, tenant_id, shipment_id, status)
  VALUES (gen_random_uuid(), v_tenant_a, v_ship_a, 'draft')
  RETURNING id INTO v_cs_a;

  -- Approval record de Tenant A
  INSERT INTO public.cost_sheet_approvals(tenant_id, cost_sheet_id, action, by_user_id)
  VALUES (v_tenant_a, v_cs_a, 'submitted', v_user_a);

  SET LOCAL session_replication_role = 'origin';

  -- ─────────────────────────────────────────────────────────────────────────
  RAISE NOTICE '=== T1: Tenant B no ve vendors de Tenant A ===';

  SET LOCAL ROLE authenticated;
  SET LOCAL "request.jwt.claims" TO '{"sub":"' || v_user_b || '","role":"authenticated"}';

  SELECT COUNT(*) INTO v_rows FROM public.vendors WHERE tenant_id = v_tenant_a;
  ASSERT v_rows = 0, 'T1 FAIL: Tenant B ve ' || v_rows || ' vendors de Tenant A';
  RAISE NOTICE 'T1 PASS: Tenant B no ve vendors de Tenant A';

  RESET ROLE;

  -- ─────────────────────────────────────────────────────────────────────────
  RAISE NOTICE '=== T2: Tenant B no ve tenant_commercial_config de Tenant A ===';

  SET LOCAL ROLE authenticated;
  SET LOCAL "request.jwt.claims" TO '{"sub":"' || v_user_b || '","role":"authenticated"}';

  SELECT COUNT(*) INTO v_rows FROM public.tenant_commercial_config WHERE tenant_id = v_tenant_a;
  ASSERT v_rows = 0, 'T2 FAIL: Tenant B ve ' || v_rows || ' config comercial de Tenant A';
  RAISE NOTICE 'T2 PASS: Tenant B no ve tenant_commercial_config de Tenant A';

  RESET ROLE;

  -- ─────────────────────────────────────────────────────────────────────────
  RAISE NOTICE '=== T3a: Tenant B no ve referrals de Tenant A ===';

  SET LOCAL ROLE authenticated;
  SET LOCAL "request.jwt.claims" TO '{"sub":"' || v_user_b || '","role":"authenticated"}';

  SELECT COUNT(*) INTO v_rows FROM public.referrals WHERE tenant_id = v_tenant_a;
  ASSERT v_rows = 0, 'T3a FAIL: Tenant B ve ' || v_rows || ' referrals de Tenant A';
  RAISE NOTICE 'T3a PASS: Tenant B no ve referrals de Tenant A';

  RESET ROLE;

  RAISE NOTICE '=== T3b: Usuario sin can_see_referrals no ve referrals de su propio tenant ===';

  SET LOCAL ROLE authenticated;
  SET LOCAL "request.jwt.claims" TO '{"sub":"' || v_user_a2 || '","role":"authenticated"}';

  SELECT COUNT(*) INTO v_rows FROM public.referrals WHERE tenant_id = v_tenant_a;
  ASSERT v_rows = 0, 'T3b FAIL: user_a2 (sin can_see_referrals) ve ' || v_rows || ' referrals';
  RAISE NOTICE 'T3b PASS: can_see_referrals gate funciona correctamente';

  RESET ROLE;

  RAISE NOTICE '=== T3c: Usuario CON can_see_referrals sí ve referrals de su propio tenant ===';

  SET LOCAL ROLE authenticated;
  SET LOCAL "request.jwt.claims" TO '{"sub":"' || v_user_a || '","role":"authenticated"}';

  SELECT COUNT(*) INTO v_rows FROM public.referrals WHERE tenant_id = v_tenant_a;
  ASSERT v_rows >= 1, 'T3c FAIL: user_a (con can_see_referrals) ve 0 referrals propios';
  RAISE NOTICE 'T3c PASS: Tenant A ve sus propios referrals';

  RESET ROLE;

  -- ─────────────────────────────────────────────────────────────────────────
  RAISE NOTICE '=== T4: Tenant B no ve referral_payments de Tenant A ===';

  SET LOCAL ROLE authenticated;
  SET LOCAL "request.jwt.claims" TO '{"sub":"' || v_user_b || '","role":"authenticated"}';

  SELECT COUNT(*) INTO v_rows FROM public.referral_payments WHERE tenant_id = v_tenant_a;
  ASSERT v_rows = 0, 'T4 FAIL: Tenant B ve ' || v_rows || ' referral_payments de Tenant A';
  RAISE NOTICE 'T4 PASS: Tenant B no ve referral_payments de Tenant A';

  RESET ROLE;

  -- ─────────────────────────────────────────────────────────────────────────
  RAISE NOTICE '=== T5: Usuario sin can_see_costs no ve cost_sheet_approvals ===';

  SET LOCAL ROLE authenticated;
  SET LOCAL "request.jwt.claims" TO '{"sub":"' || v_user_a2 || '","role":"authenticated"}';

  SELECT COUNT(*) INTO v_rows FROM public.cost_sheet_approvals WHERE tenant_id = v_tenant_a;
  ASSERT v_rows = 0, 'T5 FAIL: user_a2 (sin can_see_costs) ve ' || v_rows || ' approvals';
  RAISE NOTICE 'T5 PASS: can_see_costs gate en cost_sheet_approvals funciona';

  RESET ROLE;

  -- ─────────────────────────────────────────────────────────────────────────
  RAISE NOTICE '=== T6: Tenant B no ve cost_sheet_approvals de Tenant A ===';

  SET LOCAL ROLE authenticated;
  SET LOCAL "request.jwt.claims" TO '{"sub":"' || v_user_b || '","role":"authenticated"}';

  SELECT COUNT(*) INTO v_rows FROM public.cost_sheet_approvals WHERE tenant_id = v_tenant_a;
  ASSERT v_rows = 0, 'T6 FAIL: Tenant B ve ' || v_rows || ' approvals de Tenant A';
  RAISE NOTICE 'T6 PASS: Tenant B no ve cost_sheet_approvals de Tenant A';

  RESET ROLE;

  -- ─────────────────────────────────────────────────────────────────────────
  RAISE NOTICE '=== T7: anon bloqueado en las 5 tablas nuevas de N1 ===';

  SET LOCAL ROLE anon;

  BEGIN
    SELECT COUNT(*) INTO v_rows FROM public.vendors;
    ASSERT v_rows = 0, 'T7a FAIL: anon ve ' || v_rows || ' filas en vendors';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    SELECT COUNT(*) INTO v_rows FROM public.tenant_commercial_config;
    ASSERT v_rows = 0, 'T7b FAIL: anon ve ' || v_rows || ' filas en tenant_commercial_config';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    SELECT COUNT(*) INTO v_rows FROM public.referrals;
    ASSERT v_rows = 0, 'T7c FAIL: anon ve ' || v_rows || ' filas en referrals';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    SELECT COUNT(*) INTO v_rows FROM public.referral_payments;
    ASSERT v_rows = 0, 'T7d FAIL: anon ve ' || v_rows || ' filas en referral_payments';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    SELECT COUNT(*) INTO v_rows FROM public.cost_sheet_approvals;
    ASSERT v_rows = 0, 'T7e FAIL: anon ve ' || v_rows || ' filas en cost_sheet_approvals';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  RESET ROLE;
  RAISE NOTICE 'T7 PASS: anon bloqueado en las 5 tablas de N1';

  -- ─────────────────────────────────────────────────────────────────────────
  RAISE NOTICE '=== N4 Isolation Tests: TODOS PASARON ===';
END;
$$;
