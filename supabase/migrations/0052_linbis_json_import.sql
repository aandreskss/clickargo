-- 0052_linbis_json_import.sql
-- Importación completa desde un respaldo JSON de Linbis (scripts/linbis/extraer-linbis.js).
-- A diferencia del CSV (una entidad por archivo, sin relaciones), el respaldo trae
-- cuentas, cotizaciones, masters y embarques con sus referencias cruzadas, así que
-- se importa en un solo paso y en orden: cuentas → masters → cotizaciones → embarques.
--
-- Contenido:
--   1. import_batches: nueva fuente 'linbis_json', nueva entidad 'masters', columna group_id
--   2. masters: external_source / external_id + índice parcial único (igual que 0033)
--   3. revert_import_batch(): soporte para masters
--   4. revert_import_group(): deshace un respaldo completo en orden inverso
--   5. Puertos (UN/LOCODE) que usa Box To Go en Linbis y faltan en el catálogo global

-- ══════════════════════════════════════════════════════════════════════════════
-- 1. import_batches
-- ══════════════════════════════════════════════════════════════════════════════

ALTER TABLE public.import_batches DROP CONSTRAINT IF EXISTS import_batches_source_check;
ALTER TABLE public.import_batches
  ADD CONSTRAINT import_batches_source_check CHECK (source IN ('linbis_csv', 'linbis_json'));

ALTER TABLE public.import_batches DROP CONSTRAINT IF EXISTS import_batches_entity_check;
ALTER TABLE public.import_batches
  ADD CONSTRAINT import_batches_entity_check
  CHECK (entity IN ('accounts', 'masters', 'quotes', 'shipments'));

-- Los 4 lotes de un mismo respaldo comparten group_id
ALTER TABLE public.import_batches ADD COLUMN IF NOT EXISTS group_id uuid;

CREATE INDEX IF NOT EXISTS idx_import_batches_group
  ON public.import_batches (tenant_id, group_id)
  WHERE group_id IS NOT NULL;

-- ══════════════════════════════════════════════════════════════════════════════
-- 2. masters: idempotencia de re-importación
-- ══════════════════════════════════════════════════════════════════════════════

ALTER TABLE public.masters
  ADD COLUMN IF NOT EXISTS external_source text,
  ADD COLUMN IF NOT EXISTS external_id     text;

CREATE UNIQUE INDEX IF NOT EXISTS uniq_masters_external
  ON public.masters (tenant_id, external_source, external_id)
  WHERE external_source IS NOT NULL AND external_id IS NOT NULL;

