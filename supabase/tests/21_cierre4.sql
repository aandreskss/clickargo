-- 21_cierre4.sql
-- Tests estructurales para Cierre 4 — Reportes Operativos de Box To Go.
-- Verifica esquema, vistas y columnas nuevas. No requiere sesión de usuario autenticado.

-- ── T1: memberships tiene columna commission_rate ─────────────────────────────
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name   = 'memberships'
      AND column_name  = 'commission_rate'
  ) THEN
    RAISE EXCEPTION 'T1 FAIL: memberships no tiene columna commission_rate';
  END IF;
  RAISE NOTICE 'T1 PASS: memberships.commission_rate existe';
END $$;

-- ── T2: commission_rate tiene CHECK BETWEEN 0 AND 100 ─────────────────────────
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints tc
    JOIN information_schema.check_constraints cc USING (constraint_name)
    WHERE tc.table_schema = 'public'
      AND tc.table_name   = 'memberships'
      AND cc.check_clause LIKE '%commission_rate%'
      AND cc.check_clause LIKE '%100%'
  ) THEN
    RAISE EXCEPTION 'T2 FAIL: commission_rate no tiene CHECK BETWEEN 0 AND 100';
  END IF;
  RAISE NOTICE 'T2 PASS: commission_rate tiene CHECK correcto';
END $$;

-- ── T3: vista report_ventas_mensuales existe ──────────────────────────────────
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.views
    WHERE table_schema = 'public'
      AND table_name   = 'report_ventas_mensuales'
  ) THEN
    RAISE EXCEPTION 'T3 FAIL: vista report_ventas_mensuales no existe';
  END IF;
  RAISE NOTICE 'T3 PASS: report_ventas_mensuales existe';
END $$;

-- ── T4: vista report_comisiones existe ───────────────────────────────────────
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.views
    WHERE table_schema = 'public'
      AND table_name   = 'report_comisiones'
  ) THEN
    RAISE EXCEPTION 'T4 FAIL: vista report_comisiones no existe';
  END IF;
  RAISE NOTICE 'T4 PASS: report_comisiones existe';
END $$;

-- ── T5: vista report_cxc existe ──────────────────────────────────────────────
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.views
    WHERE table_schema = 'public'
      AND table_name   = 'report_cxc'
  ) THEN
    RAISE EXCEPTION 'T5 FAIL: vista report_cxc no existe';
  END IF;
  RAISE NOTICE 'T5 PASS: report_cxc existe';
END $$;

-- ── T6: vista report_cxp existe ──────────────────────────────────────────────
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.views
    WHERE table_schema = 'public'
      AND table_name   = 'report_cxp'
  ) THEN
    RAISE EXCEPTION 'T6 FAIL: vista report_cxp no existe';
  END IF;
  RAISE NOTICE 'T6 PASS: report_cxp existe';
END $$;

-- ── T7: vista report_embarques_por_cliente existe ─────────────────────────────
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.views
    WHERE table_schema = 'public'
      AND table_name   = 'report_embarques_por_cliente'
  ) THEN
    RAISE EXCEPTION 'T7 FAIL: vista report_embarques_por_cliente no existe';
  END IF;
  RAISE NOTICE 'T7 PASS: report_embarques_por_cliente existe';
END $$;

-- ── T8: vista report_tramites_aduaneros existe ────────────────────────────────
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.views
    WHERE table_schema = 'public'
      AND table_name   = 'report_tramites_aduaneros'
  ) THEN
    RAISE EXCEPTION 'T8 FAIL: vista report_tramites_aduaneros no existe';
  END IF;
  RAISE NOTICE 'T8 PASS: report_tramites_aduaneros existe';
END $$;

-- ── T9: vista report_comparativa_servicios existe ─────────────────────────────
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.views
    WHERE table_schema = 'public'
      AND table_name   = 'report_comparativa_servicios'
  ) THEN
    RAISE EXCEPTION 'T9 FAIL: vista report_comparativa_servicios no existe';
  END IF;
  RAISE NOTICE 'T9 PASS: report_comparativa_servicios existe';
END $$;

