-- 0057_m4_demo_seed.sql
-- M4: Siembra datos de demostración y de aislamiento para las suites de E2E.

-- Fix: log_change() usaba new.id::text, que falla en tablas sin columna id
-- (ej: tenant_prefix_config cuyo PK es tenant_id+entity_key).
-- row_to_json devuelve NULL en lugar de error cuando la clave no existe.
CREATE OR REPLACE FUNCTION private.log_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE t uuid; rid text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    t   := old.tenant_id;
    rid := COALESCE((row_to_json(old) ->> 'id'), old.tenant_id::text);
  ELSE
    t   := new.tenant_id;
    rid := COALESCE((row_to_json(new) ->> 'id'), new.tenant_id::text);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.tenants WHERE id = t) THEN
    RETURN NULL;
  END IF;

  INSERT INTO public.audit_log
    (tenant_id, actor_id, table_name, record_id, action, old_data, new_data)
  VALUES (t, auth.uid(), TG_TABLE_NAME, rid, TG_OP,
    CASE WHEN TG_OP IN ('UPDATE','DELETE') THEN to_jsonb(old) END,
    CASE WHEN TG_OP IN ('INSERT','UPDATE') THEN to_jsonb(new) END);
  RETURN NULL;
END;
$$;
--
-- Crea dos tenants con UUIDs en rango dddd57xx (identificables como demo):
--   1. demo-cargo   — tenant de demostración, con datos M3 completos
--   2. iso-empresa-b — tenant de relleno, solo para probar aislamiento en los tests E2E
--
-- SEGURIDAD:
--   - UUIDs en rango dddd57… se pueden borrar con un DELETE simple sin riesgo de producción.
--   - Ninguna fila contiene datos reales de Box To Go.
--   - Los usuarios auth.users se crean por fuera (global-setup.ts de Playwright).
--   - Este script es idempotente: ON CONFLICT DO NOTHING en todos los inserts.
--
-- Para limpiar el entorno de demo después del testing:
--   DELETE FROM public.tenants WHERE slug IN ('demo-cargo', 'iso-empresa-b');

-- ══════════════════════════════════════════════════════════════════════════════
-- 1. Tenants de demo
-- ══════════════════════════════════════════════════════════════════════════════

DO $$
DECLARE
  demo_tid uuid := 'dddd5700-0000-0000-0000-000000000001'::uuid;
  iso_b_tid uuid := 'dddd5700-0000-0000-0000-000000000002'::uuid;
BEGIN
  -- Demo Cargo RD: tenant principal para E2E de M4
  INSERT INTO public.tenants (id, slug, name, country, settings)
  VALUES (demo_tid, 'demo-cargo', 'Demo Cargo RD', 'DO', '{}')
  ON CONFLICT (slug) DO NOTHING;

  -- Empresa de aislamiento B: solo para verificar que Demo Cargo no ve sus datos
  INSERT INTO public.tenants (id, slug, name, country, settings)
  VALUES (iso_b_tid, 'iso-empresa-b', 'Empresa Aislamiento B', 'DO', '{}')
  ON CONFLICT (slug) DO NOTHING;

  -- Sembar etapas para demo-cargo (igual que hace admin_create_tenant)
  BEGIN
    PERFORM private.seed_stage_definitions_internal(demo_tid);
  EXCEPTION WHEN OTHERS THEN
    NULL; -- Ya existen; ignorar
  END;

  -- Sembrar almacenes por defecto para demo-cargo
  BEGIN
    PERFORM private.seed_default_warehouses_internal(demo_tid);
  EXCEPTION WHEN OTHERS THEN
    NULL; -- Ya existen; ignorar
  END;
END $$;

-- ══════════════════════════════════════════════════════════════════════════════
-- 2. Prefijos de numeración para demo-cargo
-- ══════════════════════════════════════════════════════════════════════════════

DO $$
DECLARE
  demo_tid uuid := 'dddd5700-0000-0000-0000-000000000001'::uuid;
BEGIN
  INSERT INTO public.tenant_prefix_config (tenant_id, entity_key, prefix) VALUES
    (demo_tid, 'quotes',                 'COT-'),
    (demo_tid, 'shipments_mar_import',   'EMB-'),
    (demo_tid, 'shipments_mar_export',   'EMB-'),
    (demo_tid, 'shipments_aire_import',  'EMB-'),
    (demo_tid, 'shipments_aire_export',  'EMB-'),
    (demo_tid, 'shipments_aduana',       'ADU-'),
    (demo_tid, 'shipments_transporte',   'TRP-')
  ON CONFLICT (tenant_id, entity_key) DO NOTHING;
END $$;

-- ══════════════════════════════════════════════════════════════════════════════
-- 3. Aeropuertos y aerolíneas globales de demo (si aún no existen)
--    Usamos códigos ficticios XX_ para identificarlos como demo.
-- ══════════════════════════════════════════════════════════════════════════════

