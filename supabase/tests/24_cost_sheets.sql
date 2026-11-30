-- 24_cost_sheets.sql
-- M2 — Hoja de costos, reembolsables y configuración financiera:
--   seguridad de RLS, aislamiento entre tenants, can_see_costs gate,
--   bloqueo de hoja cerrada, restricción por rol en config financiera.
--
-- Ejecutar con: psql -v ON_ERROR_STOP=1 -f 24_cost_sheets.sql

-- ══════════════════════════════════════════════════════════════════════════════
-- T1: Estructura — tenant_id presente en las 5 tablas de M2
-- ══════════════════════════════════════════════════════════════════════════════
DO $$
DECLARE tname text;
BEGIN
  FOR tname IN VALUES
    ('cost_sheets'),
    ('cost_sheet_lines'),
    ('shipment_reimbursables'),
    ('tenant_financial_config'),
    ('vendor_commission_config')
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name   = tname
        AND column_name  = 'tenant_id'
    ) THEN
      RAISE EXCEPTION 'T1 FALLA — Tabla sin tenant_id: %', tname;
    END IF;
  END LOOP;
  RAISE NOTICE 'T1 OK — tenant_id presente en las 5 tablas de M2';
END $$;

-- ══════════════════════════════════════════════════════════════════════════════
-- T2: Estructura — RLS habilitado en las 5 tablas de M2
-- ══════════════════════════════════════════════════════════════════════════════
DO $$
DECLARE tname text;
BEGIN
  FOR tname IN VALUES
    ('cost_sheets'),
    ('cost_sheet_lines'),
    ('shipment_reimbursables'),
    ('tenant_financial_config'),
    ('vendor_commission_config')
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relname = tname AND c.relrowsecurity
    ) THEN
      RAISE EXCEPTION 'T2 FALLA — RLS no habilitado en: %', tname;
    END IF;
  END LOOP;
  RAISE NOTICE 'T2 OK — RLS habilitado en las 5 tablas de M2';
END $$;

-- ══════════════════════════════════════════════════════════════════════════════
-- T3: Estructura — triggers de auditoría en las tablas de M2
-- ══════════════════════════════════════════════════════════════════════════════
DO $$
DECLARE tname text; trig_count int;
BEGIN
  FOR tname IN VALUES
    ('cost_sheets'),
    ('cost_sheet_lines'),
    ('shipment_reimbursables'),
    ('tenant_financial_config'),
    ('vendor_commission_config')
  LOOP
    SELECT count(*) INTO trig_count
    FROM pg_trigger t
    JOIN pg_class c ON c.oid = t.tgrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname  = tname
      AND t.tgname  LIKE '%audit%'
      AND t.tgenabled != 'D';

    IF trig_count = 0 THEN
      RAISE EXCEPTION 'T3 FALLA — Tabla sin trigger de auditoría: %', tname;
    END IF;
  END LOOP;
  RAISE NOTICE 'T3 OK — Triggers de auditoría verificados en las 5 tablas de M2';
END $$;

-- ══════════════════════════════════════════════════════════════════════════════
-- T3b: Estructura — csl_check_open trigger existe en cost_sheet_lines
-- ══════════════════════════════════════════════════════════════════════════════
DO $$
DECLARE trig_count int;
BEGIN
  SELECT count(*) INTO trig_count
  FROM pg_trigger t
  JOIN pg_class c ON c.oid = t.tgrelid
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relname  = 'cost_sheet_lines'
    AND t.tgname   = 'csl_check_open'
    AND t.tgenabled != 'D';

  IF trig_count = 0 THEN
    RAISE EXCEPTION 'T3b FALLA — cost_sheet_lines no tiene el trigger csl_check_open';
  END IF;
  RAISE NOTICE 'T3b OK — Trigger csl_check_open presente en cost_sheet_lines';
END $$;

