-- 0063_hoja_costos_unificada.sql
-- Une la hoja de costos con la pestaña de cargos (un solo tab en la UI).
-- Permite además tener hojas de costos estimadas en cotizaciones.
--
-- 1. cost_sheets.quote_id  — vincula una hoja de costos a una cotización
-- 2. cost_sheet_lines.cost_type — 'estimated' (cotización) | 'real' (embarque, default)

-- ══════════════════════════════════════════════════════════════════════════════
-- 1. quote_id en cost_sheets
-- ══════════════════════════════════════════════════════════════════════════════

ALTER TABLE public.cost_sheets
  ADD COLUMN IF NOT EXISTS quote_id uuid REFERENCES public.quotes(id) ON DELETE SET NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uniq_cost_sheets_quote
  ON public.cost_sheets (tenant_id, quote_id)
  WHERE quote_id IS NOT NULL;

-- ══════════════════════════════════════════════════════════════════════════════
-- 2. cost_type en cost_sheet_lines
-- ══════════════════════════════════════════════════════════════════════════════

ALTER TABLE public.cost_sheet_lines
  ADD COLUMN IF NOT EXISTS cost_type text NOT NULL DEFAULT 'real'
  CHECK (cost_type IN ('estimated', 'real'));
