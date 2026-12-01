-- 0061_n3_catalog.sql
-- N3: Catálogo propio por empresa — referencias en embarques/masters, validación y migración.
--
-- 1. shipments: columnas tce para referencias a entradas propias de puertos
-- 2. masters: mismas columnas
-- 3. catalog_proposals: columnas para correcciones y trazabilidad de fusiones
-- 4. search_unified_catalog: RPC SECURITY DEFINER (global + propio por tenant)

-- ══════════════════════════════════════════════════════════════════════════════
-- 1. shipments — referencias a entradas propias de puertos
-- ══════════════════════════════════════════════════════════════════════════════

ALTER TABLE public.shipments
  ADD COLUMN IF NOT EXISTS origin_port_tce_id      uuid
    REFERENCES public.tenant_catalog_entries(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS destination_port_tce_id uuid
    REFERENCES public.tenant_catalog_entries(id) ON DELETE SET NULL;

-- Índices para lookups en la migración al aprobar
CREATE INDEX IF NOT EXISTS shipments_origin_tce_idx
  ON public.shipments (origin_port_tce_id)
  WHERE origin_port_tce_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS shipments_dest_tce_idx
  ON public.shipments (destination_port_tce_id)
  WHERE destination_port_tce_id IS NOT NULL;

-- ══════════════════════════════════════════════════════════════════════════════
-- 2. masters — mismas columnas
-- ══════════════════════════════════════════════════════════════════════════════

ALTER TABLE public.masters
  ADD COLUMN IF NOT EXISTS origin_port_tce_id      uuid
    REFERENCES public.tenant_catalog_entries(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS destination_port_tce_id uuid
    REFERENCES public.tenant_catalog_entries(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS masters_origin_tce_idx
  ON public.masters (origin_port_tce_id)
  WHERE origin_port_tce_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS masters_dest_tce_idx
  ON public.masters (destination_port_tce_id)
  WHERE destination_port_tce_id IS NOT NULL;

-- ══════════════════════════════════════════════════════════════════════════════
-- 3. catalog_proposals — columnas de trazabilidad
-- ══════════════════════════════════════════════════════════════════════════════

ALTER TABLE public.catalog_proposals
  -- Entrada propia que originó la propuesta (para migrar referencias al aprobar)
  ADD COLUMN IF NOT EXISTS tce_entry_id      uuid
    REFERENCES public.tenant_catalog_entries(id) ON DELETE SET NULL,
  -- Para "Proponer corrección": código del entry global que se quiere corregir
  ADD COLUMN IF NOT EXISTS target_global_code text,
  -- Distingue nueva entrada vs. corrección de existente
  ADD COLUMN IF NOT EXISTS is_correction      boolean NOT NULL DEFAULT false,
  -- Al fusionar: la propuesta descartada apunta a la aprobada
  ADD COLUMN IF NOT EXISTS merged_into_id     uuid
    REFERENCES public.catalog_proposals(id) ON DELETE SET NULL;

-- ══════════════════════════════════════════════════════════════════════════════
-- 4. search_unified_catalog — RPC SECURITY DEFINER
--    Combina catálogo global + entradas propias del tenant.
--    Parámetros:
--      _tenant      uuid  — tenant que llama
--      _entry_type  text  — 'port' | 'airport' | 'airline' | 'carrier'
--      _query       text  — búsqueda por código o nombre ('' = todos)
--      _port_type   text  — solo cuando type='port': 'sea'|'air'|'both'|NULL=todos
-- ══════════════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION public.search_unified_catalog(
  _tenant     uuid,
  _entry_type text,
  _query      text DEFAULT '',
  _port_type  text DEFAULT NULL
) RETURNS TABLE (
  tce_id        uuid,
  code          text,
  name          text,
  country_code  text,
  source        text,
  is_featured   boolean,
  metadata      jsonb
) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT private.is_member(_tenant) THEN RETURN; END IF;

  IF _entry_type = 'port' THEN
    RETURN QUERY
      -- Globales
      SELECT NULL::uuid,
             p.code,
             p.name,
             p.country_code::text,
             'global'::text,
             p.is_featured,
             NULL::jsonb
      FROM   public.ports p
      WHERE  (_query = ''
              OR p.code ILIKE '%' || _query || '%'
              OR p.name ILIKE '%' || _query || '%')
        AND  (_port_type IS NULL
              OR p.type = _port_type
              OR p.type = 'both')
      UNION ALL
      -- Propias del tenant
      SELECT tce.id,
             tce.code,
             tce.name,
             COALESCE(tce.metadata->>'country_code', '??'),
             'own'::text,
             false,
             tce.metadata
      FROM   public.tenant_catalog_entries tce
      WHERE  tce.tenant_id  = _tenant
        AND  tce.entry_type = 'port'
        AND  tce.active     = true
        AND  (_query = ''
              OR tce.code ILIKE '%' || _query || '%'
              OR tce.name ILIKE '%' || _query || '%')
        AND  (_port_type IS NULL
              OR COALESCE(tce.metadata->>'port_type', 'both') = _port_type
              OR COALESCE(tce.metadata->>'port_type', 'both') = 'both')
      ORDER BY source DESC, name   -- 'own' > 'global' alfabéticamente
      LIMIT 100;

  ELSIF _entry_type = 'airline' THEN
    RETURN QUERY
      SELECT NULL::uuid,
             COALESCE(a.iata_code::text, a.icao_code::text),
             a.name,
             COALESCE(a.country_code::text, '??'),
             'global'::text,
             false,
             NULL::jsonb
      FROM   public.airlines a
      WHERE  a.active = true
        AND  (_query = ''
              OR COALESCE(a.iata_code::text, '') ILIKE '%' || _query || '%'
              OR COALESCE(a.icao_code::text, '') ILIKE '%' || _query || '%'
              OR a.name ILIKE '%' || _query || '%')
      UNION ALL
      SELECT tce.id,
             tce.code,
             tce.name,
             COALESCE(tce.metadata->>'country_code', '??'),
             'own'::text,
             false,
             tce.metadata
      FROM   public.tenant_catalog_entries tce
      WHERE  tce.tenant_id  = _tenant
        AND  tce.entry_type = 'airline'
        AND  tce.active     = true
        AND  (_query = ''
              OR tce.code ILIKE '%' || _query || '%'
              OR tce.name ILIKE '%' || _query || '%')
      ORDER BY source DESC, name
      LIMIT 100;

  ELSIF _entry_type = 'airport' THEN
    RETURN QUERY
      SELECT NULL::uuid,
             ap.iata_code::text,
             ap.name,
             COALESCE(ap.country_code::text, '??'),
             'global'::text,
             false,
             NULL::jsonb
      FROM   public.airports ap
      WHERE  ap.active = true
        AND  (_query = ''
              OR ap.iata_code::text ILIKE '%' || _query || '%'
              OR ap.name ILIKE '%' || _query || '%')
      UNION ALL
      SELECT tce.id,
             tce.code,
             tce.name,
             COALESCE(tce.metadata->>'country_code', '??'),
             'own'::text,
             false,
             tce.metadata
      FROM   public.tenant_catalog_entries tce
      WHERE  tce.tenant_id  = _tenant
        AND  tce.entry_type = 'airport'
        AND  tce.active     = true
        AND  (_query = ''
              OR tce.code ILIKE '%' || _query || '%'
              OR tce.name ILIKE '%' || _query || '%')
      ORDER BY source DESC, name
      LIMIT 100;

  ELSIF _entry_type = 'carrier' THEN
    -- Navieras: no hay tabla global; solo entradas propias (y accounts como carriers)
    RETURN QUERY
      SELECT tce.id,
             tce.code,
             tce.name,
             COALESCE(tce.metadata->>'country_code', '??'),
             'own'::text,
             false,
             tce.metadata
      FROM   public.tenant_catalog_entries tce
      WHERE  tce.tenant_id  = _tenant
        AND  tce.entry_type = 'carrier'
        AND  tce.active     = true
        AND  (_query = ''
              OR tce.code ILIKE '%' || _query || '%'
              OR tce.name ILIKE '%' || _query || '%')
      ORDER BY name
      LIMIT 100;
  END IF;
END;
$$;

REVOKE ALL    ON FUNCTION public.search_unified_catalog(uuid, text, text, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.search_unified_catalog(uuid, text, text, text) TO authenticated;
