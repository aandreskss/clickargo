-- 0017z_drop_legacy_charge_types.sql
-- Elimina la tabla charge_types por-empresa (creada en 0014) antes de que
-- 0018 la recree como catálogo global sin tenant_id.
-- Sin esto, supabase db reset falla con "relation already exists".
-- En producción marcar como applied: supabase migration repair --status applied 0017z

DROP TABLE  IF EXISTS public.charge_types CASCADE;
DROP FUNCTION IF EXISTS public.seed_default_charge_types(uuid);