-- ══════════════════════════════════════════════════════════════════════════════
-- 3. revert_import_batch con masters
-- ══════════════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION public.revert_import_batch(_batch_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_batch  public.import_batches%ROWTYPE;
  v_entity text;
BEGIN
  SELECT * INTO v_batch FROM public.import_batches WHERE id = _batch_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'batch not found';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.memberships
    WHERE tenant_id = v_batch.tenant_id
      AND user_id   = auth.uid()
      AND is_active = true
      AND role      IN ('owner', 'admin')
  ) THEN
    RAISE EXCEPTION 'unauthorized';
  END IF;

  IF v_batch.status <> 'imported' THEN
    RAISE EXCEPTION 'batch not in imported state';
  END IF;

  v_entity := v_batch.entity;

  IF v_entity = 'accounts' THEN
    DELETE FROM public.accounts
    WHERE tenant_id = v_batch.tenant_id
      AND id IN (SELECT created_record_id FROM public.import_rows
                 WHERE batch_id = _batch_id AND status = 'ok');
  ELSIF v_entity = 'masters' THEN
    DELETE FROM public.masters
    WHERE tenant_id = v_batch.tenant_id
      AND id IN (SELECT created_record_id FROM public.import_rows
                 WHERE batch_id = _batch_id AND status = 'ok');
  ELSIF v_entity = 'quotes' THEN
    DELETE FROM public.quotes
    WHERE tenant_id = v_batch.tenant_id
      AND id IN (SELECT created_record_id FROM public.import_rows
                 WHERE batch_id = _batch_id AND status = 'ok');
  ELSIF v_entity = 'shipments' THEN
    DELETE FROM public.shipments
    WHERE tenant_id = v_batch.tenant_id
      AND id IN (SELECT created_record_id FROM public.import_rows
                 WHERE batch_id = _batch_id AND status = 'ok');
  END IF;

  UPDATE public.import_batches SET status = 'reverted' WHERE id = _batch_id;

  PERFORM private.log_security_event(
    v_batch.tenant_id,
    'import_reverted',
    jsonb_build_object('batch_id', _batch_id, 'entity', v_entity, 'created_by', v_batch.created_by)
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.revert_import_batch(uuid) FROM public, anon;
GRANT  EXECUTE ON FUNCTION public.revert_import_batch(uuid) TO authenticated;

-- ══════════════════════════════════════════════════════════════════════════════
-- 4. revert_import_group: deshace un respaldo completo (embarques → cotizaciones
--    → masters → cuentas). Si una cuenta importada ya se usa en un embarque creado
--    a mano en Clickargo, el FK RESTRICT aborta todo y no se borra nada.
-- ══════════════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION public.revert_import_group(_group_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_batch_id uuid;
BEGIN
  FOR v_batch_id IN
    SELECT id FROM public.import_batches
    WHERE group_id = _group_id AND status = 'imported'
    ORDER BY CASE entity
      WHEN 'shipments' THEN 1 WHEN 'quotes' THEN 2 WHEN 'masters' THEN 3 ELSE 4 END
  LOOP
    -- revert_import_batch valida membresía, rol y estado de cada lote
    PERFORM public.revert_import_batch(v_batch_id);
  END LOOP;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.revert_import_group(uuid) FROM public, anon;
GRANT  EXECUTE ON FUNCTION public.revert_import_group(uuid) TO authenticated;

-- ══════════════════════════════════════════════════════════════════════════════
-- 5. Puertos faltantes (UN/LOCODE). Catálogo global de solo lectura para tenants,
--    por eso se siembra aquí y no desde el importador.
-- ══════════════════════════════════════════════════════════════════════════════

INSERT INTO public.ports (code, name, country_code, type, is_featured) VALUES
  ('DOCAU', 'Caucedo',                               'DO', 'sea',  false),
  ('DOPUJ', 'Punta Cana (aeropuerto)',               'DO', 'air',  false),
  ('BBBGI', 'Bridgetown',                            'BB', 'sea',  false),
  ('TCPLS', 'Providenciales',                        'TC', 'sea',  false),
  ('CNTNJ', 'Tianjin',                               'CN', 'sea',  false),
  ('CNNBO', 'Ningbo',                                'CN', 'sea',  false),
  ('CNSNZ', 'Shenzhen',                              'CN', 'sea',  false),
  ('CNSHE', 'Shenzhen (Yantian)',                    'CN', 'sea',  false),
  ('CNSHK', 'Shekou',                                'CN', 'sea',  false),
  ('CNQIN', 'Qingdao',                               'CN', 'sea',  false),
  ('CNCAN', 'Guangzhou',                             'CN', 'sea',  false),
  ('INNSA', 'Nhava Sheva (JNPT)',                    'IN', 'sea',  false),
  ('INMUN', 'Mundra',                                'IN', 'sea',  false),
  ('PELIM', 'Lima Jorge Chávez (aeropuerto)',        'PE', 'air',  false),
  ('PECLL', 'Callao',                                'PE', 'sea',  false),
  ('SRPBM', 'Paramaribo',                            'SR', 'sea',  false),
  ('GYGEO', 'Georgetown',                            'GY', 'sea',  false),
  ('CLSAI', 'San Antonio',                           'CL', 'sea',  false),
  ('CLMJS', 'Mejillones',                            'CL', 'sea',  false),
  ('GPPTP', 'Pointe-à-Pitre',                        'GP', 'both', false),
  ('JMKIN', 'Kingston',                              'JM', 'sea',  false),
  ('BMBDA', 'Hamilton',                              'BM', 'both', false),
  ('PAMIT', 'Manzanillo International Terminal',    'PA', 'sea',  false),
  ('NICIO', 'Corinto',                               'NI', 'sea',  false),
  ('LCCAS', 'Castries',                              'LC', 'sea',  false),
  ('BRVCP', 'Viracopos (aeropuerto)',                'BR', 'air',  false),
  ('BRRIG', 'Rio Grande',                            'BR', 'sea',  false),
  ('BRIGI', 'Itaguaí',                               'BR', 'sea',  false),
  ('VISTT', 'Saint Thomas',                          'VI', 'both', false),
  ('TRAMR', 'Ambarli',                               'TR', 'sea',  false),
  ('VEGUI', 'La Guaira',                             'VE', 'sea',  false),
  ('VEEGU', 'El Guamache',                           'VE', 'sea',  false),
  ('MXVER', 'Veracruz',                              'MX', 'sea',  false),
  ('MXQRO', 'Querétaro (aeropuerto)',                'MX', 'air',  false),
  ('BSNAS', 'Nassau',                                'BS', 'sea',  false),
  ('TTPOS', 'Port of Spain',                         'TT', 'sea',  false),
  ('AWBAR', 'Barcadera',                             'AW', 'sea',  false),
  ('FRLEH', 'Le Havre',                              'FR', 'sea',  false),
  ('CRSDG', 'Santo Domingo',                         'CR', 'both', false),
  ('USIYH', 'Miami Beach',                           'US', 'sea',  false),
  ('USMIO', 'Miami (aeropuerto)',                    'US', 'air',  false),
  ('USJAX', 'Jacksonville',                          'US', 'sea',  false),
  ('USRAJ', 'Rotterdam (EE. UU.)',                   'US', 'sea',  false),
  ('CUMAR', 'Mariel',                                'CU', 'sea',  false),
  ('ECPDL', 'Pedernales',                            'EC', 'both', false),
  ('GTSTC', 'Puerto Santo Tomás de Castilla',        'GT', 'sea',  false),
  ('GTGUA', 'Ciudad de Guatemala',                   'GT', 'both', false),
  ('DEBRS', 'Bremen',                                'DE', 'sea',  false),
  ('KYGEC', 'Georgetown (Islas Caimán)',             'KY', 'sea',  false)
ON CONFLICT (code) DO NOTHING;
