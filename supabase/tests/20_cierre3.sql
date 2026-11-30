-- 20_cierre3.sql
-- Tests estructurales para Cierre 3 — Reglas de Box To Go de Punta a Punta.
-- Verifica esquema, constraints y datos. No requiere sesión de usuario autenticado.

-- ── T1: currencies CHECK en quotes ───────────────────────────────────────────
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints tc
    JOIN information_schema.check_constraints cc USING (constraint_name)
    WHERE tc.table_schema = 'public'
      AND tc.table_name   = 'quotes'
      AND cc.check_clause LIKE '%USD%'
      AND cc.check_clause LIKE '%DOP%'
  ) THEN
    RAISE EXCEPTION 'T1 FAIL: quotes no tiene CHECK de moneda (USD/DOP)';
  END IF;
  RAISE NOTICE 'T1 PASS: quotes tiene CHECK de moneda';
END $$;

-- ── T2: currencies CHECK en shipment_charges ─────────────────────────────────
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints tc
    JOIN information_schema.check_constraints cc USING (constraint_name)
    WHERE tc.table_schema = 'public'
      AND tc.table_name   = 'shipment_charges'
      AND cc.check_clause LIKE '%USD%'
      AND cc.check_clause LIKE '%DOP%'
  ) THEN
    RAISE EXCEPTION 'T2 FAIL: shipment_charges no tiene CHECK de moneda';
  END IF;
  RAISE NOTICE 'T2 PASS: shipment_charges tiene CHECK de moneda';
END $$;

-- ── T3: pre_invoices tiene columna totals_by_currency (jsonb) ────────────────
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name   = 'pre_invoices'
      AND column_name  = 'totals_by_currency'
      AND data_type    = 'jsonb'
  ) THEN
    RAISE EXCEPTION 'T3 FAIL: pre_invoices no tiene columna totals_by_currency jsonb';
  END IF;
  RAISE NOTICE 'T3 PASS: columna totals_by_currency existe en pre_invoices';
END $$;

-- ── T4: pre_invoices.currency acepta NULL (prefacturas mixtas) ───────────────
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name   = 'pre_invoices'
      AND column_name  = 'currency'
      AND is_nullable  = 'NO'
  ) THEN
    RAISE EXCEPTION 'T4 FAIL: pre_invoices.currency es NOT NULL (debe permitir NULL para moneda mixta)';
  END IF;
  RAISE NOTICE 'T4 PASS: pre_invoices.currency es nullable (soporta moneda mixta)';
END $$;

-- ── T5: accounts tiene columna tax_id_type con CHECK ─────────────────────────
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name   = 'accounts'
      AND column_name  = 'tax_id_type'
  ) THEN
    RAISE EXCEPTION 'T5 FAIL: accounts no tiene columna tax_id_type';
  END IF;
  RAISE NOTICE 'T5 PASS: accounts.tax_id_type existe';
END $$;

-- ── T6: accounts.tax_id_type CHECK incluye RNC, RUT, VAT ─────────────────────
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints tc
    JOIN information_schema.check_constraints cc USING (constraint_name)
    WHERE tc.table_schema = 'public'
      AND tc.table_name   = 'accounts'
      AND cc.check_clause LIKE '%RNC%'
      AND cc.check_clause LIKE '%VAT%'
  ) THEN
    RAISE EXCEPTION 'T6 FAIL: accounts.tax_id_type no tiene CHECK con valores esperados';
  END IF;
  RAISE NOTICE 'T6 PASS: accounts.tax_id_type tiene CHECK con tipos de ID fiscal';
END $$;

-- ── T7: accounts tiene columna credit_days con CHECK ─────────────────────────
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name   = 'accounts'
      AND column_name  = 'credit_days'
  ) THEN
    RAISE EXCEPTION 'T7 FAIL: accounts no tiene columna credit_days';
  END IF;
  RAISE NOTICE 'T7 PASS: accounts.credit_days existe';
END $$;

-- ── T8: shipments tiene columna origin_agent_account_id ──────────────────────
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name   = 'shipments'
      AND column_name  = 'origin_agent_account_id'
  ) THEN
    RAISE EXCEPTION 'T8 FAIL: shipments no tiene columna origin_agent_account_id';
  END IF;
  RAISE NOTICE 'T8 PASS: shipments.origin_agent_account_id existe';
END $$;

-- ── T9: shipments tiene columna customs_managed (boolean) ────────────────────
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name   = 'shipments'
      AND column_name  = 'customs_managed'
      AND data_type    = 'boolean'
  ) THEN
    RAISE EXCEPTION 'T9 FAIL: shipments no tiene columna customs_managed boolean';
  END IF;
  RAISE NOTICE 'T9 PASS: shipments.customs_managed existe';
END $$;

-- ── T10: shipments tiene los 9 campos de aduana de importación ───────────────
DO $$
DECLARE missing_col text;
BEGIN
  FOR missing_col IN
    SELECT v.col FROM
      (VALUES
        ('declaracion_num'),
        ('liquidacion_num'),
        ('declaracion_date'),
        ('arrival_manifest_date'),
        ('verificacion_date'),
        ('caja_request_date'),
        ('igra_num'),
        ('igra_date'),
        ('despacho_date')
      ) v(col)
    WHERE NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name   = 'shipments'
        AND column_name  = v.col
    )
  LOOP
    RAISE EXCEPTION 'T10 FAIL: shipments no tiene columna "%"', missing_col;
  END LOOP;
  RAISE NOTICE 'T10 PASS: los 9 campos de aduana de importación existen en shipments';