INSERT INTO public.airports (id, iata_code, icao_code, name, city, country_code)
VALUES
  ('dddd5700-0000-0000-0001-000000000001'::uuid, 'SDQ', 'MDSD', 'Las Américas Internacional', 'Santo Domingo', 'DO'),
  ('dddd5700-0000-0000-0001-000000000002'::uuid, 'MIA', 'KMIA', 'Miami Internacional',        'Miami',         'US')
ON CONFLICT (iata_code) DO NOTHING;

INSERT INTO public.airlines (id, iata_code, icao_code, name, country_code)
VALUES
  ('dddd5700-0000-0000-0001-000000000003'::uuid, 'AA', 'AAL', 'American Airlines', 'US'),
  ('dddd5700-0000-0000-0001-000000000004'::uuid, 'LA', 'LAN', 'LATAM Airlines',    'CL')
ON CONFLICT (iata_code) DO NOTHING;

-- Relación aerolínea ↔ aeropuerto
INSERT INTO public.airline_airports (airline_id, airport_id)
VALUES
  (
    (SELECT id FROM public.airlines WHERE iata_code = 'AA'),
    (SELECT id FROM public.airports WHERE iata_code = 'SDQ')
  ),
  (
    (SELECT id FROM public.airlines WHERE iata_code = 'AA'),
    (SELECT id FROM public.airports WHERE iata_code = 'MIA')
  )
ON CONFLICT (airline_id, airport_id) DO NOTHING;

-- ══════════════════════════════════════════════════════════════════════════════
-- 4. airline_handlers para demo-cargo y para iso-empresa-b
--    Los handlers de iso-empresa-b son los que el test de aislamiento intenta leer.
-- ══════════════════════════════════════════════════════════════════════════════

DO $$
DECLARE
  demo_tid   uuid := 'dddd5700-0000-0000-0000-000000000001'::uuid;
  iso_b_tid  uuid := 'dddd5700-0000-0000-0000-000000000002'::uuid;
  sdq_id     uuid;
  mia_id     uuid;
  aa_id      uuid;
BEGIN
  SELECT id INTO sdq_id FROM public.airports WHERE iata_code = 'SDQ';
  SELECT id INTO mia_id FROM public.airports WHERE iata_code = 'MIA';
  SELECT id INTO aa_id  FROM public.airlines WHERE iata_code = 'AA';

  -- Handler demo-cargo
  INSERT INTO public.airline_handlers
    (id, tenant_id, airport_id, airline_id, company_name, contact_name, notes)
  VALUES
    ('dddd5700-0000-0000-0002-000000000001'::uuid, demo_tid, sdq_id, aa_id,
     'Ground Ops Demo', 'Juan Pérez', 'Handler de prueba para E2E')
  ON CONFLICT DO NOTHING;

  -- Handler iso-empresa-b (para tests de aislamiento — demo-cargo NO debe poder leerlo)
  INSERT INTO public.airline_handlers
    (id, tenant_id, airport_id, airline_id, company_name, notes)
  VALUES
    ('dddd5700-0000-0000-0002-000000000002'::uuid, iso_b_tid, mia_id, aa_id,
     'Handler Empresa B Privado', 'Dato de aislamiento — no debe verse desde demo-cargo')
  ON CONFLICT DO NOTHING;
END $$;

-- ══════════════════════════════════════════════════════════════════════════════
-- 5. Almacenes V2 — Actualizar los creados por el seed con campos operativos
-- ══════════════════════════════════════════════════════════════════════════════

DO $$
DECLARE
  demo_tid uuid := 'dddd5700-0000-0000-0000-000000000001'::uuid;
BEGIN
  UPDATE public.warehouses
  SET
    min_days                 = 2,
    advance_months           = 3,
    notice_hours             = 24,
    surcharge_pct            = 0.1500,
    surcharge_requires_auth  = true,
    block_on_pending_invoice = false
  WHERE tenant_id = demo_tid AND name = 'Rodemsa';

  UPDATE public.warehouses
  SET
    min_days      = 0,
    notice_hours  = 48,
    surcharge_pct = 0.0000
  WHERE tenant_id = demo_tid AND name = 'Global Storage';

  UPDATE public.warehouses
  SET
    min_days      = 0,
    notice_hours  = 0,
    max_weight_ton = 500.00
  WHERE tenant_id = demo_tid AND name = 'Antillean';
END $$;

-- warehouse_document_requirements para demo-cargo
DO $$
DECLARE
  demo_tid uuid := 'dddd5700-0000-0000-0000-000000000001'::uuid;
  wid      uuid;
