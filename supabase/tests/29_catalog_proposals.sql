-- 29_catalog_proposals.sql
-- M3 — Catálogo propio por empresa y propuestas al catálogo global:
--   T1: tenant_catalog_entries — tenant A no ve entradas de tenant B
--   T2: catalog_proposals — tenant A no ve propuestas de tenant B
--   T3: catalog_proposals — authenticated NO puede hacer UPDATE (sin política)
--   T4: CHECK status solo acepta valores válidos
--   T5: CHECK entry_type solo acepta valores válidos
--   T6: anon sin acceso a las dos tablas
--   T7: tenant_catalog_entries — UNIQUE(tenant_id, entry_type, code) se respeta
--
-- Ejecutar con: psql -v ON_ERROR_STOP=1 -f 29_catalog_proposals.sql

-- ══════════════════════════════════════════════════════════════════════════════
-- T1: Estructura — RLS habilitado en las 2 tablas
-- ══════════════════════════════════════════════════════════════════════════════
DO $$
DECLARE tname text;
BEGIN
  FOR tname IN VALUES ('tenant_catalog_entries'), ('catalog_proposals') LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relname = tname AND c.relrowsecurity
    ) THEN
      RAISE EXCEPTION 'T1 FALLA — RLS no habilitado en: %', tname;
    END IF;
  END LOOP;
  RAISE NOTICE 'T1 OK — RLS habilitado en las 2 tablas de catálogo M3';
END $$;

-- ══════════════════════════════════════════════════════════════════════════════
-- T2: anon sin acceso
-- ══════════════════════════════════════════════════════════════════════════════
DO $$
DECLARE tname text;
BEGIN
  FOR tname IN VALUES ('tenant_catalog_entries'), ('catalog_proposals') LOOP
    IF EXISTS (
      SELECT 1 FROM information_schema.role_table_grants
      WHERE table_schema  = 'public'
        AND table_name    = tname
        AND grantee       = 'anon'
        AND privilege_type IN ('SELECT','INSERT','UPDATE','DELETE')
    ) THEN
      RAISE EXCEPTION 'T2 FALLA — anon tiene permisos en: %', tname;
    END IF;
  END LOOP;
  RAISE NOTICE 'T2 OK — anon sin acceso a tablas de catálogo M3';
END $$;

-- ══════════════════════════════════════════════════════════════════════════════
-- T3: tenant_catalog_entries — tenant B no ve entradas de tenant A
-- ══════════════════════════════════════════════════════════════════════════════
BEGIN;
SET LOCAL session_replication_role = 'replica';

DO $$
DECLARE
  tid_a  uuid := 'dddd2900-0000-0000-0001-000000000001'::uuid;
  tid_b  uuid := 'dddd2900-0000-0000-0001-000000000002'::uuid;
  uid_b  uuid := 'dddd2900-0000-0000-0001-000000000003'::uuid;
  entry_a uuid := 'dddd2900-0000-0000-0001-000000000004'::uuid;
BEGIN
  INSERT INTO public.tenants (id, slug, name, country)
  VALUES (tid_a, 'test-m3-tce-a', 'Empresa M3 TCE A', 'DO'),
         (tid_b, 'test-m3-tce-b', 'Empresa M3 TCE B', 'DO')
  ON CONFLICT DO NOTHING;

  INSERT INTO public.tenant_catalog_entries
    (id, tenant_id, entry_type, code, name)
  VALUES (entry_a, tid_a, 'airline', 'TEST99', 'Aerolínea Test A')
  ON CONFLICT DO NOTHING;

  INSERT INTO public.memberships (tenant_id, user_id, role)
  VALUES (tid_b, uid_b, 'owner')
  ON CONFLICT DO NOTHING;

  PERFORM set_config('test.m3_t3_entry_a', entry_a::text, true);
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', uid_b::text, 'role', 'authenticated')::text, true);
END $$;

SET LOCAL ROLE authenticated;

