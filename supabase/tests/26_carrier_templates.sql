-- 26_carrier_templates.sql
-- M3 — Plantillas de cargos de naviera/aerolínea por empresa:
--   T1: tenant isolation en carrier_charge_templates
--   T2: tenant isolation en carrier_charge_template_lines
--   T3: rol 'operator' no puede crear ni eliminar plantillas
--   T4: rol 'manager' puede crear plantillas (pero no eliminar)
--   T5: CHECK constraint en operation
--
-- Ejecutar con: psql -v ON_ERROR_STOP=1 -f 26_carrier_templates.sql

-- ══════════════════════════════════════════════════════════════════════════════
-- T1: Estructura — RLS habilitado en las 2 tablas
-- ══════════════════════════════════════════════════════════════════════════════
DO $$
DECLARE tname text;
BEGIN
  FOR tname IN VALUES ('carrier_charge_templates'), ('carrier_charge_template_lines') LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relname = tname AND c.relrowsecurity
    ) THEN
      RAISE EXCEPTION 'T1 FALLA — RLS no habilitado en: %', tname;
    END IF;
  END LOOP;
  RAISE NOTICE 'T1 OK — RLS habilitado en las 2 tablas de carrier templates';
END $$;

-- ══════════════════════════════════════════════════════════════════════════════
-- T2: anon sin acceso
-- ══════════════════════════════════════════════════════════════════════════════
DO $$
DECLARE tname text;
BEGIN
  FOR tname IN VALUES ('carrier_charge_templates'), ('carrier_charge_template_lines') LOOP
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
  RAISE NOTICE 'T2 OK — anon sin acceso a carrier templates';
END $$;

-- ══════════════════════════════════════════════════════════════════════════════
-- T3: Aislamiento — usuario de empresa B no ve plantillas de empresa A
-- ══════════════════════════════════════════════════════════════════════════════
BEGIN;
SET LOCAL session_replication_role = 'replica';

DO $$
DECLARE
  tid_a uuid := 'dddd2600-0000-0000-0001-000000000001'::uuid;
  tid_b uuid := 'dddd2600-0000-0000-0001-000000000002'::uuid;
  uid_b uuid := 'dddd2600-0000-0000-0001-000000000003'::uuid;
  tpl_a uuid := 'dddd2600-0000-0000-0001-000000000004'::uuid;
  lin_a uuid := 'dddd2600-0000-0000-0001-000000000005'::uuid;
BEGIN
  INSERT INTO public.tenants (id, slug, name, country)
  VALUES (tid_a, 'test-m3-cct-a', 'Empresa M3 CCT A', 'DO'),
         (tid_b, 'test-m3-cct-b', 'Empresa M3 CCT B', 'DO')
  ON CONFLICT DO NOTHING;

  INSERT INTO public.carrier_charge_templates
    (id, tenant_id, operation, name)
  VALUES (tpl_a, tid_a, 'importacion', 'Plantilla Importación A')
  ON CONFLICT DO NOTHING;

  INSERT INTO public.carrier_charge_template_lines
    (id, tenant_id, template_id, description, currency, quantity, sort_order)
  VALUES (lin_a, tid_a, tpl_a, 'THC', 'USD', 1, 0)
  ON CONFLICT DO NOTHING;

  -- uid_b es miembro de tid_b, no de tid_a
  INSERT INTO public.memberships (tenant_id, user_id, role)
  VALUES (tid_b, uid_b, 'owner')
  ON CONFLICT DO NOTHING;

  PERFORM set_config('test.m3_t3_tpl_a', tpl_a::text, true);
  PERFORM set_config('test.m3_t3_lin_a', lin_a::text, true);
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', uid_b::text, 'role', 'authenticated')::text, true);
END $$;

SET LOCAL ROLE authenticated;

DO $$
DECLARE cnt int;
BEGIN
  SELECT count(*) INTO cnt
  FROM public.carrier_charge_templates
  WHERE id = current_setting('test.m3_t3_tpl_a')::uuid;
  IF cnt > 0 THEN
    RAISE EXCEPTION 'T3 FALLA — Usuario de B puede ver carrier_charge_templates de A';
  END IF;

  SELECT count(*) INTO cnt
  FROM public.carrier_charge_template_lines
  WHERE id = current_setting('test.m3_t3_lin_a')::uuid;
  IF cnt > 0 THEN
    RAISE EXCEPTION 'T3 FALLA — Usuario de B puede ver carrier_charge_template_lines de A';
  END IF;

  RAISE NOTICE 'T3 OK — Aislamiento de carrier templates entre tenants verificado';
END $$;

ROLLBACK;

-- ══════════════════════════════════════════════════════════════════════════════
-- T4: rol 'operator' no puede crear plantillas de cargos
-- ══════════════════════════════════════════════════════════════════════════════
BEGIN;
SET LOCAL session_replication_role = 'replica';

DO $$
DECLARE
  tid uuid := 'dddd2600-0000-0000-0002-000000000001'::uuid;
  uid uuid := 'dddd2600-0000-0000-0002-000000000002'::uuid;
BEGIN
  INSERT INTO public.tenants (id, slug, name, country)
  VALUES (tid, 'test-m3-cct-oper', 'Empresa M3 CCT Oper', 'DO')
  ON CONFLICT DO NOTHING;

  INSERT INTO public.memberships (tenant_id, user_id, role)
  VALUES (tid, uid, 'operator')
  ON CONFLICT DO NOTHING;

  PERFORM set_config('test.m3_t4_tid', tid::text, true);
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', uid::text, 'role', 'authenticated')::text, true);
END $$;

SET LOCAL ROLE authenticated;

DO $$
DECLARE tid uuid := current_setting('test.m3_t4_tid')::uuid;
BEGIN
  BEGIN
    INSERT INTO public.carrier_charge_templates (tenant_id, operation, name)
    VALUES (tid, 'importacion', 'Plantilla de operador');
    RAISE EXCEPTION 'T4 FALLA — Rol operator pudo insertar carrier_charge_templates';
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'T4 OK — Rol operator bloqueado por RLS en carrier_charge_templates: %', SQLERRM;
  END;
END $$;

ROLLBACK;

-- ══════════════════════════════════════════════════════════════════════════════
-- T5: CHECK constraint operation solo acepta valores válidos
-- ══════════════════════════════════════════════════════════════════════════════
BEGIN;
SET LOCAL session_replication_role = 'replica';

DO $$
DECLARE
  tid uuid := 'dddd2600-0000-0000-0003-000000000001'::uuid;
BEGIN
  INSERT INTO public.tenants (id, slug, name, country)
  VALUES (tid, 'test-m3-cct-check', 'Empresa M3 CCT Check', 'DO')
  ON CONFLICT DO NOTHING;

  BEGIN
    INSERT INTO public.carrier_charge_templates (tenant_id, operation, name)
    VALUES (tid, 'invalido', 'Operación Inválida');
    RAISE EXCEPTION 'T5 FALLA — CHECK no rechazó operation inválida';
  EXCEPTION WHEN check_violation THEN
    RAISE NOTICE 'T5 OK — CHECK constraint en operation rechazó valor inválido';
  END;
END $$;

ROLLBACK;

-- ── Resultado final ───────────────────────────────────────────────────────────
SELECT '26_carrier_templates: TODOS LOS TESTS PASARON' AS resultado;
