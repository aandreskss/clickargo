-- 0039_currencies_check.sql
-- Restricción de monedas: solo USD y DOP en columnas de moneda de negocio.
-- pre_invoices admite NULL cuando hay mezcla de monedas (Fase Cierre 3).

ALTER TABLE public.quotes
  ADD CONSTRAINT quotes_currency_check CHECK (currency IN ('USD','DOP'));

ALTER TABLE public.quote_lines
  ADD CONSTRAINT ql_currency_check CHECK (currency IN ('USD','DOP'));

ALTER TABLE public.quote_line_costs
  ADD CONSTRAINT qlc_currency_check CHECK (currency IN ('USD','DOP'));

ALTER TABLE public.shipment_charges
  ADD CONSTRAINT sc_currency_check CHECK (currency IN ('USD','DOP'));

ALTER TABLE public.shipment_charge_costs
  ADD CONSTRAINT scc_currency_check CHECK (currency IN ('USD','DOP'));

ALTER TABLE public.storage_stays
  ADD CONSTRAINT ss_currency_check CHECK (currency IN ('USD','DOP'));

ALTER TABLE public.warehouses
  ADD CONSTRAINT wh_currency_check CHECK (currency IN ('USD','DOP'));

-- pre_invoices: NULL = monedas mixtas (totales en totals_by_currency)
ALTER TABLE public.pre_invoices
  ADD CONSTRAINT pi_currency_check CHECK (currency IS NULL OR currency IN ('USD','DOP'));
