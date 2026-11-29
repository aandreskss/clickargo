-- T20_cierre2_views.sql
-- CIERRE 2 — Seguridad de vistas
-- Verifica:
--   T20.1  quote_totals tiene security_invoker = true (tras 0036)
--   T20.2  authenticated solo tiene SELECT sobre quote_totals (sin DML)
--   T20.3  Aislamiento cross-tenant: usuario de empresa B no ve filas de empresa A
--   T20.4  Rol customer bloqueado en quote_totals (no es miembro del tenant)
-- Prerequisito: 0036_security_views.sql aplicada.
-- Ejecutar con: supabase db test  (psql -v ON_ERROR_STOP=1)

BEGIN;

-- ══════════════════════════════════════════════════════════════════════════════
-- Fixtures de test
-- ══════════════════════════════════════════════════════════════════════════════

-- Crear dos tenants de prueba
SET LOCAL session_replication_role = 'replica';

INSERT INTO public.tenants (id, slug, name, country)
VALUES
  ('a1000000-0000-0000-0000-000000000001'::uuid, 't20-empresa-a', 'Empresa A T20', 'DO'),
  ('a1000000-0000-0000-0000-000000000002'::uuid, 't20-empresa-b', 'Empresa B T20', 'DO')
ON CONFLICT (id) DO NOTHING;

-- Usuarios ficticios (no necesitan estar en auth.users para SET LOCAL ROLE)
-- Empresa A: usuario propietario
-- Empresa B: usuario propietario
INSERT INTO public.profiles (id, email, full_name)
VALUES
  ('a2000000-0000-0000-0000-000000000001'::uuid, 'owner-a@t20.test', 'Owner A'),
  ('a2000000-0000-0000-0000-000000000002'::uuid, 'owner-b@t20.test', 'Owner B')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.memberships (id, tenant_id, user_id, role, is_active, can_see_costs)
VALUES
  ('a3000000-0000-0000-0000-000000000001'::uuid,
   'a1000000-0000-0000-0000-000000000001'::uuid,
   'a2000000-0000-0000-0000-000000000001'::uuid,
   'owner', true, true),
  ('a3000000-0000-0000-0000-000000000002'::uuid,
   'a1000000-0000-0000-0000-000000000002'::uuid,
   'a2000000-0000-0000-0000-000000000002'::uuid,
   'owner', true, true)
ON CONFLICT (id) DO NOTHING;

-- Cuenta y cotización de empresa A
INSERT INTO public.accounts (id, tenant_id, name, kind)
VALUES ('a4000000-0000-0000-0000-000000000001'::uuid,
        'a1000000-0000-0000-0000-000000000001'::uuid,
        'Cliente A', 'client')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.quotes (id, tenant_id, number, account_id, service_type, status, currency)
VALUES ('a5000000-0000-0000-0000-000000000001'::uuid,
        'a1000000-0000-0000-0000-000000000001'::uuid,
        'COT-T20-001',
        'a4000000-0000-0000-0000-000000000001'::uuid,
        'mar_import', 'draft', 'USD')
ON CONFLICT (id) DO NOTHING;

SET LOCAL session_replication_role = 'origin';

-- ══════════════════════════════════════════════════════════════════════════════
-- T20.1 — quote_totals declara security_invoker = true
-- ══════════════════════════════════════════════════════════════════════════════
DO $$
DECLARE
  v_opts text;
BEGIN
  SELECT pg_get_viewdef('public.quote_totals'::regclass, true)
    INTO v_opts;

  -- La definición de la vista debe incluir la opción security_invoker
  -- Verificamos via pg_class options
  SELECT array_to_string(reloptions, ',')
    INTO v_opts
  FROM pg_class
  WHERE relname = 'quote_totals'
    AND relnamespace = 'public'::regnamespace;

  IF v_opts IS NULL OR v_opts NOT ILIKE '%security_invoker=true%' THEN
    RAISE EXCEPTION 'T20.1 FAIL — quote_totals no tiene security_invoker=true (options: %)', COALESCE(v_opts, 'NULL');
  END IF;

  RAISE NOTICE 'T20.1 PASS — quote_totals tiene security_invoker=true';
END $$;

-- ══════════════════════════════════════════════════════════════════════════════
-- T20.2 — authenticated solo tiene SELECT sobre quote_totals (sin DML)
-- ══════════════════════════════════════════════════════════════════════════════
DO $$
DECLARE
  v_has_select   boolean := false;
  v_has_insert   boolean := false;
  v_has_update   boolean := false;
  v_has_delete   boolean := false;
  v_has_truncate boolean := false;
