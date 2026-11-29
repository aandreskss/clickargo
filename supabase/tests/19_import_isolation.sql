-- 19_import_isolation.sql
-- Test: Seguridad del importador CSV (Fase J).
-- T1: Aislamiento multi-tenant en import_batches
-- T2: anon no puede SELECT en import_batches ni import_rows
-- T3: revert_import_batch lanza 'unauthorized' si el llamante no es owner/admin
-- T4 (estructural): external_source/external_id existen en accounts, quotes, shipments
-- T5 (estructural): partial unique indexes existen en information_schema
-- T6: revert_import_batch lanza error si batch.status != 'imported'
-- T7: re-importar CSV con mismo external_id no crea duplicados (partial unique index)

BEGIN;
SET LOCAL session_replication_role = 'replica';

-- ── Fixtures ──────────────────────────────────────────────────────────────────

-- Dos tenants
INSERT INTO public.tenants (id, name, slug, country, status)
VALUES
  ('ffff0001-0000-0000-0000-000000000001', 'Import Alfa',  'ialfa', 'DO', 'active'),
  ('ffff0001-0000-0000-0000-000000000002', 'Import Beta',  'ibeta', 'DO', 'active')
ON CONFLICT DO NOTHING;

-- Tres usuarios auth
INSERT INTO auth.users (id, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, aud, role)
VALUES
  ('ffff0002-0000-0000-0000-000000000001', 'owner_a@imp.com',    'x', NOW(), '{}', '{}', 'authenticated', 'authenticated'),
  ('ffff0002-0000-0000-0000-000000000002', 'operator_a@imp.com', 'x', NOW(), '{}', '{}', 'authenticated', 'authenticated'),
  ('ffff0002-0000-0000-0000-000000000003', 'owner_b@imp.com',    'x', NOW(), '{}', '{}', 'authenticated', 'authenticated')
ON CONFLICT DO NOTHING;

INSERT INTO public.profiles (id, full_name)
VALUES
  ('ffff0002-0000-0000-0000-000000000001', 'Owner Import Alfa'),
  ('ffff0002-0000-0000-0000-000000000002', 'Operator Import Alfa'),
  ('ffff0002-0000-0000-0000-000000000003', 'Owner Import Beta')
ON CONFLICT DO NOTHING;

-- Membresías
INSERT INTO public.memberships (id, tenant_id, user_id, role, is_active, can_see_costs)
VALUES
  ('ffff0003-0000-0000-0000-000000000001', 'ffff0001-0000-0000-0000-000000000001', 'ffff0002-0000-0000-0000-000000000001', 'owner',    true, true),
  ('ffff0003-0000-0000-0000-000000000002', 'ffff0001-0000-0000-0000-000000000001', 'ffff0002-0000-0000-0000-000000000002', 'operator', true, false),
  ('ffff0003-0000-0000-0000-000000000003', 'ffff0001-0000-0000-0000-000000000002', 'ffff0002-0000-0000-0000-000000000003', 'owner',    true, true)
ON CONFLICT DO NOTHING;

-- Lote de importación de Tenant Alfa (creado por owner_a)
INSERT INTO public.import_batches (id, tenant_id, source, entity, file_name, status, row_count, created_by)
VALUES
  ('ffff0004-0000-0000-0000-000000000001', 'ffff0001-0000-0000-0000-000000000001', 'linbis_csv', 'accounts', 'cuentas.csv', 'imported', 3, 'ffff0002-0000-0000-0000-000000000001'),
  ('ffff0004-0000-0000-0000-000000000002', 'ffff0001-0000-0000-0000-000000000002', 'linbis_csv', 'accounts', 'cuentas-b.csv', 'imported', 1, 'ffff0002-0000-0000-0000-000000000003')
ON CONFLICT DO NOTHING;

-- Filas del lote de Alfa
INSERT INTO public.import_rows (id, batch_id, row_number, status, external_id, created_record_id)
VALUES
  ('ffff0005-0000-0000-0000-000000000001', 'ffff0004-0000-0000-0000-000000000001', 1, 'ok', 'LINB-001', NULL),
  ('ffff0005-0000-0000-0000-000000000002', 'ffff0004-0000-0000-0000-000000000001', 2, 'ok', 'LINB-002', NULL),
  ('ffff0005-0000-0000-0000-000000000003', 'ffff0004-0000-0000-0000-000000000001', 3, 'error', 'LINB-003', NULL)
ON CONFLICT DO NOTHING;

-- Cuenta con external_id para T7
INSERT INTO public.accounts (id, tenant_id, kind, name, external_source, external_id)
VALUES
  ('ffff0006-0000-0000-0000-000000000001', 'ffff0001-0000-0000-0000-000000000001', 'customer', 'Cliente importado', 'linbis_csv', 'LINB-EXT-001')
ON CONFLICT DO NOTHING;

-- ── T4 (estructural): columnas external_source/external_id existen ─────────────
DO $$
DECLARE missing text;
BEGIN
  FOR missing IN
    SELECT t.tbl || '.' || col FROM
      (VALUES
        ('accounts',  'external_source'),
        ('accounts',  'external_id'),
        ('quotes',    'external_source'),
        ('quotes',    'external_id'),
        ('shipments', 'external_source'),
        ('shipments', 'external_id')
      ) t(tbl, col)
    WHERE NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name   = t.tbl
        AND column_name  = t.col
    )
  LOOP
    RAISE EXCEPTION 'T4 FAIL: columna "%" no existe', missing;
  END LOOP;
  RAISE NOTICE 'T4 PASS: external_source/external_id existen en accounts, quotes, shipments';