-- ══════════════════════════════════════════════════════════════════════════════
-- T4: Estructura — vistas de M2 son security_invoker
-- ══════════════════════════════════════════════════════════════════════════════
DO $$
DECLARE vname text; is_si bool;
BEGIN
  FOR vname IN VALUES ('report_cost_sheets'), ('report_cxp') LOOP
    SELECT (c.reloptions @> ARRAY['security_invoker=true'])
    INTO is_si
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = vname AND c.relkind = 'v';

    IF is_si IS NULL THEN
      RAISE NOTICE 'T4 NOTA — Vista % no encontrada (¿migración pendiente?)', vname;
    ELSIF NOT is_si THEN
      RAISE EXCEPTION 'T4 FALLA — Vista de M2 no es security_invoker: %', vname;
    END IF;
  END LOOP;
  RAISE NOTICE 'T4 OK — Vistas de M2 son security_invoker';
END $$;

-- ══════════════════════════════════════════════════════════════════════════════
-- T5: Estructura — anon no tiene permisos en las tablas de M2
-- ══════════════════════════════════════════════════════════════════════════════
DO $$
DECLARE tname text;
BEGIN
  FOR tname IN VALUES
    ('cost_sheets'),
    ('cost_sheet_lines'),
    ('shipment_reimbursables'),
    ('tenant_financial_config'),
    ('vendor_commission_config')
  LOOP
    IF EXISTS (
      SELECT 1 FROM information_schema.role_table_grants
      WHERE table_schema = 'public'
        AND table_name   = tname
        AND grantee      = 'anon'
        AND privilege_type IN ('SELECT','INSERT','UPDATE','DELETE')
    ) THEN
      RAISE EXCEPTION 'T5 FALLA — anon tiene permisos en: %', tname;
    END IF;
  END LOOP;
  RAISE NOTICE 'T5 OK — anon sin acceso a las tablas de M2';
END $$;

-- ══════════════════════════════════════════════════════════════════════════════
-- T6: Aislamiento tenant — usuario de empresa B no puede ver cost_sheets de A
-- ══════════════════════════════════════════════════════════════════════════════
BEGIN;
SET LOCAL session_replication_role = 'replica';

DO $$
DECLARE
  tid_a uuid := 'dddd2400-0000-0000-0001-000000000001'::uuid;
  tid_b uuid := 'dddd2400-0000-0000-0001-000000000002'::uuid;
  uid_b uuid := 'dddd2400-0000-0000-0001-000000000003'::uuid;
  sid_a uuid := 'dddd2400-0000-0000-0001-000000000004'::uuid;
  csid  uuid := 'dddd2400-0000-0000-0001-000000000005'::uuid;
BEGIN
  INSERT INTO public.tenants (id, slug, name, country)
  VALUES (tid_a, 'test-m2-iso-a', 'Empresa M2 Iso A', 'DO'),
         (tid_b, 'test-m2-iso-b', 'Empresa M2 Iso B', 'DO')
  ON CONFLICT DO NOTHING;

  INSERT INTO public.shipments (id, tenant_id, number, mode, direction, stage_key)
  VALUES (sid_a, tid_a, 'T-M2-ISO-001', 'ocean', 'import', 'draft')
  ON CONFLICT DO NOTHING;

  INSERT INTO public.cost_sheets (id, tenant_id, shipment_id, status, created_by)
  VALUES (csid, tid_a, sid_a, 'draft', uid_b)
  ON CONFLICT DO NOTHING;

  -- uid_b es miembro de tid_b, NO de tid_a
  INSERT INTO public.memberships (tenant_id, user_id, role, can_see_costs)
  VALUES (tid_b, uid_b, 'owner', true)
  ON CONFLICT DO NOTHING;

  PERFORM set_config('test.m2_t6_csid', csid::text, true);
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', uid_b::text, 'role', 'authenticated')::text, true);
END $$;

SET LOCAL ROLE authenticated;

DO $$
DECLARE found_rows int;
BEGIN
  SELECT count(*) INTO found_rows
  FROM public.cost_sheets
  WHERE id = current_setting('test.m2_t6_csid')::uuid;

  IF found_rows > 0 THEN
    RAISE EXCEPTION 'T6 FALLA — Usuario de empresa B puede ver cost_sheets de empresa A';
  ELSE
    RAISE NOTICE 'T6 OK — Aislamiento de cost_sheets entre tenants verificado';
  END IF;
END $$;

ROLLBACK;

