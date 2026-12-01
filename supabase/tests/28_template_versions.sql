-- 28_template_versions.sql
-- M3 — Plantillas de documentos V2: versiones, FK en shipment_documents
--   T1: template_versions aislados por tenant
--   T2: tenant B no puede ver versiones de tenant A
--   T3: CHECK constraint tv_has_content (blocks o docx_path requerido)
--   T4: UNIQUE(template_id, version_number) se respeta
--   T5: anon sin acceso a template_versions
--   T6: columnas V2 en document_templates existen
--   T7: template_version_id existe en shipment_documents
--
-- Ejecutar con: psql -v ON_ERROR_STOP=1 -f 28_template_versions.sql

-- ══════════════════════════════════════════════════════════════════════════════
-- T1: Estructura — RLS habilitado en template_versions
-- ══════════════════════════════════════════════════════════════════════════════
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = 'template_versions' AND c.relrowsecurity
  ) THEN
    RAISE EXCEPTION 'T1 FALLA — RLS no habilitado en template_versions';
  END IF;
  RAISE NOTICE 'T1 OK — RLS habilitado en template_versions';
END $$;

-- ══════════════════════════════════════════════════════════════════════════════
-- T2: Estructura — anon sin acceso
-- ══════════════════════════════════════════════════════════════════════════════
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.role_table_grants
    WHERE table_schema  = 'public'
      AND table_name    = 'template_versions'
      AND grantee       = 'anon'
      AND privilege_type IN ('SELECT','INSERT','UPDATE','DELETE')
  ) THEN
    RAISE EXCEPTION 'T2 FALLA — anon tiene permisos en template_versions';
  END IF;
  RAISE NOTICE 'T2 OK — anon sin acceso a template_versions';
END $$;

-- ══════════════════════════════════════════════════════════════════════════════
-- T3: Columnas V2 en document_templates
-- ══════════════════════════════════════════════════════════════════════════════
DO $$
DECLARE col text;
BEGIN
  FOR col IN VALUES ('current_version_id'), ('allow_docx_upload'), ('field_dictionary') LOOP
    IF NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name   = 'document_templates'
        AND column_name  = col
    ) THEN
      RAISE EXCEPTION 'T3 FALLA — Columna % no encontrada en document_templates', col;
    END IF;
  END LOOP;
  RAISE NOTICE 'T3 OK — Columnas V2 presentes en document_templates';
END $$;

-- ══════════════════════════════════════════════════════════════════════════════
-- T4: template_version_id existe en shipment_documents
-- ══════════════════════════════════════════════════════════════════════════════
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name   = 'shipment_documents'
      AND column_name  = 'template_version_id'
  ) THEN
    RAISE EXCEPTION 'T4 FALLA — Columna template_version_id no encontrada en shipment_documents';
  END IF;
  RAISE NOTICE 'T4 OK — template_version_id presente en shipment_documents';
END $$;

-- ══════════════════════════════════════════════════════════════════════════════
-- T5: Aislamiento — usuario de empresa B no ve versiones de empresa A
-- ══════════════════════════════════════════════════════════════════════════════
BEGIN;
SET LOCAL session_replication_role = 'replica';

DO $$
DECLARE
  tid_a  uuid := 'dddd2800-0000-0000-0001-000000000001'::uuid;
  tid_b  uuid := 'dddd2800-0000-0000-0001-000000000002'::uuid;
  uid_b  uuid := 'dddd2800-0000-0000-0001-000000000003'::uuid;
  tpl_a  uuid := 'dddd2800-0000-0000-0001-000000000004'::uuid;
  ver_a  uuid := 'dddd2800-0000-0000-0001-000000000005'::uuid;
BEGIN
  INSERT INTO public.tenants (id, slug, name, country)
  VALUES (tid_a, 'test-m3-tv-a', 'Empresa M3 TV A', 'DO'),
         (tid_b, 'test-m3-tv-b', 'Empresa M3 TV B', 'DO')
  ON CONFLICT DO NOTHING;

  INSERT INTO public.document_templates (id, tenant_id, name, kind, created_by)
  VALUES (tpl_a, tid_a, 'Plantilla Test TV', 'other', uid_b)
  ON CONFLICT DO NOTHING;

  INSERT INTO public.template_versions
    (id, tenant_id, template_id, version_number, blocks)
  VALUES (ver_a, tid_a, tpl_a, 1, '[{"type":"paragraph","content":"Contenido de prueba"}]'::jsonb)
  ON CONFLICT DO NOTHING;

  INSERT INTO public.memberships (tenant_id, user_id, role)
  VALUES (tid_b, uid_b, 'owner')
  ON CONFLICT DO NOTHING;

  PERFORM set_config('test.m3_t5_ver_a', ver_a::text, true);
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', uid_b::text, 'role', 'authenticated')::text, true);
END $$;