END $$;

-- ── T5 (estructural): partial unique indexes existen ─────────────────────────
DO $$
DECLARE missing text;
BEGIN
  FOR missing IN
    SELECT idx.name FROM
      (VALUES
        ('uniq_accounts_external'),
        ('uniq_quotes_external'),
        ('uniq_shipments_external')
      ) idx(name)
    WHERE NOT EXISTS (
      SELECT 1 FROM pg_indexes
      WHERE schemaname = 'public' AND indexname = idx.name
    )
  LOOP
    RAISE EXCEPTION 'T5 FAIL: índice "%" no existe', missing;
  END LOOP;
  RAISE NOTICE 'T5 PASS: partial unique indexes existen para accounts, quotes, shipments';
END $$;

-- ── T1: Aislamiento — owner_a no ve batches de Tenant Beta ───────────────────
DO $$
DECLARE cnt int;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object(
    'sub', 'ffff0002-0000-0000-0000-000000000001', 'role', 'authenticated'
  )::text, true);
  SET LOCAL ROLE authenticated;

  SELECT COUNT(*) INTO cnt FROM public.import_batches
  WHERE tenant_id = 'ffff0001-0000-0000-0000-000000000002';
  ASSERT cnt = 0, 'T1 FAIL: owner_a ve batches de Tenant Beta, cnt=' || cnt;

  RAISE NOTICE 'T1 PASS: owner_a no ve import_batches de Tenant Beta';
END $$;

SET LOCAL session_replication_role = 'replica';

-- ── T2: anon no tiene SELECT en import_batches ni import_rows ────────────────
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.role_table_grants
    WHERE table_schema = 'public'
      AND table_name IN ('import_batches', 'import_rows')
      AND grantee = 'anon'
      AND privilege_type = 'SELECT'
  ) THEN
    RAISE EXCEPTION 'T2 FAIL: anon tiene SELECT en import_batches o import_rows';
  END IF;
  RAISE NOTICE 'T2 PASS: anon no tiene SELECT en import_batches ni import_rows';
END $$;

-- ── T3: revert_import_batch lanza 'unauthorized' para non-owner ──────────────
DO $$
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object(
    'sub', 'ffff0002-0000-0000-0000-000000000002', 'role', 'authenticated'
  )::text, true);
  SET LOCAL ROLE authenticated;

  BEGIN
    PERFORM public.revert_import_batch('ffff0004-0000-0000-0000-000000000001');
    RAISE EXCEPTION 'T3 FAIL: revert_import_batch no lanzó excepción para operator sin rol owner/admin';
  EXCEPTION
    WHEN OTHERS THEN
      IF SQLERRM LIKE '%unauthorized%' OR SQLERRM LIKE '%unauthorized%' THEN
        RAISE NOTICE 'T3 PASS: revert_import_batch lanza unauthorized para operator';
      ELSE
        RAISE EXCEPTION 'T3 FAIL: excepción inesperada: %', SQLERRM;
      END IF;
  END;
END $$;

SET LOCAL session_replication_role = 'replica';

-- ── T6: revert_import_batch lanza error si status != 'imported' ──────────────
DO $$
DECLARE v_batch_id uuid := 'ffff0004-0000-0000-0000-000000000001';
BEGIN
  -- Cambiar status a 'reverted' para simular ya revertido
  UPDATE public.import_batches SET status = 'reverted' WHERE id = v_batch_id;

  PERFORM set_config('request.jwt.claims', json_build_object(
    'sub', 'ffff0002-0000-0000-0000-000000000001', 'role', 'authenticated'
  )::text, true);
  SET LOCAL ROLE authenticated;

  BEGIN
    PERFORM public.revert_import_batch(v_batch_id);
    RAISE EXCEPTION 'T6 FAIL: revert_import_batch no lanzó error para batch con status=reverted';
  EXCEPTION
    WHEN OTHERS THEN
      IF SQLERRM LIKE '%not in imported state%' THEN
        RAISE NOTICE 'T6 PASS: revert_import_batch lanza error para batch no importado';
      ELSE
        RAISE EXCEPTION 'T6 FAIL: excepción inesperada: %', SQLERRM;
      END IF;
  END;
END $$;

SET LOCAL session_replication_role = 'replica';

-- ── T7: external_id uniqueness — no se puede insertar duplicado ──────────────
DO $$
DECLARE ok boolean := false;
BEGIN
  BEGIN
    INSERT INTO public.accounts (id, tenant_id, kind, name, external_source, external_id)
    VALUES (gen_random_uuid(), 'ffff0001-0000-0000-0000-000000000001', 'customer', 'Duplicado', 'linbis_csv', 'LINB-EXT-001');
  EXCEPTION
    WHEN unique_violation THEN
      ok := true;
  END;

  ASSERT ok, 'T7 FAIL: se pudo insertar una cuenta con external_id duplicado';
  RAISE NOTICE 'T7 PASS: partial unique index bloquea duplicados por external_id';
END $$;

ROLLBACK;

SELECT '19_import_isolation: OK' AS resultado;