BEGIN
  SELECT
    bool_or(privilege_type = 'SELECT'),
    bool_or(privilege_type = 'INSERT'),
    bool_or(privilege_type = 'UPDATE'),
    bool_or(privilege_type = 'DELETE'),
    bool_or(privilege_type = 'TRUNCATE')
  INTO v_has_select, v_has_insert, v_has_update, v_has_delete, v_has_truncate
  FROM information_schema.role_table_grants
  WHERE table_schema = 'public'
    AND table_name   = 'quote_totals'
    AND grantee      = 'authenticated';

  IF NOT v_has_select THEN
    RAISE EXCEPTION 'T20.2 FAIL — authenticated no tiene SELECT en quote_totals';
  END IF;
  IF v_has_insert OR v_has_update OR v_has_delete OR v_has_truncate THEN
    RAISE EXCEPTION 'T20.2 FAIL — authenticated tiene DML en quote_totals (insert=%, update=%, delete=%, truncate=%)',
      v_has_insert, v_has_update, v_has_delete, v_has_truncate;
  END IF;

  RAISE NOTICE 'T20.2 PASS — authenticated solo tiene SELECT en quote_totals';
END $$;

-- ══════════════════════════════════════════════════════════════════════════════
-- T20.3 — Aislamiento cross-tenant: Owner B no ve filas de Empresa A
-- ══════════════════════════════════════════════════════════════════════════════
DO $$
DECLARE
  v_count int;
BEGIN
  -- Simular sesión de Owner B
  PERFORM set_config('request.jwt.claims',
    json_build_object(
      'sub', 'a2000000-0000-0000-0000-000000000002',
      'role', 'authenticated'
    )::text,
    true
  );
  SET LOCAL ROLE authenticated;

  SELECT COUNT(*) INTO v_count
  FROM public.quote_totals
  WHERE tenant_id = 'a1000000-0000-0000-0000-000000000001'::uuid;

  RESET ROLE;

  IF v_count > 0 THEN
    RAISE EXCEPTION 'T20.3 FAIL — Owner B puede ver % filas de Empresa A en quote_totals', v_count;
  END IF;

  RAISE NOTICE 'T20.3 PASS — Owner B ve 0 filas de Empresa A en quote_totals';
END $$;

-- ══════════════════════════════════════════════════════════════════════════════
-- T20.4 — Owner A ve sus propias filas en quote_totals
-- ══════════════════════════════════════════════════════════════════════════════
DO $$
DECLARE
  v_count int;
BEGIN
  PERFORM set_config('request.jwt.claims',
    json_build_object(
      'sub', 'a2000000-0000-0000-0000-000000000001',
      'role', 'authenticated'
    )::text,
    true
  );
  SET LOCAL ROLE authenticated;

  SELECT COUNT(*) INTO v_count
  FROM public.quote_totals
  WHERE tenant_id = 'a1000000-0000-0000-0000-000000000001'::uuid;

  RESET ROLE;

  IF v_count = 0 THEN
    RAISE EXCEPTION 'T20.4 FAIL — Owner A no puede ver sus propias filas en quote_totals';
  END IF;

  RAISE NOTICE 'T20.4 PASS — Owner A ve % fila(s) propia(s) en quote_totals', v_count;
END $$;

-- ══════════════════════════════════════════════════════════════════════════════
-- T20.5 — shipment_margin no tiene DML grants para authenticated
-- ══════════════════════════════════════════════════════════════════════════════
DO $$
DECLARE
  v_has_insert   boolean := false;
  v_has_update   boolean := false;
  v_has_delete   boolean := false;
BEGIN
  SELECT
    bool_or(privilege_type = 'INSERT'),
    bool_or(privilege_type = 'UPDATE'),
    bool_or(privilege_type = 'DELETE')
  INTO v_has_insert, v_has_update, v_has_delete
  FROM information_schema.role_table_grants
  WHERE table_schema = 'public'
    AND table_name   = 'shipment_margin'
    AND grantee      = 'authenticated';

  IF v_has_insert OR v_has_update OR v_has_delete THEN
    RAISE EXCEPTION 'T20.5 FAIL — authenticated tiene DML en shipment_margin';
  END IF;

  RAISE NOTICE 'T20.5 PASS — shipment_margin sin DML grants para authenticated';
END $$;

-- ══════════════════════════════════════════════════════════════════════════════
-- Limpieza de fixtures
-- ══════════════════════════════════════════════════════════════════════════════
SET LOCAL session_replication_role = 'replica';
DELETE FROM public.quotes      WHERE id = 'a5000000-0000-0000-0000-000000000001'::uuid;
DELETE FROM public.accounts    WHERE id = 'a4000000-0000-0000-0000-000000000001'::uuid;
DELETE FROM public.memberships WHERE id IN (
  'a3000000-0000-0000-0000-000000000001'::uuid,
  'a3000000-0000-0000-0000-000000000002'::uuid
);
DELETE FROM public.profiles    WHERE id IN (
  'a2000000-0000-0000-0000-000000000001'::uuid,
  'a2000000-0000-0000-0000-000000000002'::uuid
);
DELETE FROM public.tenants     WHERE id IN (
  'a1000000-0000-0000-0000-000000000001'::uuid,
  'a1000000-0000-0000-0000-000000000002'::uuid
);
SET LOCAL session_replication_role = 'origin';

ROLLBACK;