DO $$
DECLARE cnt int;
BEGIN
  SELECT count(*) INTO cnt
  FROM public.tenant_catalog_entries
  WHERE id = current_setting('test.m3_t3_entry_a')::uuid;

  IF cnt > 0 THEN
    RAISE EXCEPTION 'T3 FALLA — Usuario de empresa B puede ver tenant_catalog_entries de empresa A';
  ELSE
    RAISE NOTICE 'T3 OK — Aislamiento de tenant_catalog_entries entre tenants verificado';
  END IF;
END $$;

ROLLBACK;

-- ══════════════════════════════════════════════════════════════════════════════
-- T4: catalog_proposals — tenant B no ve propuestas de tenant A
-- ══════════════════════════════════════════════════════════════════════════════
BEGIN;
SET LOCAL session_replication_role = 'replica';

DO $$
DECLARE
  tid_a  uuid := 'dddd2900-0000-0000-0002-000000000001'::uuid;
  tid_b  uuid := 'dddd2900-0000-0000-0002-000000000002'::uuid;
  uid_a  uuid := 'dddd2900-0000-0000-0002-000000000003'::uuid;
  uid_b  uuid := 'dddd2900-0000-0000-0002-000000000004'::uuid;
  prop_a uuid := 'dddd2900-0000-0000-0002-000000000005'::uuid;
BEGIN
  INSERT INTO public.tenants (id, slug, name, country)
  VALUES (tid_a, 'test-m3-cp-a', 'Empresa M3 CP A', 'DO'),
         (tid_b, 'test-m3-cp-b', 'Empresa M3 CP B', 'DO')
  ON CONFLICT DO NOTHING;

  INSERT INTO public.memberships (tenant_id, user_id, role)
  VALUES (tid_a, uid_a, 'owner'),
         (tid_b, uid_b, 'owner')
  ON CONFLICT DO NOTHING;

  INSERT INTO public.catalog_proposals
    (id, tenant_id, entry_type, code, name, created_by)
  VALUES (prop_a, tid_a, 'airline', 'XQ', 'Aerolínea Nueva A', uid_a)
  ON CONFLICT DO NOTHING;

  PERFORM set_config('test.m3_t4_prop_a', prop_a::text, true);
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', uid_b::text, 'role', 'authenticated')::text, true);
END $$;

SET LOCAL ROLE authenticated;

DO $$
DECLARE cnt int;
BEGIN
  SELECT count(*) INTO cnt
  FROM public.catalog_proposals
  WHERE id = current_setting('test.m3_t4_prop_a')::uuid;

  IF cnt > 0 THEN
    RAISE EXCEPTION 'T4 FALLA — Usuario de empresa B puede ver catalog_proposals de empresa A';
  ELSE
    RAISE NOTICE 'T4 OK — Aislamiento de catalog_proposals entre tenants verificado';
  END IF;
END $$;

ROLLBACK;

-- ══════════════════════════════════════════════════════════════════════════════
-- T5: catalog_proposals — authenticated NO puede hacer UPDATE
--     (no hay política UPDATE → RLS deniega por defecto)
-- ══════════════════════════════════════════════════════════════════════════════
BEGIN;
SET LOCAL session_replication_role = 'replica';

DO $$
DECLARE
  tid   uuid := 'dddd2900-0000-0000-0003-000000000001'::uuid;
  uid   uuid := 'dddd2900-0000-0000-0003-000000000002'::uuid;
  prop  uuid := 'dddd2900-0000-0000-0003-000000000003'::uuid;