BEGIN
  SELECT id INTO wid FROM public.warehouses WHERE tenant_id = demo_tid AND name = 'Rodemsa';
  IF wid IS NOT NULL THEN
    INSERT INTO public.warehouse_document_requirements
      (id, tenant_id, warehouse_id, document_kind, required)
    VALUES
      ('dddd5700-0000-0000-0003-000000000001'::uuid, demo_tid, wid, 'bl',           true),
      ('dddd5700-0000-0000-0003-000000000002'::uuid, demo_tid, wid, 'declaracion',  true)
    ON CONFLICT DO NOTHING;
  END IF;
END $$;

-- warehouse_document_requirements para iso-empresa-b (aislamiento)
DO $$
DECLARE
  iso_b_tid uuid := 'dddd5700-0000-0000-0000-000000000002'::uuid;
  wid       uuid := 'dddd5700-0000-0000-0003-000000000003'::uuid;
BEGIN
  INSERT INTO public.warehouses (id, tenant_id, name, billing_unit, default_free_days, default_rate, currency)
  VALUES (wid, iso_b_tid, 'Almacén Empresa B', 'day', 0, 0, 'USD')
  ON CONFLICT DO NOTHING;

  INSERT INTO public.warehouse_document_requirements
    (id, tenant_id, warehouse_id, document_kind, required)
  VALUES
    ('dddd5700-0000-0000-0003-000000000004'::uuid, iso_b_tid, wid, 'permiso_secreto', true)
  ON CONFLICT DO NOTHING;
END $$;

-- ══════════════════════════════════════════════════════════════════════════════
-- 6. Carrier charge templates — demo-cargo y iso-empresa-b
-- ══════════════════════════════════════════════════════════════════════════════

DO $$
DECLARE
  demo_tid   uuid := 'dddd5700-0000-0000-0000-000000000001'::uuid;
  iso_b_tid  uuid := 'dddd5700-0000-0000-0000-000000000002'::uuid;
  tpl_demo   uuid := 'dddd5700-0000-0000-0004-000000000001'::uuid;
  tpl_iso_b  uuid := 'dddd5700-0000-0000-0004-000000000002'::uuid;
BEGIN
  -- Plantilla de demo-cargo
  INSERT INTO public.carrier_charge_templates (id, tenant_id, operation, name)
  VALUES (tpl_demo, demo_tid, 'importacion', 'Cargos Import. Marítimo Demo')
  ON CONFLICT DO NOTHING;

  INSERT INTO public.carrier_charge_template_lines
    (id, tenant_id, template_id, description, currency, unit_price, quantity, sort_order)
  VALUES
    ('dddd5700-0000-0000-0004-000000000003'::uuid, demo_tid, tpl_demo, 'THC',   'USD', 185.00, 1, 0),
    ('dddd5700-0000-0000-0004-000000000004'::uuid, demo_tid, tpl_demo, 'CFS',   'USD',  75.00, 1, 1),
    ('dddd5700-0000-0000-0004-000000000005'::uuid, demo_tid, tpl_demo, 'DTHC',  'USD',  50.00, 1, 2)
  ON CONFLICT DO NOTHING;

  -- Plantilla de iso-empresa-b (aislamiento)
  INSERT INTO public.carrier_charge_templates (id, tenant_id, operation, name)
  VALUES (tpl_iso_b, iso_b_tid, 'exportacion', 'Cargos Export Empresa B Privado')
  ON CONFLICT DO NOTHING;

  INSERT INTO public.carrier_charge_template_lines
    (id, tenant_id, template_id, description, currency, unit_price, quantity, sort_order)
  VALUES
    ('dddd5700-0000-0000-0004-000000000006'::uuid, iso_b_tid, tpl_iso_b, 'Cargo Secreto B', 'USD', 999.00, 1, 0)
  ON CONFLICT DO NOTHING;
END $$;

-- ══════════════════════════════════════════════════════════════════════════════
-- 7. Document templates + template_versions — demo-cargo y iso-empresa-b
-- ══════════════════════════════════════════════════════════════════════════════

DO $$
DECLARE
  demo_tid  uuid := 'dddd5700-0000-0000-0000-000000000001'::uuid;
  iso_b_tid uuid := 'dddd5700-0000-0000-0000-000000000002'::uuid;
  tpl_demo  uuid := 'dddd5700-0000-0000-0005-000000000001'::uuid;
  tpl_iso_b uuid := 'dddd5700-0000-0000-0005-000000000002'::uuid;
  ver_demo  uuid := 'dddd5700-0000-0000-0005-000000000003'::uuid;
  ver_iso_b uuid := 'dddd5700-0000-0000-0005-000000000004'::uuid;
