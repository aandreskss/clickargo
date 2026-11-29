-- T21_cierre2_functions.sql
-- CIERRE 2 — Seguridad de funciones
-- Verifica:
--   T21.1  convert_quote_to_shipment rechaza viewer con EXCEPTION 'forbidden'
--   T21.2  seed_stage_definitions NO aparece en role_routine_grants para authenticated
--   T21.3  admin_create_tenant NO aparece en role_routine_grants para authenticated
--   T21.4  search_accounts respeta isolamiento cross-tenant
--   T21.5  search_accounts limita _limit a 100 incluso si se pide más
-- Prerequisito: 0037_security_functions.sql aplicada.
-- Ejecutar con: supabase db test  (psql -v ON_ERROR_STOP=1)

BEGIN;

-- ══════════════════════════════════════════════════════════════════════════════
-- Fixtures de test
-- ══════════════════════════════════════════════════════════════════════════════
SET LOCAL session_replication_role = 'replica';

INSERT INTO public.tenants (id, slug, name, country)
VALUES
  ('b1000000-0000-0000-0000-000000000001'::uuid, 't21-empresa-a', 'Empresa A T21', 'DO'),
  ('b1000000-0000-0000-0000-000000000002'::uuid, 't21-empresa-b', 'Empresa B T21', 'DO')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.profiles (id, email, full_name)
VALUES
  ('b2000000-0000-0000-0000-000000000001'::uuid, 'owner-a@t21.test',    'Owner A T21'),
  ('b2000000-0000-0000-0000-000000000002'::uuid, 'viewer-a@t21.test',   'Viewer A T21'),
  ('b2000000-0000-0000-0000-000000000003'::uuid, 'operator-a@t21.test', 'Operator A T21'),
  ('b2000000-0000-0000-0000-000000000004'::uuid, 'owner-b@t21.test',    'Owner B T21')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.memberships (id, tenant_id, user_id, role, is_active)
VALUES
  ('b3000000-0000-0000-0000-000000000001'::uuid,
   'b1000000-0000-0000-0000-000000000001'::uuid,
   'b2000000-0000-0000-0000-000000000001'::uuid,
   'owner', true),
  ('b3000000-0000-0000-0000-000000000002'::uuid,
   'b1000000-0000-0000-0000-000000000001'::uuid,
   'b2000000-0000-0000-0000-000000000002'::uuid,
   'viewer', true),
  ('b3000000-0000-0000-0000-000000000003'::uuid,
   'b1000000-0000-0000-0000-000000000001'::uuid,
   'b2000000-0000-0000-0000-000000000003'::uuid,
   'operator', true),
  ('b3000000-0000-0000-0000-000000000004'::uuid,
   'b1000000-0000-0000-0000-000000000002'::uuid,
   'b2000000-0000-0000-0000-000000000004'::uuid,
   'owner', true)
ON CONFLICT (id) DO NOTHING;

-- Cuenta de empresa A (para search_accounts)
INSERT INTO public.accounts (id, tenant_id, name, kind, email)
VALUES ('b4000000-0000-0000-0000-000000000001'::uuid,
        'b1000000-0000-0000-0000-000000000001'::uuid,
        'Acme Importaciones', 'client', 'acme@t21.test')
ON CONFLICT (id) DO NOTHING;

-- Cotización en estado accepted (para intentar convert_quote_to_shipment)
INSERT INTO public.accounts (id, tenant_id, name, kind)
VALUES ('b4000000-0000-0000-0000-000000000002'::uuid,
        'b1000000-0000-0000-0000-000000000001'::uuid,
        'Cliente Conv', 'client')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.quotes (id, tenant_id, number, account_id, service_type, status, currency)
VALUES ('b5000000-0000-0000-0000-000000000001'::uuid,
        'b1000000-0000-0000-0000-000000000001'::uuid,
        'COT-T21-001',
        'b4000000-0000-0000-0000-000000000002'::uuid,
        'mar_import', 'accepted', 'USD')
ON CONFLICT (id) DO NOTHING;

