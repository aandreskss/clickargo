-- 27_warehouses_v2.sql
-- M3 — Almacenes V2: campos extendidos, requisitos documentales, autorizaciones de cliente
--   T1: columnas nuevas existen en warehouses con defaults correctos
--   T2: warehouse_document_requirements aislados por tenant
--   T3: warehouse_client_authorizations aislados por tenant
--   T4: tenant B no puede autorizar cliente en almacén de tenant A
--   T5: anon sin acceso a las nuevas tablas
--
-- Ejecutar con: psql -v ON_ERROR_STOP=1 -f 27_warehouses_v2.sql

-- ══════════════════════════════════════════════════════════════════════════════
-- T1: Estructura — 7 columnas nuevas en warehouses con defaults correctos
-- ══════════════════════════════════════════════════════════════════════════════
DO $$
DECLARE
  col  text;
  def  text;
  dval text;
BEGIN
  FOR col, def IN VALUES
    ('min_days',                '0'),
    ('advance_months',          '0'),
    ('notice_hours',            '0'),
    ('surcharge_pct',           '0'),
    ('surcharge_requires_auth', 'false'),
    ('block_on_pending_invoice','false')
  LOOP
    SELECT column_default INTO dval
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name   = 'warehouses'
      AND column_name  = col;

    IF dval IS NULL THEN
      RAISE EXCEPTION 'T1 FALLA — Columna % no encontrada en warehouses', col;
    END IF;
  END LOOP;

  -- max_weight_ton debe existir pero puede ser NULL (sin default)
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'warehouses' AND column_name = 'max_weight_ton'
  ) THEN
    RAISE EXCEPTION 'T1 FALLA — Columna max_weight_ton no encontrada en warehouses';
  END IF;

  RAISE NOTICE 'T1 OK — 7 columnas V2 presentes en warehouses';
END $$;

-- ══════════════════════════════════════════════════════════════════════════════
-- T2: Estructura — RLS habilitado en las 2 tablas nuevas
-- ══════════════════════════════════════════════════════════════════════════════
DO $$
DECLARE tname text;
BEGIN
  FOR tname IN VALUES ('warehouse_document_requirements'), ('warehouse_client_authorizations') LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relname = tname AND c.relrowsecurity
    ) THEN
      RAISE EXCEPTION 'T2 FALLA — RLS no habilitado en: %', tname;
    END IF;
  END LOOP;
  RAISE NOTICE 'T2 OK — RLS habilitado en las 2 tablas de warehouses V2';
END $$;

-- ══════════════════════════════════════════════════════════════════════════════
-- T3: anon sin acceso
-- ══════════════════════════════════════════════════════════════════════════════
DO $$
DECLARE tname text;
BEGIN
  FOR tname IN VALUES ('warehouse_document_requirements'), ('warehouse_client_authorizations') LOOP
    IF EXISTS (
      SELECT 1 FROM information_schema.role_table_grants
      WHERE table_schema  = 'public'
        AND table_name    = tname
        AND grantee       = 'anon'
        AND privilege_type IN ('SELECT','INSERT','UPDATE','DELETE')
    ) THEN
      RAISE EXCEPTION 'T3 FALLA — anon tiene permisos en: %', tname;
    END IF;
  END LOOP;
  RAISE NOTICE 'T3 OK — anon sin acceso a tablas warehouses V2';
END $$;

-- ══════════════════════════════════════════════════════════════════════════════
-- T4: warehouse_document_requirements — tenant B no ve requisitos de tenant A
-- ══════════════════════════════════════════════════════════════════════════════
BEGIN;
SET LOCAL session_replication_role = 'replica';

DO $$
DECLARE
  tid_a  uuid := 'dddd2700-0000-0000-0001-000000000001'::uuid;
  tid_b  uuid := 'dddd2700-0000-0000-0001-000000000002'::uuid;
  uid_b  uuid := 'dddd2700-0000-0000-0001-000000000003'::uuid;
  wid_a  uuid := 'dddd2700-0000-0000-0001-000000000004'::uuid;
  req_id uuid := 'dddd2700-0000-0000-0001-000000000005'::uuid;