BEGIN
  -- Plantilla demo-cargo
  INSERT INTO public.document_templates (id, tenant_id, name, kind, allow_docx_upload)
  VALUES (tpl_demo, demo_tid, 'FOR-TD-04 Instrucciones de Embarque Demo', 'shipping_instructions', false)
  ON CONFLICT DO NOTHING;

  INSERT INTO public.template_versions
    (id, tenant_id, template_id, version_number, blocks)
  VALUES (ver_demo, demo_tid, tpl_demo, 1,
    '[{"type":"heading","content":"Instrucciones de Embarque"},{"type":"field","field_key":"numero_embarque","content":"N° Embarque"},{"type":"field","field_key":"cliente","content":"Cliente"},{"type":"paragraph","content":"Por favor coordinar con el agente de origen."}]'::jsonb)
  ON CONFLICT DO NOTHING;

  UPDATE public.document_templates SET current_version_id = ver_demo
  WHERE id = tpl_demo AND current_version_id IS NULL;

  -- Plantilla iso-empresa-b (aislamiento)
  INSERT INTO public.document_templates (id, tenant_id, name, kind)
  VALUES (tpl_iso_b, iso_b_tid, 'Plantilla Privada Empresa B', 'shipping_instructions')
  ON CONFLICT DO NOTHING;

  INSERT INTO public.template_versions
    (id, tenant_id, template_id, version_number, blocks)
  VALUES (ver_iso_b, iso_b_tid, tpl_iso_b, 1, '[{"type":"paragraph","content":"Dato privado empresa B"}]'::jsonb)
  ON CONFLICT DO NOTHING;
END $$;

-- ══════════════════════════════════════════════════════════════════════════════
-- 8. Tenant catalog entries y catalog proposals — demo-cargo y iso-empresa-b
-- ══════════════════════════════════════════════════════════════════════════════

DO $$
DECLARE
  demo_tid  uuid := 'dddd5700-0000-0000-0000-000000000001'::uuid;
  iso_b_tid uuid := 'dddd5700-0000-0000-0000-000000000002'::uuid;
BEGIN
  -- Entrada de catálogo propia de demo-cargo
  INSERT INTO public.tenant_catalog_entries (id, tenant_id, entry_type, code, name)
  VALUES ('dddd5700-0000-0000-0006-000000000001'::uuid, demo_tid, 'port', 'DOPPP', 'Puerto Demo RD')
  ON CONFLICT (tenant_id, entry_type, code) DO NOTHING;

  -- Entrada de catálogo propia de iso-empresa-b (NO debe verse desde demo-cargo)
  INSERT INTO public.tenant_catalog_entries (id, tenant_id, entry_type, code, name)
  VALUES ('dddd5700-0000-0000-0006-000000000002'::uuid, iso_b_tid, 'port', 'BBBBB', 'Puerto Secreto Empresa B')
  ON CONFLICT (tenant_id, entry_type, code) DO NOTHING;

  -- catalog_proposals omitidas del seed: created_by NOT NULL requiere user real;
  -- las propuestas de demo se crean manualmente en tests E2E con usuario autenticado.
END $$;

-- ══════════════════════════════════════════════════════════════════════════════
-- 9. Cliente, cotización y embarque de demo — para el test de flujo completo
-- ══════════════════════════════════════════════════════════════════════════════

DO $$
DECLARE
  demo_tid  uuid := 'dddd5700-0000-0000-0000-000000000001'::uuid;
  acct_id   uuid := 'dddd5700-0000-0000-0007-000000000001'::uuid;
  quote_id  uuid := 'dddd5700-0000-0000-0007-000000000002'::uuid;
  ship_id   uuid := 'dddd5700-0000-0000-0007-000000000003'::uuid;
  user_id   uuid := NULL;
BEGIN
  -- Cliente de demo (sin identificación fiscal)
  INSERT INTO public.accounts (id, tenant_id, name, kind, credit_days)
  VALUES (acct_id, demo_tid, 'Importaciones Demo S.A.', 'customer', 0)
  ON CONFLICT DO NOTHING;

  -- Cotización marítima import
  -- service_type válido: mar_import | mar_export | aire_import
  -- columnas de posición: origin / destination (texto libre), no pol/pod
  INSERT INTO public.quotes (id, tenant_id, number, account_id, service_type, status,
    origin, destination, currency)
  VALUES (quote_id, demo_tid, 'COT-000001', acct_id, 'mar_import', 'draft',
    'Miami, FL', 'Santo Domingo, DO', 'USD')
  ON CONFLICT DO NOTHING;

  -- Embarque marítimo import
  -- columnas de posición: origin_port_id / destination_port_id (codes del catálogo ports)
  INSERT INTO public.shipments (id, tenant_id, number, account_id, mode, direction, stage_key,
    origin_port_id, destination_port_id, quote_id)
  VALUES (ship_id, demo_tid, 'EMB-000001', acct_id, 'ocean', 'import', 'draft',
    'USMIA', 'DOPCM', quote_id)
  ON CONFLICT DO NOTHING;
END $$;

-- Fin de 0057 — seed demo-cargo e iso-empresa-b completado
