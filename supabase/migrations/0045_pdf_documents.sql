-- 0045_pdf_documents.sql
-- Cierre 6: Documentos que genera el sistema
--
-- 1. ADD address a accounts (para BL/AWB: dirección de shipper/consignee)
-- 2. ADD freight_terms a shipments (Prepaid / Collect para BL)
-- 3. Ampliar CHECK en shipment_documents.kind (8 tipos nuevos + cargo_insurance)
-- 4. Ampliar CHECK en document_templates.kind (8 tipos nuevos de plantilla)
-- 5. Índice adicional para filtrar documentos por tipo
-- ════════════════════════════════════════════════════════════════════════════

-- ── 1. ADD address a accounts ─────────────────────────────────────────────

ALTER TABLE public.accounts
  ADD COLUMN IF NOT EXISTS address text;

COMMENT ON COLUMN public.accounts.address IS
  'Dirección postal de la empresa. Usada en documentos de embarque (BL, AWB).';

-- ── 2. ADD freight_terms a shipments ─────────────────────────────────────

ALTER TABLE public.shipments
  ADD COLUMN IF NOT EXISTS freight_terms text
    CHECK (freight_terms IN ('prepaid', 'collect'));

COMMENT ON COLUMN public.shipments.freight_terms IS
  'Condición de pago del flete: prepaid = prepagado, collect = por cobrar.';

-- ── 3. Ampliar CHECK en shipment_documents.kind ───────────────────────────
-- DROP + ADD porque PostgreSQL no permite modificar una constraint CHECK existente.

ALTER TABLE public.shipment_documents
  DROP CONSTRAINT IF EXISTS shipment_documents_kind_check;

ALTER TABLE public.shipment_documents
  ADD CONSTRAINT shipment_documents_kind_check
  CHECK (kind IN (
    -- Documentos de transporte (subidos o generados)
    'bl', 'hbl', 'awb', 'hawb',
    -- Documentos comerciales (subidos por operador)
    'commercial_invoice', 'packing_list', 'customs_declaration', 'cargo_insurance',
    -- Documentos generados por el sistema
    'arrival_notice', 'booking_request', 'booking_confirmation',
    'sales_sheet', 'shipping_instructions',
    -- Catch-all
    'other'
  ));

-- ── 4. Ampliar CHECK en document_templates.kind ───────────────────────────

ALTER TABLE public.document_templates
  DROP CONSTRAINT IF EXISTS document_templates_kind_check;

ALTER TABLE public.document_templates
  ADD CONSTRAINT document_templates_kind_check
  CHECK (kind IN (
    'quote', 'arrival_notice', 'pre_invoice',
    'bl', 'hbl', 'awb', 'hawb',
    'booking_request', 'booking_confirmation',
    'sales_sheet', 'shipping_instructions'
  ));

-- ── 5. Índice adicional para filtrar documentos por tipo ──────────────────

CREATE INDEX IF NOT EXISTS sd_kind_idx
  ON public.shipment_documents (tenant_id, kind);