SET LOCAL ROLE authenticated;

DO $$
DECLARE cnt int;
BEGIN
  SELECT count(*) INTO cnt
  FROM public.template_versions
  WHERE id = current_setting('test.m3_t5_ver_a')::uuid;

  IF cnt > 0 THEN
    RAISE EXCEPTION 'T5 FALLA — Usuario de empresa B puede ver template_versions de empresa A';
  ELSE
    RAISE NOTICE 'T5 OK — Aislamiento de template_versions entre tenants verificado';
  END IF;
END $$;

ROLLBACK;

-- ══════════════════════════════════════════════════════════════════════════════
-- T6: CHECK tv_has_content — rechaza versión sin blocks ni docx_path
-- ══════════════════════════════════════════════════════════════════════════════
BEGIN;
SET LOCAL session_replication_role = 'replica';

DO $$
DECLARE
  tid   uuid := 'dddd2800-0000-0000-0002-000000000001'::uuid;
  tpl_a uuid := 'dddd2800-0000-0000-0002-000000000002'::uuid;
BEGIN
  INSERT INTO public.tenants (id, slug, name, country)
  VALUES (tid, 'test-m3-tv-check', 'Empresa M3 TV Check', 'DO')
  ON CONFLICT DO NOTHING;

  INSERT INTO public.document_templates (id, tenant_id, name, kind, created_by)
  VALUES (tpl_a, tid, 'Plantilla Check', 'other', '00000000-0000-0000-0000-000000000000'::uuid)
  ON CONFLICT DO NOTHING;

  BEGIN
    INSERT INTO public.template_versions
      (tenant_id, template_id, version_number, blocks, docx_path)
    VALUES (tid, tpl_a, 1, NULL, NULL);
    RAISE EXCEPTION 'T6 FALLA — CHECK tv_has_content no rechazó versión sin contenido';
  EXCEPTION WHEN check_violation THEN
    RAISE NOTICE 'T6 OK — CHECK tv_has_content rechazó versión sin blocks ni docx_path';
  END;
END $$;

ROLLBACK;

-- ══════════════════════════════════════════════════════════════════════════════
-- T7: UNIQUE(template_id, version_number) — rechaza duplicado
-- ══════════════════════════════════════════════════════════════════════════════
BEGIN;
SET LOCAL session_replication_role = 'replica';

DO $$
DECLARE
  tid   uuid := 'dddd2800-0000-0000-0003-000000000001'::uuid;
  tpl_a uuid := 'dddd2800-0000-0000-0003-000000000002'::uuid;
BEGIN
  INSERT INTO public.tenants (id, slug, name, country)
  VALUES (tid, 'test-m3-tv-uniq', 'Empresa M3 TV Uniq', 'DO')
  ON CONFLICT DO NOTHING;

  INSERT INTO public.document_templates (id, tenant_id, name, kind, created_by)
  VALUES (tpl_a, tid, 'Plantilla UNIQ', 'other', '00000000-0000-0000-0000-000000000000'::uuid)
  ON CONFLICT DO NOTHING;

  INSERT INTO public.template_versions
    (tenant_id, template_id, version_number, blocks)
  VALUES (tid, tpl_a, 1, '[]'::jsonb)
  ON CONFLICT DO NOTHING;

  BEGIN
    INSERT INTO public.template_versions
      (tenant_id, template_id, version_number, blocks)
    VALUES (tid, tpl_a, 1, '[]'::jsonb);
    RAISE EXCEPTION 'T7 FALLA — UNIQUE no rechazó (template_id, version_number) duplicado';
  EXCEPTION WHEN unique_violation THEN
    RAISE NOTICE 'T7 OK — UNIQUE(template_id, version_number) funciona correctamente';
  END;
END $$;

ROLLBACK;

-- ── Resultado final ───────────────────────────────────────────────────────────
SELECT '28_template_versions: TODOS LOS TESTS PASARON' AS resultado;