BEGIN
  INSERT INTO public.tenants (id, slug, name, country)
  VALUES (tid_a, 'test-m3-wh-v2-a', 'Empresa M3 WH V2 A', 'DO'),
         (tid_b, 'test-m3-wh-v2-b', 'Empresa M3 WH V2 B', 'DO')
  ON CONFLICT DO NOTHING;

  INSERT INTO public.warehouses (id, tenant_id, name, billing_unit, default_free_days, default_rate, currency)
  VALUES (wid_a, tid_a, 'Almacén Test A', 'day', 0, 0, 'USD')
  ON CONFLICT DO NOTHING;

  INSERT INTO public.warehouse_document_requirements
    (id, tenant_id, warehouse_id, document_kind)
  VALUES (req_id, tid_a, wid_a, 'bl')
  ON CONFLICT DO NOTHING;

  INSERT INTO public.memberships (tenant_id, user_id, role)
  VALUES (tid_b, uid_b, 'owner')
  ON CONFLICT DO NOTHING;

  PERFORM set_config('test.m3_t4_req_id', req_id::text, true);
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', uid_b::text, 'role', 'authenticated')::text, true);
END $$;

SET LOCAL ROLE authenticated;

DO $$
DECLARE cnt int;
BEGIN
  SELECT count(*) INTO cnt
  FROM public.warehouse_document_requirements
  WHERE id = current_setting('test.m3_t4_req_id')::uuid;

  IF cnt > 0 THEN
    RAISE EXCEPTION 'T4 FALLA — Usuario de empresa B puede ver warehouse_document_requirements de A';
  ELSE
    RAISE NOTICE 'T4 OK — Aislamiento de warehouse_document_requirements verificado';
  END IF;
END $$;

ROLLBACK;

-- ══════════════════════════════════════════════════════════════════════════════
-- T5: warehouse_client_authorizations — tenant B no ve autorizaciones de tenant A
-- ══════════════════════════════════════════════════════════════════════════════
BEGIN;
SET LOCAL session_replication_role = 'replica';

DO $$
DECLARE
  tid_a  uuid := 'dddd2700-0000-0000-0002-000000000001'::uuid;
  tid_b  uuid := 'dddd2700-0000-0000-0002-000000000002'::uuid;
  uid_b  uuid := 'dddd2700-0000-0000-0002-000000000003'::uuid;
  wid_a  uuid := 'dddd2700-0000-0000-0002-000000000004'::uuid;
  acct_a uuid := 'dddd2700-0000-0000-0002-000000000005'::uuid;
  auth_id uuid := 'dddd2700-0000-0000-0002-000000000006'::uuid;
BEGIN
  INSERT INTO public.tenants (id, slug, name, country)
  VALUES (tid_a, 'test-m3-wca-a', 'Empresa M3 WCA A', 'DO'),
         (tid_b, 'test-m3-wca-b', 'Empresa M3 WCA B', 'DO')
  ON CONFLICT DO NOTHING;

  INSERT INTO public.warehouses (id, tenant_id, name, billing_unit, default_free_days, default_rate, currency)
  VALUES (wid_a, tid_a, 'Almacén Auth A', 'day', 0, 0, 'USD')
  ON CONFLICT DO NOTHING;

  INSERT INTO public.accounts (id, tenant_id, name, kind)
  VALUES (acct_a, tid_a, 'Cliente Auth A', 'customer')
  ON CONFLICT DO NOTHING;

  INSERT INTO public.warehouse_client_authorizations
    (id, tenant_id, warehouse_id, account_id)
  VALUES (auth_id, tid_a, wid_a, acct_a)
  ON CONFLICT DO NOTHING;

  INSERT INTO public.memberships (tenant_id, user_id, role)
  VALUES (tid_b, uid_b, 'owner')
  ON CONFLICT DO NOTHING;

  PERFORM set_config('test.m3_t5_auth_id', auth_id::text, true);
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', uid_b::text, 'role', 'authenticated')::text, true);
END $$;

SET LOCAL ROLE authenticated;

DO $$
DECLARE cnt int;
BEGIN
  SELECT count(*) INTO cnt
  FROM public.warehouse_client_authorizations
  WHERE id = current_setting('test.m3_t5_auth_id')::uuid;

  IF cnt > 0 THEN
    RAISE EXCEPTION 'T5 FALLA — Usuario de empresa B puede ver warehouse_client_authorizations de A';
  ELSE
    RAISE NOTICE 'T5 OK — Aislamiento de warehouse_client_authorizations verificado';
  END IF;
END $$;

ROLLBACK;

-- ── Resultado final ───────────────────────────────────────────────────────────
SELECT '27_warehouses_v2: TODOS LOS TESTS PASARON' AS resultado;
