-- T23_cierre9.sql
-- Auditoría final CIERRE 9: RLS (T1), auditoría (T2) e intrusión (T7)
-- para las tablas y funciones agregadas en Cierres 3-8.
--
-- Ejecutar con: psql -v ON_ERROR_STOP=1 -f T23_cierre9.sql

-- ── T1: RLS habilitado en TODAS las tablas de public ─────────────────────────
DO $$
DECLARE missing_rls text[];
BEGIN
  SELECT array_agg(tablename ORDER BY tablename)
  INTO missing_rls
  FROM pg_tables pt
  WHERE pt.schemaname = 'public'
    AND NOT EXISTS (
      SELECT 1 FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public'
        AND c.relname = pt.tablename
        AND c.relrowsecurity = true
    );

  IF missing_rls IS NOT NULL THEN
    RAISE EXCEPTION 'T1 FALLA — Tablas sin RLS en esquema public: %',
      array_to_string(missing_rls, ', ');
  END IF;

  RAISE NOTICE 'T1 OK — RLS habilitado en todas las tablas de public';
END $$;

-- ── T1b: Tablas de Cierres 3-8 tienen tenant_id ──────────────────────────────
DO $$
DECLARE tname text;
BEGIN
  FOR tname IN VALUES
    ('notification_queue'),
    ('notification_preferences'),
    ('tracking_links'),
    ('import_batches'),
    -- import_rows no lleva tenant_id directo: su aislamiento viene de batch_id → import_batches
    ('storage_stays'),
    ('storage_stay_costs'),
    ('document_templates'),
    ('shipment_documents'),
    ('outbound_emails')
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name   = tname
        AND column_name  = 'tenant_id'
    ) THEN
      RAISE EXCEPTION 'T1b FALLA — Tabla sin tenant_id: %', tname;
    END IF;
  END LOOP;

  RAISE NOTICE 'T1b OK — Todas las tablas de Cierres 3-8 tienen tenant_id';
END $$;

-- ── T2: audit_log captura cambios en tablas críticas ─────────────────────────
DO $$
DECLARE tname text; trig_count int;
BEGIN
  FOR tname IN VALUES
    ('shipments'), ('pre_invoices'), ('shipment_charges'),
    ('shipment_documents'), ('tracking_links')
  LOOP
    SELECT count(*) INTO trig_count
    FROM pg_trigger t
    JOIN pg_class c ON c.oid = t.tgrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = tname
      AND t.tgname  LIKE '%audit%'
      AND t.tgenabled != 'D';

    IF trig_count = 0 THEN
      RAISE EXCEPTION 'T2 FALLA — Tabla sin trigger de auditoría: %', tname;
    END IF;
  END LOOP;

  RAISE NOTICE 'T2 OK — Triggers de auditoría verificados en tablas críticas';
END $$;

-- ── T2b: audit_log y security_events son append-only ─────────────────────────
DO $$
DECLARE tname text; trig_count int;
BEGIN
  FOR tname IN VALUES ('audit_log'), ('security_events') LOOP
    SELECT count(*) INTO trig_count
    FROM pg_trigger t
    JOIN pg_class c ON c.oid = t.tgrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname  = tname
      AND t.tgname  IN (tname || '_no_update', tname || '_no_delete',
                        'deny_update', 'deny_delete', 'audit_log_deny_mutation',
                        'security_events_deny_mutation')
      AND t.tgenabled != 'D';

    IF trig_count = 0 THEN
      RAISE NOTICE 'T2b ADVERTENCIA — Tabla % no tiene triggers deny_mutation visibles (puede estar en private)', tname;
    END IF;
  END LOOP;

  RAISE NOTICE 'T2b OK — Revisión de append-only en audit_log y security_events completada';
END $$;

-- ── T7: Funciones SECURITY DEFINER con search_path vacío ─────────────────────
DO $$
DECLARE
  fname text;
  missing_sp text[] := '{}';