-- ── T10: vista report_prefacturas_por_estado existe ──────────────────────────
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.views
    WHERE table_schema = 'public'
      AND table_name   = 'report_prefacturas_por_estado'
  ) THEN
    RAISE EXCEPTION 'T10 FAIL: vista report_prefacturas_por_estado no existe';
  END IF;
  RAISE NOTICE 'T10 PASS: report_prefacturas_por_estado existe';
END $$;

-- ── T11: las 8 vistas nuevas tienen security_invoker ─────────────────────────
DO $$
DECLARE
  missing_view text;
BEGIN
  FOR missing_view IN
    SELECT v.vname FROM
      (VALUES
        ('report_ventas_mensuales'),
        ('report_comisiones'),
        ('report_cxc'),
        ('report_cxp'),
        ('report_embarques_por_cliente'),
        ('report_tramites_aduaneros'),
        ('report_comparativa_servicios'),
        ('report_prefacturas_por_estado')
      ) v(vname)
    WHERE NOT EXISTS (
      SELECT 1 FROM pg_views
      WHERE schemaname = 'public'
        AND viewname   = v.vname
        AND definition LIKE '%security_invoker%'
    )
  LOOP
    RAISE EXCEPTION 'T11 FAIL: vista "%" no tiene security_invoker', missing_view;
  END LOOP;
  RAISE NOTICE 'T11 PASS: todas las vistas nuevas tienen security_invoker';
END $$;

-- ── T12: report_cxc tiene columna bucket ─────────────────────────────────────
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_views
    WHERE schemaname = 'public'
      AND viewname   = 'report_cxc'
      AND definition LIKE '%bucket%'
  ) THEN
    RAISE EXCEPTION 'T12 FAIL: report_cxc no expone columna bucket';
  END IF;
  RAISE NOTICE 'T12 PASS: report_cxc tiene columna bucket';
END $$;

-- ── T13: report_comisiones tiene columna comision_usd ────────────────────────
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_views
    WHERE schemaname = 'public'
      AND viewname   = 'report_comisiones'
      AND definition LIKE '%comision_usd%'
  ) THEN
    RAISE EXCEPTION 'T13 FAIL: report_comisiones no tiene columna comision_usd';
  END IF;
  RAISE NOTICE 'T13 PASS: report_comisiones tiene comision_usd';
END $$;

-- ── T14: report_tramites_aduaneros filtra por customs_managed = true ──────────
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_views
    WHERE schemaname = 'public'
      AND viewname   = 'report_tramites_aduaneros'
      AND definition LIKE '%customs_managed%'
  ) THEN
    RAISE EXCEPTION 'T14 FAIL: report_tramites_aduaneros no filtra por customs_managed';
  END IF;
  RAISE NOTICE 'T14 PASS: report_tramites_aduaneros filtra por customs_managed';
END $$;

-- ── T15: GRANTs concedidos a authenticated en las 8 vistas nuevas ─────────────
DO $$
DECLARE
  missing_view text;
BEGIN
  FOR missing_view IN
    SELECT v.vname FROM
      (VALUES
        ('report_ventas_mensuales'),
        ('report_comisiones'),
        ('report_cxc'),
        ('report_cxp'),
        ('report_embarques_por_cliente'),
        ('report_tramites_aduaneros'),
        ('report_comparativa_servicios'),
        ('report_prefacturas_por_estado')
      ) v(vname)
    WHERE NOT EXISTS (
      SELECT 1 FROM information_schema.role_table_grants
      WHERE table_schema = 'public'
        AND table_name   = v.vname
        AND grantee      = 'authenticated'
        AND privilege_type = 'SELECT'
    )
  LOOP
    RAISE EXCEPTION 'T15 FAIL: authenticated no tiene SELECT en "%"', missing_view;
  END LOOP;
  RAISE NOTICE 'T15 PASS: authenticated tiene SELECT en las 8 vistas nuevas';
END $$;

-- ── T16: commission_rate tiene DEFAULT 0 ──────────────────────────────────────
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema    = 'public'
      AND table_name      = 'memberships'
      AND column_name     = 'commission_rate'
      AND column_default  LIKE '%0%'
  ) THEN
    RAISE EXCEPTION 'T16 FAIL: commission_rate no tiene DEFAULT 0';
  END IF;
  RAISE NOTICE 'T16 PASS: commission_rate tiene DEFAULT 0';
END $$;

SELECT '21_cierre4: OK' AS resultado;