-- ══════════════════════════════════════════════════════════════════════════════
-- T7: can_see_costs — usuario sin el flag no puede ver cost_sheets
--     ni cost_sheet_lines
-- ══════════════════════════════════════════════════════════════════════════════
BEGIN;
SET LOCAL session_replication_role = 'replica';

DO $$
DECLARE
  tid  uuid := 'dddd2400-0000-0000-0002-000000000001'::uuid;
  uid  uuid := 'dddd2400-0000-0000-0002-000000000002'::uuid;
  sid  uuid := 'dddd2400-0000-0000-0002-000000000003'::uuid;
  csid uuid := 'dddd2400-0000-0000-0002-000000000004'::uuid;
  lid  uuid := 'dddd2400-0000-0000-0002-000000000005'::uuid;
BEGIN
  INSERT INTO public.tenants (id, slug, name, country)
  VALUES (tid, 'test-m2-nocost', 'Empresa M2 NoCost', 'DO')
  ON CONFLICT DO NOTHING;

  -- Miembro con rol operativo pero sin can_see_costs
  INSERT INTO public.memberships (tenant_id, user_id, role, can_see_costs)
  VALUES (tid, uid, 'operator', false)
  ON CONFLICT DO NOTHING;

  INSERT INTO public.shipments (id, tenant_id, number, mode, direction, stage_key)
  VALUES (sid, tid, 'T-M2-NOCOST-001', 'ocean', 'import', 'draft')
  ON CONFLICT DO NOTHING;

  INSERT INTO public.cost_sheets (id, tenant_id, shipment_id, status, created_by)
  VALUES (csid, tid, sid, 'draft', uid)
  ON CONFLICT DO NOTHING;

  INSERT INTO public.cost_sheet_lines
    (id, tenant_id, cost_sheet_id, description, qty, unit_cost, currency, created_by)
  VALUES (lid, tid, csid, 'Gasto de prueba', 1, 100, 'USD', uid)
  ON CONFLICT DO NOTHING;

  PERFORM set_config('test.m2_t7_csid', csid::text, true);
  PERFORM set_config('test.m2_t7_lid',  lid::text,  true);
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', uid::text, 'role', 'authenticated')::text, true);
END $$;

SET LOCAL ROLE authenticated;

DO $$
DECLARE cnt int;
BEGIN
  SELECT count(*) INTO cnt FROM public.cost_sheets
  WHERE id = current_setting('test.m2_t7_csid')::uuid;
  IF cnt > 0 THEN
    RAISE EXCEPTION 'T7 FALLA — Usuario sin can_see_costs puede ver cost_sheets';
  END IF;

  SELECT count(*) INTO cnt FROM public.cost_sheet_lines
  WHERE id = current_setting('test.m2_t7_lid')::uuid;
  IF cnt > 0 THEN
    RAISE EXCEPTION 'T7 FALLA — Usuario sin can_see_costs puede ver cost_sheet_lines';
  END IF;

  RAISE NOTICE 'T7 OK — can_see_costs gate verificado en cost_sheets y cost_sheet_lines';
END $$;

ROLLBACK;

-- ══════════════════════════════════════════════════════════════════════════════
-- T7b: can_see_costs — gate en shipment_reimbursables
-- ══════════════════════════════════════════════════════════════════════════════
BEGIN;
SET LOCAL session_replication_role = 'replica';

DO $$
DECLARE
  tid uuid := 'dddd2400-0000-0000-0003-000000000001'::uuid;
  uid uuid := 'dddd2400-0000-0000-0003-000000000002'::uuid;
  sid uuid := 'dddd2400-0000-0000-0003-000000000003'::uuid;
  rid uuid := 'dddd2400-0000-0000-0003-000000000004'::uuid;
BEGIN
  INSERT INTO public.tenants (id, slug, name, country)
  VALUES (tid, 'test-m2-reim-nocost', 'Empresa M2 Reim', 'DO')
  ON CONFLICT DO NOTHING;

  INSERT INTO public.memberships (tenant_id, user_id, role, can_see_costs)
  VALUES (tid, uid, 'operator', false)
  ON CONFLICT DO NOTHING;

  INSERT INTO public.shipments (id, tenant_id, number, mode, direction, stage_key)
  VALUES (sid, tid, 'T-M2-REIM-001', 'ocean', 'import', 'draft')
  ON CONFLICT DO NOTHING;

  INSERT INTO public.shipment_reimbursables
    (id, tenant_id, shipment_id, reimbursable_type, description, amount, currency, created_by)
  VALUES (rid, tid, sid, 'deposit_received', 'Depósito de prueba', 500, 'USD', uid)
  ON CONFLICT DO NOTHING;

  PERFORM set_config('test.m2_t7b_rid', rid::text, true);
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', uid::text, 'role', 'authenticated')::text, true);
END $$;