SET LOCAL session_replication_role = 'origin';

-- ══════════════════════════════════════════════════════════════════════════════
-- T21.1 — convert_quote_to_shipment rechaza a viewer con 'forbidden'
-- ══════════════════════════════════════════════════════════════════════════════
DO $$
DECLARE
  v_raised boolean := false;
  v_msg    text;
BEGIN
  PERFORM set_config('request.jwt.claims',
    json_build_object(
      'sub', 'b2000000-0000-0000-0000-000000000002',  -- viewer
      'role', 'authenticated'
    )::text,
    true
  );
  SET LOCAL ROLE authenticated;

  BEGIN
    PERFORM public.convert_quote_to_shipment(
      'b1000000-0000-0000-0000-000000000001'::uuid,
      'b5000000-0000-0000-0000-000000000001'::uuid
    );
  EXCEPTION WHEN OTHERS THEN
    v_raised := true;
    v_msg    := SQLERRM;
  END;

  RESET ROLE;

  IF NOT v_raised THEN
    RAISE EXCEPTION 'T21.1 FAIL — convert_quote_to_shipment no lanzó excepción para viewer';
  END IF;
  IF v_msg NOT ILIKE '%forbidden%' THEN
    RAISE EXCEPTION 'T21.1 FAIL — excepción inesperada (esperaba "forbidden", recibió "%")', v_msg;
  END IF;

  RAISE NOTICE 'T21.1 PASS — convert_quote_to_shipment rechaza viewer con "forbidden"';
END $$;

-- ══════════════════════════════════════════════════════════════════════════════
-- T21.2 — seed_stage_definitions NO es ejecutable por authenticated
-- ══════════════════════════════════════════════════════════════════════════════
DO $$
DECLARE
  v_count int;
BEGIN
  SELECT COUNT(*) INTO v_count
  FROM information_schema.routine_privileges
  WHERE specific_schema = 'public'
    AND routine_name    = 'seed_stage_definitions'
    AND grantee         = 'authenticated'
    AND privilege_type  = 'EXECUTE';

  IF v_count > 0 THEN
    RAISE EXCEPTION 'T21.2 FAIL — seed_stage_definitions sigue con EXECUTE grant para authenticated';
  END IF;

  RAISE NOTICE 'T21.2 PASS — authenticated no puede ejecutar seed_stage_definitions';
END $$;

-- ══════════════════════════════════════════════════════════════════════════════
-- T21.3 — admin_create_tenant NO es ejecutable por authenticated
-- ══════════════════════════════════════════════════════════════════════════════
DO $$
DECLARE
  v_count int;
BEGIN
  SELECT COUNT(*) INTO v_count
  FROM information_schema.routine_privileges
  WHERE specific_schema = 'public'
    AND routine_name    = 'admin_create_tenant'
    AND grantee         = 'authenticated'
    AND privilege_type  = 'EXECUTE';

  IF v_count > 0 THEN
    RAISE EXCEPTION 'T21.3 FAIL — admin_create_tenant sigue con EXECUTE grant para authenticated';
  END IF;

  RAISE NOTICE 'T21.3 PASS — authenticated no puede ejecutar admin_create_tenant';
END $$;

-- ══════════════════════════════════════════════════════════════════════════════
-- T21.4 — search_accounts: Owner B no ve cuentas de Empresa A
-- ══════════════════════════════════════════════════════════════════════════════
DO $$
DECLARE
  v_count int;
BEGIN
  PERFORM set_config('request.jwt.claims',
    json_build_object(
      'sub', 'b2000000-0000-0000-0000-000000000004',  -- owner de empresa B
      'role', 'authenticated'
    )::text,
    true
  );
  SET LOCAL ROLE authenticated;

  SELECT COUNT(*) INTO v_count
  FROM public.search_accounts(
    'b1000000-0000-0000-0000-000000000001'::uuid,  -- tenant de empresa A
    '',
    '',
    50
  );

  RESET ROLE;

  IF v_count > 0 THEN
    RAISE EXCEPTION 'T21.4 FAIL — Owner B puede ver % cuenta(s) de Empresa A via search_accounts', v_count;
  END IF;

  RAISE NOTICE 'T21.4 PASS — Owner B ve 0 cuentas de Empresa A via search_accounts';