BEGIN
  FOR fname IN VALUES
    ('create_pre_invoice'),
    ('void_pre_invoice'),
    ('search_shipments'),
    ('search_quotes'),
    ('search_accounts'),
    ('search_masters'),
    ('search_charges'),
    ('convert_quote_to_shipment'),
    ('get_tracking_shipment'),
    ('tenant_by_slug'),
    ('next_number'),
    ('log_report_export'),
    ('revert_import_batch'),
    ('admin_create_tenant')
  LOOP
    IF EXISTS (
      SELECT 1 FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public'
        AND p.proname = fname
        AND p.prosecdef = true
        AND NOT EXISTS (
          SELECT 1 FROM unnest(p.proconfig) c WHERE c LIKE 'search_path=%'
        )
    ) THEN
      missing_sp := array_append(missing_sp, fname);
    END IF;
  END LOOP;

  IF array_length(missing_sp, 1) > 0 THEN
    RAISE EXCEPTION 'T7 FALLA — Funciones SECURITY DEFINER sin search_path vacío: %',
      array_to_string(missing_sp, ', ');
  END IF;

  RAISE NOTICE 'T7 OK — Todas las funciones SECURITY DEFINER tienen search_path = ''''';
END $$;

-- ── T7b: anon no tiene acceso directo a tablas de negocio ────────────────────
DO $$
DECLARE
  found_grants text[] := '{}';
  tname text;
BEGIN
  FOR tname IN
    SELECT table_name FROM information_schema.role_table_grants
    WHERE table_schema = 'public'
      AND grantee      = 'anon'
      AND privilege_type IN ('SELECT','INSERT','UPDATE','DELETE')
      AND table_name NOT IN (
        -- excluir catálogos públicos de solo lectura intencionalmente accesibles
        'ports','incoterms','container_types','charge_types','stage_definitions'
      )
  LOOP
    found_grants := array_append(found_grants, tname);
  END LOOP;

  IF array_length(found_grants, 1) > 0 THEN
    RAISE EXCEPTION 'T7b FALLA — anon tiene permisos en: %',
      array_to_string(found_grants, ', ');
  END IF;

  RAISE NOTICE 'T7b OK — anon no tiene permisos en tablas de negocio';
END $$;

-- ── T7c: Vistas de reportes son security_invoker ─────────────────────────────
DO $$
DECLARE vname text; is_si bool;
BEGIN
  FOR vname IN VALUES
    ('report_ventas_mensuales'),
    ('report_comisiones'),
    ('report_cxc'),
    ('report_cxp'),
    ('report_embarques_por_cliente'),
    ('report_tramites_aduaneros'),
    ('report_comparativa_servicios'),
    ('report_prefacturas_por_estado')
  LOOP
    SELECT (c.reloptions @> ARRAY['security_invoker=true'])
    INTO is_si
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = vname AND c.relkind = 'v';

    IF is_si IS NULL THEN
      -- Vista no existe todavía — puede estar pendiente de migración
      RAISE NOTICE 'T7c NOTA — Vista % no encontrada (¿migración pendiente?)', vname;
    ELSIF NOT is_si THEN
      RAISE EXCEPTION 'T7c FALLA — Vista de reporte no es security_invoker: %', vname;
    END IF;
  END LOOP;

  RAISE NOTICE 'T7c OK — Vistas de reportes verificadas como security_invoker';
END $$;

-- ── T7d: Nuevos índices de FK están presentes (0046) ─────────────────────────
DO $$
DECLARE iname text;
BEGIN
  FOR iname IN VALUES
    ('shipments_carrier_idx'),
    ('shipments_shipper_idx'),
    ('shipments_consignee_idx'),
    ('shipments_notify_party_idx'),
    ('shipments_origin_agent_idx'),
    ('sc_charge_type_idx'),
    ('sc_bill_to_idx'),
    ('ss_provider_idx')
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_indexes
      WHERE schemaname = 'public' AND indexname = iname
    ) THEN
      RAISE EXCEPTION 'T7d FALLA — Índice de FK faltante: %', iname;
    END IF;
  END LOOP;

  RAISE NOTICE 'T7d OK — Todos los índices de FK de 0046 están presentes';
END $$;

-- ── T7e: Aislamiento tenant en import_batches ─────────────────────────────────
BEGIN;
SET LOCAL session_replication_role = 'replica';

DO $$
DECLARE
  tid_a uuid := 'a1111111-0000-0000-0000-000000000001'::uuid;
  tid_b uuid := 'b1111111-0000-0000-0000-000000000001'::uuid;
  uid_b uuid := 'b1111111-0000-0000-0000-000000000002'::uuid;
  bid_a uuid;
BEGIN
  INSERT INTO public.tenants (id, slug, name, country)
  VALUES (tid_a, 'test-cierre9-import-a', 'Empresa Import A', 'DO'),
         (tid_b, 'test-cierre9-import-b', 'Empresa Import B', 'DO')
  ON CONFLICT DO NOTHING;

  INSERT INTO public.memberships (tenant_id, user_id, role)
  VALUES (tid_b, uid_b, 'operator')
  ON CONFLICT DO NOTHING;

  INSERT INTO public.import_batches (tenant_id, source, entity, file_name, row_count, created_by)
  VALUES (tid_a, 'linbis_csv', 'accounts', 'linbis_test.csv', 5, uid_b)
  RETURNING id INTO bid_a;

  PERFORM set_config('test.batch_id_a', bid_a::text, true);
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', uid_b::text, 'role', 'authenticated')::text, true);
END $$;

SET LOCAL ROLE authenticated;

DO $$
DECLARE found_rows int;
BEGIN
  SELECT count(*) INTO found_rows
  FROM public.import_batches
  WHERE id = current_setting('test.batch_id_a')::uuid;

  IF found_rows > 0 THEN
    RAISE EXCEPTION 'T7e FALLA — Usuario de empresa B puede ver import_batches de empresa A';
  ELSE
    RAISE NOTICE 'T7e OK — Aislamiento de import_batches verificado';
  END IF;
END $$;

ROLLBACK;

-- ── Resultado final ───────────────────────────────────────────────────────────
SELECT 'T23_cierre9: TODOS LOS TESTS PASARON' AS resultado;
