-- 0040_quote_lines_category.sql
-- Categoría obligatoria del catálogo en líneas de cotización.
-- charge_type_code: FK a charge_types, derivada en servidor (no texto libre).
-- item_description: descripción adicional libre (antes era el único campo "service").

ALTER TABLE public.quote_lines
  ADD COLUMN charge_type_code text DEFAULT 'otro'
      REFERENCES public.charge_types(code) ON UPDATE CASCADE,
  ADD COLUMN item_description  text;

-- Migrar descripción existente al nuevo campo
UPDATE public.quote_lines
SET item_description = service
WHERE service IS NOT NULL AND service <> '';

-- Forzar NOT NULL sin DEFAULT para nuevas filas
ALTER TABLE public.quote_lines
  ALTER COLUMN charge_type_code DROP DEFAULT,
  ALTER COLUMN charge_type_code SET NOT NULL;

CREATE INDEX ql_charge_type_idx ON public.quote_lines (charge_type_code);
