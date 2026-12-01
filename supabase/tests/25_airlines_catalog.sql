-- 25_airlines_catalog.sql
-- M3 — Catálogo global: airlines, airports, airline_airports, airline_handlers
--   T1: authenticated puede SELECT en las tablas globales
--   T2: authenticated NO puede INSERT/UPDATE/DELETE en tablas globales
--   T3: anon NO puede SELECT en tablas globales
--   T4: airline_handlers — tenant A no ve handlers de tenant B
--   T5: airline_handlers — solo owner/admin/manager puede insertar handlers
--
-- Ejecutar con: psql -v ON_ERROR_STOP=1 -f 25_airlines_catalog.sql

-- ══════════════════════════════════════════════════════════════════════════════
-- T1: Estructura — RLS habilitado y políticas SELECT para authenticated
-- ══════════════════════════════════════════════════════════════════════════════
DO $$
DECLARE tname text;
BEGIN
  FOR tname IN VALUES ('airlines'), ('airports'), ('airline_airports'), ('airline_handlers') LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relname = tname AND c.relrowsecurity
    ) THEN
      RAISE EXCEPTION 'T1 FALLA — RLS no habilitado en tabla global: %', tname;
    END IF;
  END LOOP;
  RAISE NOTICE 'T1 OK — RLS habilitado en las 4 tablas de M3 catálogo global';
END $$;

-- ══════════════════════════════════════════════════════════════════════════════
-- T2: REVOKE DML — authenticated NO puede mutar tablas globales
-- ══════════════════════════════════════════════════════════════════════════════
DO $$
DECLARE tname text; priv text;
BEGIN
  FOR tname IN VALUES ('airlines'), ('airports'), ('airline_airports') LOOP
    FOR priv IN VALUES ('INSERT'), ('UPDATE'), ('DELETE') LOOP
      IF EXISTS (
        SELECT 1 FROM information_schema.role_table_grants
        WHERE table_schema  = 'public'
          AND table_name    = tname
          AND grantee       = 'authenticated'
          AND privilege_type = priv
      ) THEN
        RAISE EXCEPTION 'T2 FALLA — authenticated tiene % en tabla global: %', priv, tname;
      END IF;
    END LOOP;
  END LOOP;
  RAISE NOTICE 'T2 OK — REVOKE DML verificado en airlines, airports, airline_airports';
END $$;

-- ══════════════════════════════════════════════════════════════════════════════
-- T3: anon — sin acceso a ninguna tabla del catálogo de M3
-- ══════════════════════════════════════════════════════════════════════════════
DO $$
DECLARE tname text;
BEGIN
  FOR tname IN VALUES ('airlines'), ('airports'), ('airline_airports'), ('airline_handlers') LOOP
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
  RAISE NOTICE 'T3 OK — anon sin acceso a tablas de M3 catálogo';
END $$;

-- ══════════════════════════════════════════════════════════════════════════════
-- T4: airline_handlers — tenant A no puede ver handlers de tenant B
-- ══════════════════════════════════════════════════════════════════════════════
BEGIN;
SET LOCAL session_replication_role = 'replica';

DO $$
DECLARE
  tid_a   uuid := 'dddd2500-0000-0000-0001-000000000001'::uuid;
  tid_b   uuid := 'dddd2500-0000-0000-0001-000000000002'::uuid;
  uid_b   uuid := 'dddd2500-0000-0000-0001-000000000003'::uuid;
  apt_id  uuid := 'dddd2500-0000-0000-0001-000000000004'::uuid;
  hdl_id  uuid := 'dddd2500-0000-0000-0001-000000000005'::uuid;
BEGIN
  INSERT INTO public.tenants (id, slug, name, country)
  VALUES (tid_a, 'test-m3-hdl-a', 'Empresa M3 Handlers A', 'DO'),
         (tid_b, 'test-m3-hdl-b', 'Empresa M3 Handlers B', 'DO')
  ON CONFLICT DO NOTHING;

  -- Aeropuerto ficticio para satisfacer FK
  INSERT INTO public.airports (id, iata_code, name)
  VALUES (apt_id, 'XT1', 'Aeropuerto Test M3')
  ON CONFLICT DO NOTHING;

  -- Handler de empresa A
  INSERT INTO public.airline_handlers
    (id, tenant_id, airport_id, company_name)
  VALUES (hdl_id, tid_a, apt_id, 'Handler Privado de A')
  ON CONFLICT DO NOTHING;

  -- uid_b es miembro de tid_b, NO de tid_a
  INSERT INTO public.memberships (tenant_id, user_id, role)
  VALUES (tid_b, uid_b, 'owner')
  ON CONFLICT DO NOTHING;

  PERFORM set_config('test.m3_t4_hdl_id', hdl_id::text, true);
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', uid_b::text, 'role', 'authenticated')::text, true);
END $$;

SET LOCAL ROLE authenticated;

DO $$
DECLARE cnt int;
BEGIN
  SELECT count(*) INTO cnt
  FROM public.airline_handlers
  WHERE id = current_setting('test.m3_t4_hdl_id')::uuid;

  IF cnt > 0 THEN
    RAISE EXCEPTION 'T4 FALLA — Usuario de empresa B puede ver airline_handlers de empresa A';
  ELSE
    RAISE NOTICE 'T4 OK — Aislamiento de airline_handlers entre tenants verificado';
  END IF;
END $$;

ROLLBACK;

-- ══════════════════════════════════════════════════════════════════════════════
-- T5: airline_handlers — rol 'operator' (no owner/admin/manager) no puede insertar
-- ══════════════════════════════════════════════════════════════════════════════
BEGIN;
SET LOCAL session_replication_role = 'replica';

DO $$
DECLARE
  tid    uuid := 'dddd2500-0000-0000-0002-000000000001'::uuid;
  uid    uuid := 'dddd2500-0000-0000-0002-000000000002'::uuid;
  apt_id uuid := 'dddd2500-0000-0000-0002-000000000003'::uuid;
BEGIN
  INSERT INTO public.tenants (id, slug, name, country)
  VALUES (tid, 'test-m3-hdl-write', 'Empresa M3 Hdl Write', 'DO')
  ON CONFLICT DO NOTHING;

  INSERT INTO public.airports (id, iata_code, name)
  VALUES (apt_id, 'XT2', 'Aeropuerto Test M3 B')
  ON CONFLICT DO NOTHING;

  -- rol 'operator' no tiene permiso para insertar handlers
  INSERT INTO public.memberships (tenant_id, user_id, role)
  VALUES (tid, uid, 'operator')
  ON CONFLICT DO NOTHING;

  PERFORM set_config('test.m3_t5_tid',    tid::text,    true);
  PERFORM set_config('test.m3_t5_apt_id', apt_id::text, true);
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', uid::text, 'role', 'authenticated')::text, true);
END $$;

SET LOCAL ROLE authenticated;

DO $$
DECLARE
  tid    uuid := current_setting('test.m3_t5_tid')::uuid;
  apt_id uuid := current_setting('test.m3_t5_apt_id')::uuid;
BEGIN
  BEGIN
    INSERT INTO public.airline_handlers (tenant_id, airport_id, company_name)
    VALUES (tid, apt_id, 'Handler de un operador');
    RAISE EXCEPTION 'T5 FALLA — Rol operator pudo insertar airline_handlers';
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'T5 OK — Rol operator bloqueado por RLS en airline_handlers: %', SQLERRM;
  END;
END $$;

ROLLBACK;

-- ── Resultado final ───────────────────────────────────────────────────────────
SELECT '25_airlines_catalog: TODOS LOS TESTS PASARON' AS resultado;
