-- 0034_perf_indexes.sql
-- Índices de rendimiento para consultas críticas en rutas de alta frecuencia.

-- memberships se consulta en CADA request de layout para resolver tenant+rol del usuario.
-- El índice parcial (is_active = true) reduce el scan al subconjunto relevante.
CREATE INDEX IF NOT EXISTS idx_memberships_user_active
  ON public.memberships(user_id, tenant_id)
  WHERE is_active = true;

-- Apoyo para búsqueda de embarques por referencia de cliente en listados y filtros.
CREATE INDEX IF NOT EXISTS idx_shipments_reference
  ON public.shipments(tenant_id, customer_reference)
  WHERE customer_reference IS NOT NULL;

-- Apoyo para listado de import_batches por tenant (panel de importaciones).
CREATE INDEX IF NOT EXISTS idx_import_batches_tenant_created
  ON public.import_batches(tenant_id, created_at DESC);

-- Apoyo para listado de import_rows con errores (exportación de CSV de errores).
CREATE INDEX IF NOT EXISTS idx_import_rows_batch_status
  ON public.import_rows(batch_id, status);