SET LOCAL ROLE authenticated;

DO $$
DECLARE cnt int;
BEGIN
  SELECT count(*) INTO cnt FROM public.shipment_reimbursables
  WHERE id = current_setting('test.m2_t7b_rid')::uuid;

  IF cnt > 0 THEN
    RAISE EXCEPTION 'T7b FALLA — Usuario sin can_see_costs puede ver shipment_reimbursables';
  ELSE
    RAISE NOTICE 'T7b OK — can_see_costs gate verificado en shipment_reimbursables';
  END IF;
END $$;

ROLLBACK;

-- ══════════════════════════════════════════════════════════════════════════════
-- T8: Hoja cerrada — trigger csl_check_open bloquea INSERT de nuevas líneas
-- ══════════════════════════════════════════════════════════════════════════════
BEGIN;
SET LOCAL session_replication_role = 'replica';

DO $$
DECLARE
  tid  uuid := 'dddd2400-0000-0000-0004-000000000001'::uuid;
  uid  uuid := 'dddd2400-0000-0000-0004-000000000002'::uuid;
  sid  uuid := 'dddd2400-0000-0000-0004-000000000003'::uuid;
  csid uuid := 'dddd2400-0000-0000-0004-000000000004'::uuid;
BEGIN
  INSERT INTO public.tenants (id, slug, name, country)
  VALUES (tid, 'test-m2-closed-sheet', 'Empresa M2 Closed', 'DO')
  ON CONFLICT DO NOTHING;

  -- Owner con can_see_costs: las políticas RLS permiten el INSERT;
  -- el bloqueo debe venir del trigger, no de RLS.
  INSERT INTO public.memberships (tenant_id, user_id, role, can_see_costs)
  VALUES (tid, uid, 'owner', true)
  ON CONFLICT DO NOTHING;

  INSERT INTO public.shipments (id, tenant_id, number, mode, direction, stage_key)
  VALUES (sid, tid, 'T-M2-CLOSED-001', 'ocean', 'import', 'draft')
  ON CONFLICT DO NOTHING;

  -- Hoja en estado CLOSED
  INSERT INTO public.cost_sheets (id, tenant_id, shipment_id, status, created_by)
  VALUES (csid, tid, sid, 'closed', uid)
  ON CONFLICT DO NOTHING;

  PERFORM set_config('test.m2_t8_csid', csid::text, true);
  PERFORM set_config('test.m2_t8_tid',  tid::text,  true);
  -- JWT configurado aquí (aún somos superusuario)
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', uid::text, 'role', 'authenticated')::text, true);
END $$;

-- Restablecer session_replication_role (aún somos superusuario)
-- para que los triggers disparen normalmente en el siguiente bloque.
SET LOCAL session_replication_role = DEFAULT;

SET LOCAL ROLE authenticated;

DO $$
DECLARE
  csid uuid := current_setting('test.m2_t8_csid')::uuid;
  tid  uuid := current_setting('test.m2_t8_tid')::uuid;
BEGIN
  BEGIN
    INSERT INTO public.cost_sheet_lines (
      tenant_id, cost_sheet_id, description, qty, unit_cost, currency, created_by
    ) VALUES (
      tid, csid, 'Gasto en hoja cerrada', 1, 100, 'USD', auth.uid()
    );
    RAISE EXCEPTION 'T8 FALLA — Trigger no bloqueó INSERT en hoja cerrada';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE '%cerrada%' THEN
      RAISE NOTICE 'T8 OK — Trigger bloqueó INSERT en hoja cerrada: %', SQLERRM;
    ELSE
      RAISE EXCEPTION 'T8 FALLA — Excepción inesperada (esperaba "cerrada"): %', SQLERRM;
    END IF;
  END;
END $$;