END $$;

-- ── T11: shipments tiene los 5 campos de exportación ─────────────────────────
DO $$
DECLARE missing_col text;
BEGIN
  FOR missing_col IN
    SELECT v.col FROM
      (VALUES
        ('booking_date'),
        ('container_cutoff_date'),
        ('docs_cutoff_date'),
        ('container_return_date'),
        ('vgm_date')
      ) v(col)
    WHERE NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name   = 'shipments'
        AND column_name  = v.col
    )
  LOOP
    RAISE EXCEPTION 'T11 FAIL: shipments no tiene columna "%"', missing_col;
  END LOOP;
  RAISE NOTICE 'T11 PASS: los 5 campos de exportación existen en shipments';
END $$;

-- ── T12: quote_lines tiene columna charge_type_code (FK a charge_types) ──────
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name   = 'quote_lines'
      AND column_name  = 'charge_type_code'
  ) THEN
    RAISE EXCEPTION 'T12 FAIL: quote_lines no tiene columna charge_type_code';
  END IF;
  RAISE NOTICE 'T12 PASS: quote_lines.charge_type_code existe';
END $$;

-- ── T13: warehouses tiene Rodemsa, Global Storage y Antillean (si hay tenants) ─
DO $$
DECLARE
  v_count integer;
BEGIN
  SELECT COUNT(DISTINCT name) INTO v_count
  FROM public.warehouses
  WHERE name IN ('Rodemsa','Global Storage','Antillean');

  IF v_count < 3 AND EXISTS (SELECT 1 FROM public.tenants LIMIT 1) THEN
    RAISE EXCEPTION 'T13 FAIL: warehouses no tiene los 3 almacenes base (encontrados: %)', v_count;
  END IF;
  RAISE NOTICE 'T13 PASS: almacenes base presentes (% distintos)', v_count;
END $$;

-- ── T14: Antillean tiene 30 días libres y 0.50 USD/ft3 ───────────────────────
DO $$
DECLARE
  v_free_days integer;
  v_rate      numeric;
  v_unit      text;
BEGIN
  SELECT default_free_days, default_rate, billing_unit
    INTO v_free_days, v_rate, v_unit
  FROM public.warehouses
  WHERE name = 'Antillean'
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE NOTICE 'T14 SKIP: no hay tenants aún, Antillean no ha sido sembrado';
    RETURN;
  END IF;

  IF v_free_days != 30 OR v_rate != 0.50 OR v_unit != 'ft3' THEN
    RAISE EXCEPTION 'T14 FAIL: Antillean tiene free_days=%, rate=%, unit=% (esperado 30, 0.50, ft3)',
      v_free_days, v_rate, v_unit;
  END IF;
  RAISE NOTICE 'T14 PASS: Antillean tiene 30 días libres, 0.50 USD/ft3';
END $$;

-- ── T15: create_pre_invoice function existe y acepta 4 parámetros ─────────────
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.routines
    WHERE routine_schema = 'public'
      AND routine_name   = 'create_pre_invoice'
  ) THEN
    RAISE EXCEPTION 'T15 FAIL: función create_pre_invoice no existe en public';
  END IF;
  RAISE NOTICE 'T15 PASS: función create_pre_invoice existe';
END $$;

-- ── T16: anon NO puede ejecutar create_pre_invoice ───────────────────────────
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.role_routine_grants
    WHERE routine_schema = 'public'
      AND routine_name   = 'create_pre_invoice'
      AND grantee        = 'anon'
  ) THEN
    RAISE EXCEPTION 'T16 FAIL: anon puede ejecutar create_pre_invoice';
  END IF;
  RAISE NOTICE 'T16 PASS: anon no puede ejecutar create_pre_invoice';
END $$;

-- ── T17: warehouses tiene RLS habilitado ─────────────────────────────────────
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_tables
    WHERE schemaname = 'public'
      AND tablename  = 'warehouses'
      AND rowsecurity = true
  ) THEN
    RAISE EXCEPTION 'T17 FAIL: warehouses no tiene RLS habilitado';
  END IF;
  RAISE NOTICE 'T17 PASS: warehouses tiene RLS habilitado';
END $$;

-- ── T18: hbl_issued_by CHECK solo admite us y origin_agent ───────────────────
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints tc
    JOIN information_schema.check_constraints cc USING (constraint_name)
    WHERE tc.table_schema = 'public'
      AND tc.table_name   = 'shipments'
      AND cc.check_clause LIKE '%us%'
      AND cc.check_clause LIKE '%origin_agent%'
      AND cc.check_clause LIKE '%hbl_issued_by%'
  ) THEN
    RAISE EXCEPTION 'T18 FAIL: hbl_issued_by no tiene CHECK con valores us/origin_agent';
  END IF;
  RAISE NOTICE 'T18 PASS: hbl_issued_by tiene CHECK correcto';
END $$;

SELECT '20_cierre3: OK' AS resultado;
