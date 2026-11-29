-- 0033_import.sql
-- Fase J: Importador de CSV desde Linbis.
-- Nuevas tablas para rastrear lotes de importación y filas individuales.
-- Columnas external_source/external_id en accounts, quotes, shipments para
-- idempotencia en re-importaciones.
-- Contenido:
--   1. Tablas import_batches e import_rows
--   2. Columnas external_source/external_id + índices parciales únicos
--   3. RLS en tablas de importación
--   4. GRANTs
--   5. revert_import_batch()  — RPC SECURITY DEFINER para deshacer lotes
--   6. log_import_event()     — wrapper público sobre private.log_security_event

-- ══════════════════════════════════════════════════════════════════════════════
-- 1. Tablas nuevas
-- ══════════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS public.import_batches (
  id               uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        uuid        NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  source           text        NOT NULL CHECK (source IN ('linbis_csv')),
  entity           text        NOT NULL CHECK (entity IN ('accounts','quotes','shipments')),
  file_name        text        NOT NULL,
  status           text        NOT NULL DEFAULT 'previewed'
                               CHECK (status IN ('previewed','imported','reverted','failed')),
  dry_run          boolean     NOT NULL DEFAULT false,
  column_mapping   jsonb,
  row_count        int         NOT NULL DEFAULT 0,
  created_count    int         NOT NULL DEFAULT 0,
  skipped_count    int         NOT NULL DEFAULT 0,
  error_count      int         NOT NULL DEFAULT 0,
  duplicate_action text        NOT NULL DEFAULT 'skip'
                               CHECK (duplicate_action IN ('skip','update')),
  created_by       uuid        NOT NULL REFERENCES auth.users(id),
  created_at       timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.import_rows (
  id                uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id          uuid        NOT NULL REFERENCES public.import_batches(id) ON DELETE CASCADE,
  row_number        int         NOT NULL,
  status            text        NOT NULL DEFAULT 'pending'
                                CHECK (status IN ('pending','ok','skipped','error')),
  message           text,
  external_id       text,
  raw_data          jsonb,
  created_record_id uuid
);

CREATE INDEX IF NOT EXISTS idx_import_rows_batch
  ON public.import_rows (batch_id, row_number);

-- ══════════════════════════════════════════════════════════════════════════════
-- 2. Columnas external_source / external_id en tablas destino
--    + índices parciales únicos para idempotencia de re-importación
-- ══════════════════════════════════════════════════════════════════════════════

ALTER TABLE public.accounts
  ADD COLUMN IF NOT EXISTS external_source text,
  ADD COLUMN IF NOT EXISTS external_id     text;

ALTER TABLE public.quotes
  ADD COLUMN IF NOT EXISTS external_source text,
  ADD COLUMN IF NOT EXISTS external_id     text;

ALTER TABLE public.shipments
  ADD COLUMN IF NOT EXISTS external_source text,
  ADD COLUMN IF NOT EXISTS external_id     text;

-- Partial UNIQUE: solo aplica cuando external_source IS NOT NULL
-- Permite que los registros "normales" (sin fuente externa) coexistan sin restricción.
CREATE UNIQUE INDEX IF NOT EXISTS uniq_accounts_external
  ON public.accounts  (tenant_id, external_source, external_id)
  WHERE external_source IS NOT NULL AND external_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uniq_quotes_external
  ON public.quotes    (tenant_id, external_source, external_id)
  WHERE external_source IS NOT NULL AND external_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uniq_shipments_external
  ON public.shipments (tenant_id, external_source, external_id)
  WHERE external_source IS NOT NULL AND external_id IS NOT NULL;

-- ══════════════════════════════════════════════════════════════════════════════
-- 3. RLS en tablas de importación
-- ══════════════════════════════════════════════════════════════════════════════

ALTER TABLE public.import_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.import_rows    ENABLE ROW LEVEL SECURITY;

-- import_batches: solo miembros activos del mismo tenant
CREATE POLICY "import_batches_tenant_isolation" ON public.import_batches
  FOR ALL
  USING (
    tenant_id IN (
      SELECT tenant_id FROM public.memberships
      WHERE user_id = auth.uid() AND is_active = true
    )
  );

-- import_rows: solo si el batch pertenece al tenant del usuario
CREATE POLICY "import_rows_tenant_isolation" ON public.import_rows
  FOR ALL
  USING (
    batch_id IN (
      SELECT ib.id FROM public.import_batches ib
      WHERE ib.tenant_id IN (
        SELECT tenant_id FROM public.memberships
        WHERE user_id = auth.uid() AND is_active = true
      )
    )
  );

-- ══════════════════════════════════════════════════════════════════════════════
-- 4. GRANTs
-- ══════════════════════════════════════════════════════════════════════════════

GRANT SELECT, INSERT, UPDATE ON public.import_batches TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.import_rows    TO authenticated;

-- ══════════════════════════════════════════════════════════════════════════════
-- 5. revert_import_batch(_batch_id uuid)
--    SECURITY DEFINER para que la deleción funcione aunque el usuario no tenga
--    DELETE directo en las tablas destino.
--    Validaciones internas: pertenencia al tenant, rol owner/admin, estado='imported'.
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

  -- Verificar que el usuario actual es owner/admin del tenant propietario del lote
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
    WHERE id IN (
      SELECT created_record_id FROM public.import_rows
      WHERE batch_id = _batch_id AND status = 'ok'
    );
  ELSIF v_entity = 'quotes' THEN
    DELETE FROM public.quotes
    WHERE id IN (
      SELECT created_record_id FROM public.import_rows
      WHERE batch_id = _batch_id AND status = 'ok'
    );
  ELSIF v_entity = 'shipments' THEN
    DELETE FROM public.shipments
    WHERE id IN (
      SELECT created_record_id FROM public.import_rows
      WHERE batch_id = _batch_id AND status = 'ok'
    );
  END IF;

  UPDATE public.import_batches
  SET status = 'reverted'
  WHERE id = _batch_id;

  PERFORM private.log_security_event(
    v_batch.tenant_id,
    'import_reverted',
    jsonb_build_object(
      'batch_id', _batch_id,
      'entity',   v_entity,
      'created_by', v_batch.created_by
    )
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.revert_import_batch(uuid) FROM public, anon;
GRANT  EXECUTE ON FUNCTION public.revert_import_batch(uuid) TO authenticated;

-- ══════════════════════════════════════════════════════════════════════════════
-- 6. log_import_event(_batch_id, _event, _meta)
--    Wrapper público sobre private.log_security_event para que las Server Actions
--    puedan registrar eventos sin usar service_role.
-- ══════════════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION public.log_import_event(
  _batch_id uuid,
  _event    text,
  _meta     jsonb DEFAULT '{}'
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_batch public.import_batches%ROWTYPE;
BEGIN
  SELECT * INTO v_batch FROM public.import_batches WHERE id = _batch_id;
  IF NOT FOUND THEN RETURN; END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.memberships
    WHERE tenant_id = v_batch.tenant_id
      AND user_id   = auth.uid()
      AND is_active = true
  ) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  PERFORM private.log_security_event(
    v_batch.tenant_id,
    _event,
    _meta || jsonb_build_object('batch_id', _batch_id)
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.log_import_event(uuid, text, jsonb) FROM public, anon;
GRANT  EXECUTE ON FUNCTION public.log_import_event(uuid, text, jsonb) TO authenticated;