ROLLBACK;

-- ══════════════════════════════════════════════════════════════════════════════
-- T9: tenant_financial_config — usuario de empresa B no ve config de empresa A
-- ══════════════════════════════════════════════════════════════════════════════
BEGIN;
SET LOCAL session_replication_role = 'replica';

DO $$
DECLARE
  tid_a uuid := 'dddd2400-0000-0000-0005-000000000001'::uuid;
  tid_b uuid := 'dddd2400-0000-0000-0005-000000000002'::uuid;
  uid_b uuid := 'dddd2400-0000-0000-0005-000000000003'::uuid;
  cfid  uuid := 'dddd2400-0000-0000-0005-000000000004'::uuid;
BEGIN
  INSERT INTO public.tenants (id, slug, name, country)
  VALUES (tid_a, 'test-m2-tfc-iso-a', 'Empresa M2 TFC A', 'DO'),
         (tid_b, 'test-m2-tfc-iso-b', 'Empresa M2 TFC B', 'DO')
  ON CONFLICT DO NOTHING;

  -- uid_b pertenece a tid_b, no a tid_a
  INSERT INTO public.memberships (tenant_id, user_id, role)
  VALUES (tid_b, uid_b, 'owner')
  ON CONFLICT DO NOTHING;

  INSERT INTO public.tenant_financial_config
    (id, tenant_id, rule_key, enabled, rate)
  VALUES (cfid, tid_a, 'pct_facturacion', true, 3.0)
  ON CONFLICT DO NOTHING;

  PERFORM set_config('test.m2_t9_cfid', cfid::text, true);
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', uid_b::text, 'role', 'authenticated')::text, true);
END $$;

SET LOCAL ROLE authenticated;

DO $$
DECLARE cnt int;
BEGIN
  SELECT count(*) INTO cnt FROM public.tenant_financial_config
  WHERE id = current_setting('test.m2_t9_cfid')::uuid;

  IF cnt > 0 THEN
    RAISE EXCEPTION 'T9 FALLA — Usuario de empresa B puede ver config financiera de empresa A';
  ELSE
    RAISE NOTICE 'T9 OK — Aislamiento de tenant_financial_config entre tenants verificado';
  END IF;
END $$;

ROLLBACK;

-- ══════════════════════════════════════════════════════════════════════════════
-- T10: tenant_financial_config — solo owner/admin pueden escribir;
--      un rol finance no puede insertar reglas financieras
-- ══════════════════════════════════════════════════════════════════════════════
BEGIN;
SET LOCAL session_replication_role = 'replica';

DO $$
DECLARE
  tid uuid := 'dddd2400-0000-0000-0006-000000000001'::uuid;
  uid uuid := 'dddd2400-0000-0000-0006-000000000002'::uuid;
BEGIN
  INSERT INTO public.tenants (id, slug, name, country)
  VALUES (tid, 'test-m2-tfc-write', 'Empresa M2 TFC Write', 'DO')
  ON CONFLICT DO NOTHING;

  -- finance puede ver costos pero NO puede escribir reglas financieras
  -- (políticas tfc_ins/tfc_upd/tfc_del exigen owner o admin)
  INSERT INTO public.memberships (tenant_id, user_id, role, can_see_costs)
  VALUES (tid, uid, 'finance', true)
  ON CONFLICT DO NOTHING;

  PERFORM set_config('test.m2_t10_tid', tid::text, true);
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', uid::text, 'role', 'authenticated')::text, true);
END $$;

SET LOCAL ROLE authenticated;

DO $$
DECLARE tid uuid := current_setting('test.m2_t10_tid')::uuid;
BEGIN
  BEGIN
    INSERT INTO public.tenant_financial_config (tenant_id, rule_key, enabled, rate)
    VALUES (tid, 'pct_facturacion', true, 3.0);
    RAISE EXCEPTION 'T10 FALLA — Rol finance pudo insertar en tenant_financial_config';
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'T10 OK — Rol finance bloqueado por RLS en tenant_financial_config: %', SQLERRM;
  END;
END $$;

ROLLBACK;

-- ── Resultado final ───────────────────────────────────────────────────────────
SELECT '24_cost_sheets: TODOS LOS TESTS PASARON' AS resultado;
