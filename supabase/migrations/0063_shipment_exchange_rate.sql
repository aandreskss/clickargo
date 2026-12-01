-- 0063_shipment_exchange_rate.sql
-- La hoja de costos (M2) lee shipments.exchange_rate, pero ninguna migración creó la
-- columna. Al no existir, el SELECT de /embarques/[id] falla completo y la página
-- devuelve 404 para TODOS los embarques; también fallan el PDF y el reporte de hoja
-- de costos y las plantillas de documentos.
--
-- Nullable a propósito: el código usa `exchange_rate ?? 1` (sin conversión).

ALTER TABLE public.shipments
  ADD COLUMN IF NOT EXISTS exchange_rate numeric(10,4)
  CHECK (exchange_rate IS NULL OR exchange_rate > 0);

COMMENT ON COLUMN public.shipments.exchange_rate IS
  'Tasa DOP por USD del embarque para la hoja de costos y reembolsables. NULL = 1 (sin conversión).';