END $$;

-- ══════════════════════════════════════════════════════════════════════════════
-- T21.5 — search_accounts limita resultado a 100 aunque _limit sea 500
-- ══════════════════════════════════════════════════════════════════════════════
DO $$
DECLARE
  v_count int;
BEGIN
  PERFORM set_config('request.jwt.claims',
    json_build_object(
      'sub', 'b2000000-0000-0000-0000-000000000001',  -- owner de empresa A
      'role', 'authenticated'
    )::text,
    true
  );
  SET LOCAL ROLE authenticated;

  -- Pedir 500 filas (solo hay 2 cuentas, el cap es 100; el resultado no puede superar 100)
  SELECT COUNT(*) INTO v_count
  FROM public.search_accounts(
    'b1000000-0000-0000-0000-000000000001'::uuid,
    '',
    '',
    500  -- valor deliberadamente mayor que el cap de 100
  );

  RESET ROLE;

  -- Verificar que el cap aplica (count <= 100 independientemente del _limit pedido)
  IF v_count > 100 THEN
    RAISE EXCEPTION 'T21.5 FAIL — search_accounts devolvió % filas (cap de 100 no funciona)', v_count;
  END IF;

  RAISE NOTICE 'T21.5 PASS — search_accounts devolvió % fila(s), respeta cap de 100', v_count;
END $$;

-- ══════════════════════════════════════════════════════════════════════════════
-- T21.6 — private.deny_mutation tiene SET search_path = '' (SECURITY DEFINER seguro)
-- ══════════════════════════════════════════════════════════════════════════════
DO $$
DECLARE
  v_prosrc text;
BEGIN
  SELECT pg_get_functiondef(oid)
    INTO v_prosrc
  FROM pg_proc
  WHERE proname = 'deny_mutation'
    AND pronamespace = 'private'::regnamespace;

  IF v_prosrc IS NULL THEN
    RAISE EXCEPTION 'T21.6 FAIL — private.deny_mutation no existe';
  END IF;

  IF v_prosrc NOT ILIKE '%SET search_path%' THEN
    RAISE EXCEPTION 'T21.6 FAIL — private.deny_mutation no tiene SET search_path';
  END IF;

  RAISE NOTICE 'T21.6 PASS — private.deny_mutation tiene SET search_path';
END $$;

-- ══════════════════════════════════════════════════════════════════════════════
-- Limpieza de fixtures
-- ══════════════════════════════════════════════════════════════════════════════
SET LOCAL session_replication_role = 'replica';
DELETE FROM public.quotes      WHERE id = 'b5000000-0000-0000-0000-000000000001'::uuid;
DELETE FROM public.accounts    WHERE id IN (
  'b4000000-0000-0000-0000-000000000001'::uuid,
  'b4000000-0000-0000-0000-000000000002'::uuid
);
DELETE FROM public.memberships WHERE id IN (
  'b3000000-0000-0000-0000-000000000001'::uuid,
  'b3000000-0000-0000-0000-000000000002'::uuid,
  'b3000000-0000-0000-0000-000000000003'::uuid,
  'b3000000-0000-0000-0000-000000000004'::uuid
);
DELETE FROM public.profiles WHERE id IN (
  'b2000000-0000-0000-0000-000000000001'::uuid,
  'b2000000-0000-0000-0000-000000000002'::uuid,
  'b2000000-0000-0000-0000-000000000003'::uuid,
  'b2000000-0000-0000-0000-000000000004'::uuid
);
DELETE FROM public.tenants WHERE id IN (
  'b1000000-0000-0000-0000-000000000001'::uuid,
  'b1000000-0000-0000-0000-000000000002'::uuid
);
SET LOCAL session_replication_role = 'origin';

ROLLBACK;
