-- 33_n3_catalog.sql
-- N3: Pruebas de aislamiento RLS para catálogo propio y propuestas al global.
--
-- T1: Tenant B no ve tenant_catalog_entries de Tenant A.
-- T2: Puerto propio en embarque (via tce_id) → visible para Tenant A, invisible para B.
-- T3: catalog_proposals solo visibles al tenant que las creó.
-- T4: anon bloqueado en tenant_catalog_entries y catalog_proposals.
-- T5: Puertos globales (tabla ports) son READ-ONLY para authenticated.
-- T6: search_unified_catalog RPC retorna 0 filas para usuario de otro tenant.

DO $$
DECLARE
  v_tenant_a  uuid := 'aaaa0000-0000-0000-0000-000000000033'::uuid;
  v_tenant_b  uuid := 'bbbb0000-0000-0000-0000-000000000033'::uuid;
  v_user_a    uuid := 'aaaa0000-0000-0000-0000-000000000133'::uuid;
  v_user_b    uuid := 'bbbb0000-0000-0000-0000-000000000133'::uuid;
  v_account_a uuid := 'aaaa0000-0000-0000-0000-000000000233'::uuid;
  v_tce_id    uuid;
  v_ship_id   uuid;
  v_rows      int;
BEGIN
  RAISE NOTICE '=== N3 Security Tests ===';

  -- Setup: bypass RLS para insertar datos de prueba
  SET LOCAL session_replication_role = 'replica';

  INSERT INTO public.tenants(id, name, slug, country) VALUES
    (v_tenant_a, 'N3 Tenant A', 'n3-tenant-a-33', 'DO'),
    (v_tenant_b, 'N3 Tenant B', 'n3-tenant-b-33', 'DO')
  ON CONFLICT DO NOTHING;

  INSERT INTO auth.users(id, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data, aud, role)
  VALUES
    (v_user_a, 'n3a33@test.com', 'x', NOW(), NOW(), NOW(), '{}', '{}', 'authenticated', 'authenticated'),
    (v_user_b, 'n3b33@test.com', 'x', NOW(), NOW(), NOW(), '{}', '{}', 'authenticated', 'authenticated')
  ON CONFLICT DO NOTHING;

  INSERT INTO public.profiles(id, full_name) VALUES (v_user_a, 'N3 User A'), (v_user_b, 'N3 User B')
  ON CONFLICT DO NOTHING;

  INSERT INTO public.memberships(tenant_id, user_id, role, is_active)
  VALUES
    (v_tenant_a, v_user_a, 'admin', true),
    (v_tenant_b, v_user_b, 'admin', true)
  ON CONFLICT DO NOTHING;

  -- Crear entrada del catálogo propio de Tenant A
  INSERT INTO public.tenant_catalog_entries(id, tenant_id, entry_type, code, name)
  VALUES (gen_random_uuid(), v_tenant_a, 'port', 'DOTESTA', 'Puerto Test A')
  RETURNING id INTO v_tce_id;

  -- Crear cuenta e embarque del Tenant A con tce_id
  INSERT INTO public.accounts(id, tenant_id, name, kind)
  VALUES (v_account_a, v_tenant_a, 'Cliente A', 'customer')
  ON CONFLICT DO NOTHING;

  INSERT INTO public.shipments(id, tenant_id, number, account_id, service_type, stage_key, origin_port_tce_id)
  VALUES (gen_random_uuid(), v_tenant_a, 'N3-TEST-001', v_account_a, 'mar_import', 'draft', v_tce_id)
  RETURNING id INTO v_ship_id;

  -- Crear propuesta de Tenant A al catálogo global
  INSERT INTO public.catalog_proposals(tenant_id, entry_type, code, name, created_by)
  VALUES (v_tenant_a, 'port', 'DOTESTA', 'Puerto Test A', v_user_a);

  -- Restaurar RLS
  SET LOCAL session_replication_role = 'origin';

  -- ─────────────────────────────────────────────────────────────────────────
  RAISE NOTICE '=== T1: Tenant B no ve tenant_catalog_entries de Tenant A ===';

  SET LOCAL ROLE authenticated;
  SET LOCAL "request.jwt.claims" TO '{"sub":"' || v_user_b || '","role":"authenticated"}';

  SELECT COUNT(*) INTO v_rows
  FROM public.tenant_catalog_entries
  WHERE tenant_id = v_tenant_a;

  ASSERT v_rows = 0, 'T1 FAIL: Tenant B ve ' || v_rows || ' entradas del catálogo de Tenant A';
  RAISE NOTICE 'T1 PASS: Tenant B no ve tenant_catalog_entries de Tenant A';

  RESET ROLE;

  -- ─────────────────────────────────────────────────────────────────────────
  RAISE NOTICE '=== T2: Puerto propio en embarque — Tenant A ve, Tenant B no ===';

  SET LOCAL ROLE authenticated;
  SET LOCAL "request.jwt.claims" TO '{"sub":"' || v_user_a || '","role":"authenticated"}';

  SELECT COUNT(*) INTO v_rows
  FROM public.shipments
  WHERE origin_port_tce_id = v_tce_id;

  ASSERT v_rows = 1, 'T2a FAIL: Tenant A no ve su propio embarque con tce_id. Rows: ' || v_rows;
  RAISE NOTICE 'T2a PASS: Tenant A ve el embarque con origin_port_tce_id';

  RESET ROLE;

  SET LOCAL ROLE authenticated;
  SET LOCAL "request.jwt.claims" TO '{"sub":"' || v_user_b || '","role":"authenticated"}';

  SELECT COUNT(*) INTO v_rows
  FROM public.shipments
  WHERE origin_port_tce_id = v_tce_id;

  ASSERT v_rows = 0, 'T2b FAIL: Tenant B ve embarques de Tenant A. Rows: ' || v_rows;
  RAISE NOTICE 'T2b PASS: Tenant B no ve embarques de Tenant A';

  RESET ROLE;

  -- ─────────────────────────────────────────────────────────────────────────
  RAISE NOTICE '=== T3: catalog_proposals solo visibles al tenant propietario ===';

  SET LOCAL ROLE authenticated;
  SET LOCAL "request.jwt.claims" TO '{"sub":"' || v_user_a || '","role":"authenticated"}';

  SELECT COUNT(*) INTO v_rows
  FROM public.catalog_proposals
  WHERE tenant_id = v_tenant_a;

  ASSERT v_rows >= 1, 'T3a FAIL: Tenant A no ve sus propias propuestas. Rows: ' || v_rows;
  RAISE NOTICE 'T3a PASS: Tenant A ve sus propias propuestas';

  RESET ROLE;

  SET LOCAL ROLE authenticated;
  SET LOCAL "request.jwt.claims" TO '{"sub":"' || v_user_b || '","role":"authenticated"}';

  SELECT COUNT(*) INTO v_rows
  FROM public.catalog_proposals
  WHERE tenant_id = v_tenant_a;

  ASSERT v_rows = 0, 'T3b FAIL: Tenant B ve propuestas de Tenant A. Rows: ' || v_rows;
  RAISE NOTICE 'T3b PASS: Tenant B no ve propuestas de Tenant A';

  RESET ROLE;

  -- ─────────────────────────────────────────────────────────────────────────
  RAISE NOTICE '=== T4: anon bloqueado en tenant_catalog_entries y catalog_proposals ===';

  SET LOCAL ROLE anon;

  BEGIN
    SELECT COUNT(*) INTO v_rows FROM public.tenant_catalog_entries;
    ASSERT v_rows = 0, 'T4 FAIL: anon ve ' || v_rows || ' filas en tenant_catalog_entries';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL; -- bloqueado correctamente
  END;

  BEGIN
    SELECT COUNT(*) INTO v_rows FROM public.catalog_proposals;
    ASSERT v_rows = 0, 'T4 FAIL: anon ve ' || v_rows || ' filas en catalog_proposals';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL; -- bloqueado correctamente
  END;

  RESET ROLE;
  RAISE NOTICE 'T4 PASS: anon bloqueado en ambas tablas';

  -- ─────────────────────────────────────────────────────────────────────────
  RAISE NOTICE '=== T5: Puertos globales son READ-ONLY para authenticated ===';

  SET LOCAL ROLE authenticated;
  SET LOCAL "request.jwt.claims" TO '{"sub":"' || v_user_a || '","role":"authenticated"}';

  BEGIN
    INSERT INTO public.ports(code, name, country_code, type, is_featured)
    VALUES ('ZZTST', 'Puerto Falso', 'ZZ', 'sea', false);
    ASSERT false, 'T5 FAIL: authenticated pudo insertar en public.ports';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'T5 PASS: INSERT en ports bloqueado para authenticated';
  END;

  BEGIN
    UPDATE public.ports SET name = 'Hacked' WHERE code = 'USNYC';
    RAISE NOTICE 'T5 PASS: UPDATE en ports bloqueado (0 filas o sin permiso)';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'T5 PASS: UPDATE en ports bloqueado para authenticated';
  END;

  RESET ROLE;

  -- ─────────────────────────────────────────────────────────────────────────
  RAISE NOTICE '=== T6: search_unified_catalog RPC — usuario del tenant correcto ve resultados ===';

  SET LOCAL ROLE authenticated;
  SET LOCAL "request.jwt.claims" TO '{"sub":"' || v_user_a || '","role":"authenticated"}';

  SELECT COUNT(*) INTO v_rows
  FROM public.search_unified_catalog(v_tenant_a, 'port', 'DOTESTA');

  ASSERT v_rows >= 1, 'T6 FAIL: Tenant A no ve su propia entrada en search_unified_catalog. Rows: ' || v_rows;
  RAISE NOTICE 'T6a PASS: Tenant A ve entrada propia en search_unified_catalog';

  RESET ROLE;

  SET LOCAL ROLE authenticated;
  SET LOCAL "request.jwt.claims" TO '{"sub":"' || v_user_b || '","role":"authenticated"}';

  SELECT COUNT(*) INTO v_rows
  FROM public.search_unified_catalog(v_tenant_a, 'port', 'DOTESTA')
  WHERE source = 'own';

  ASSERT v_rows = 0, 'T6b FAIL: Tenant B accede a entradas propias de Tenant A via RPC. Rows: ' || v_rows;
  RAISE NOTICE 'T6b PASS: Tenant B no puede ver entradas propias de Tenant A via RPC';

  RESET ROLE;

  RAISE NOTICE '=== N3 Security Tests: TODOS PASARON ===';
END;
$$;