BEGIN
  INSERT INTO public.tenants (id, slug, name, country)
  VALUES (tid, 'test-m3-cp-upd', 'Empresa M3 CP UPD', 'DO')
  ON CONFLICT DO NOTHING;

  INSERT INTO public.memberships (tenant_id, user_id, role)
  VALUES (tid, uid, 'owner')
  ON CONFLICT DO NOTHING;

  INSERT INTO public.catalog_proposals
    (id, tenant_id, entry_type, name, created_by)
  VALUES (prop, tid, 'airline', 'Propuesta Update Test', uid)
  ON CONFLICT DO NOTHING;

  PERFORM set_config('test.m3_t5_prop', prop::text, true);
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', uid::text, 'role', 'authenticated')::text, true);
END $$;

SET LOCAL ROLE authenticated;

DO $$
DECLARE
  prop  uuid := current_setting('test.m3_t5_prop')::uuid;
  rows_updated int;
BEGIN
  UPDATE public.catalog_proposals
  SET status = 'approved'
  WHERE id = prop;

  GET DIAGNOSTICS rows_updated = ROW_COUNT;

  IF rows_updated > 0 THEN
    RAISE EXCEPTION 'T5 FALLA — authenticated pudo hacer UPDATE en catalog_proposals (% fila(s))', rows_updated;
  ELSE
    RAISE NOTICE 'T5 OK — RLS denegó UPDATE en catalog_proposals (sin política UPDATE para authenticated)';
  END IF;
END $$;

ROLLBACK;

-- ══════════════════════════════════════════════════════════════════════════════
-- T6: CHECK status — solo acepta 'pending', 'approved', 'rejected'
-- ══════════════════════════════════════════════════════════════════════════════
BEGIN;
SET LOCAL session_replication_role = 'replica';

DO $$
DECLARE
  tid uuid := 'dddd2900-0000-0000-0004-000000000001'::uuid;
  uid uuid := 'dddd2900-0000-0000-0004-000000000002'::uuid;
BEGIN
  INSERT INTO public.tenants (id, slug, name, country)
  VALUES (tid, 'test-m3-cp-chk', 'Empresa M3 CP CHK', 'DO')
  ON CONFLICT DO NOTHING;

  BEGIN
    INSERT INTO public.catalog_proposals (tenant_id, entry_type, name, status, created_by)
    VALUES (tid, 'airline', 'Test Status', 'cancelado', uid);
    RAISE EXCEPTION 'T6 FALLA — CHECK no rechazó status inválido';
  EXCEPTION WHEN check_violation THEN
    RAISE NOTICE 'T6 OK — CHECK constraint en status rechazó valor inválido';
  END;
END $$;

ROLLBACK;

-- ══════════════════════════════════════════════════════════════════════════════
-- T7: tenant_catalog_entries — UNIQUE(tenant_id, entry_type, code)
-- ══════════════════════════════════════════════════════════════════════════════
BEGIN;
SET LOCAL session_replication_role = 'replica';

DO $$
DECLARE
  tid uuid := 'dddd2900-0000-0000-0005-000000000001'::uuid;
BEGIN
  INSERT INTO public.tenants (id, slug, name, country)
  VALUES (tid, 'test-m3-tce-uniq', 'Empresa M3 TCE UNIQ', 'DO')
  ON CONFLICT DO NOTHING;

  INSERT INTO public.tenant_catalog_entries (tenant_id, entry_type, code, name)
  VALUES (tid, 'airline', 'DUP', 'Aerolínea Duplicada')
  ON CONFLICT DO NOTHING;

  BEGIN
    INSERT INTO public.tenant_catalog_entries (tenant_id, entry_type, code, name)
    VALUES (tid, 'airline', 'DUP', 'Aerolínea Duplicada 2');
    RAISE EXCEPTION 'T7 FALLA — UNIQUE no rechazó (tenant_id, entry_type, code) duplicado';
  EXCEPTION WHEN unique_violation THEN
    RAISE NOTICE 'T7 OK — UNIQUE(tenant_id, entry_type, code) funciona correctamente';
  END;
END $$;

ROLLBACK;

-- ── Resultado final ───────────────────────────────────────────────────────────
SELECT '29_catalog_proposals: TODOS LOS TESTS PASARON' AS resultado;
