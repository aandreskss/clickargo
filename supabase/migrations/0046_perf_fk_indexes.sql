-- 0046_perf_fk_indexes.sql
-- CIERRE 9: Índices en claves foráneas sin índice explícito.
-- Auditados mediante el consejo de rendimiento de Supabase:
--   "unindexed_foreign_keys" — toda FK de UUID o texto debe tener índice para
--   evitar seq scans en JOINs y para acelerar ON DELETE RESTRICT/CASCADE.
--
-- Tablas con FKs corregidas:
--   shipments              — carrier, shipper, consignee, notify, ports, incoterm, agent
--   shipment_charges       — charge_type_id, bill_to_account_id
--   storage_stays          — provider_account_id
--   pre_invoice_lines      — shipment_id (si no fue indexado antes)
--   notification_queue     — account_id
--   outbound_emails        — related_id (índice sobre (related_type, related_id))
--   shipment_documents     — uploaded_by, shipment_id, quote_id

-- ── shipments ─────────────────────────────────────────────────────────────────

-- carrier_account_id: naviera o aerolínea; se usa en JOINs de reportes
CREATE INDEX IF NOT EXISTS shipments_carrier_idx
  ON public.shipments (carrier_account_id)
  WHERE carrier_account_id IS NOT NULL;

-- shipper_account_id, consignee_account_id, notify_party_account_id:
-- usados en PDF BL/AWB y en búsquedas de embarque por cliente
CREATE INDEX IF NOT EXISTS shipments_shipper_idx
  ON public.shipments (shipper_account_id)
  WHERE shipper_account_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS shipments_consignee_idx
  ON public.shipments (consignee_account_id)
  WHERE consignee_account_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS shipments_notify_party_idx
  ON public.shipments (notify_party_account_id)
  WHERE notify_party_account_id IS NOT NULL;

-- origin_agent_account_id: agente de origen; filtrable en listados
CREATE INDEX IF NOT EXISTS shipments_origin_agent_idx
  ON public.shipments (origin_agent_account_id)
  WHERE origin_agent_account_id IS NOT NULL;

-- origin_port_id / destination_port_id (text FK → ports.code):
-- usados en la ruta POL/POD de embarques
CREATE INDEX IF NOT EXISTS shipments_origin_port_idx
  ON public.shipments (origin_port_id)
  WHERE origin_port_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS shipments_dest_port_idx
  ON public.shipments (destination_port_id)
  WHERE destination_port_id IS NOT NULL;

-- incoterm (text FK → incoterms.code): filtrable en reportes
CREATE INDEX IF NOT EXISTS shipments_incoterm_idx
  ON public.shipments (incoterm)
  WHERE incoterm IS NOT NULL;

-- ── shipment_charges ─────────────────────────────────────────────────────────

-- charge_type_id (text FK → charge_types.code): usado en agrupación de reportes
CREATE INDEX IF NOT EXISTS sc_charge_type_idx
  ON public.shipment_charges (charge_type_id);

-- bill_to_account_id: usado en CxP report para agrupar por proveedor
CREATE INDEX IF NOT EXISTS sc_bill_to_idx
  ON public.shipment_charges (bill_to_account_id)
  WHERE bill_to_account_id IS NOT NULL;

-- ── storage_stays ─────────────────────────────────────────────────────────────

-- provider_account_id (Rodemsa, Antillean, etc.): filtrable en reportes de CxP
CREATE INDEX IF NOT EXISTS ss_provider_idx
  ON public.storage_stays (provider_account_id)
  WHERE provider_account_id IS NOT NULL;

-- ── pre_invoice_lines ─────────────────────────────────────────────────────────

-- shipment_id: se usa para buscar las líneas de un embarque en facturas mixtas
CREATE INDEX IF NOT EXISTS pil_shipment_idx
  ON public.pre_invoice_lines (shipment_id)
  WHERE shipment_id IS NOT NULL;

-- ── notification_queue ────────────────────────────────────────────────────────

-- account_id: se consulta para notificaciones pendientes de un cliente
CREATE INDEX IF NOT EXISTS nq_account_idx
  ON public.notification_queue (tenant_id, account_id)
  WHERE processed_at IS NULL;

-- ── outbound_emails ───────────────────────────────────────────────────────────

-- related_type + related_id: usado en el log de correos del detalle de prefactura
CREATE INDEX IF NOT EXISTS oe_related_idx
  ON public.outbound_emails (related_type, related_id)
  WHERE related_id IS NOT NULL;

-- ── shipment_documents ────────────────────────────────────────────────────────

-- shipment_id: consulta del tab Documentos de un embarque
CREATE INDEX IF NOT EXISTS sd_shipment_idx
  ON public.shipment_documents (shipment_id)
  WHERE shipment_id IS NOT NULL;

-- quote_id: consulta de documentos asociados a una cotización
CREATE INDEX IF NOT EXISTS sd_quote_idx
  ON public.shipment_documents (quote_id)
  WHERE quote_id IS NOT NULL;

-- uploaded_by: auditoría de quién subió cada documento
CREATE INDEX IF NOT EXISTS sd_uploader_idx
  ON public.shipment_documents (uploaded_by)
  WHERE uploaded_by IS NOT NULL;

-- sd_kind_idx ya se creó en 0045_pdf_documents.sql;
-- este archivo solo agrega los índices faltantes.
