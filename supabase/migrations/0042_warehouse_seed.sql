-- 0042_warehouse_seed.sql
-- Siembra los almacenes predeterminados de Box To Go por empresa:
--   • Rodemsa        — cobro mensual, 0 días libres, tarifa variable
--   • Global Storage — cobro mensual, 0 días libres, tarifa variable
--   • Antillean      — cobro por ft3/día, 30 días libres, 0.50 USD/ft3/día
-- Idempotente: ON CONFLICT (tenant_id, name) DO NOTHING.
-- admin_create_tenant actualizado para llamar seed al crear empresa.

-- ── 1. Función interna de seed ─────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION private.seed_default_warehouses_internal(_tenant uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.warehouses
    (tenant_id, name, billing_unit, default_free_days, default_rate, currency, notes)
  VALUES
    (_tenant, 'Rodemsa',        'month', 0,  0.00, 'USD', 'Tarifa negociada — actualizar manualmente.'),
    (_tenant, 'Global Storage', 'month', 0,  0.00, 'USD', 'Tarifa negociada — actualizar manualmente.'),
    (_tenant, 'Antillean',      'ft3',   30, 0.50, 'USD', 'Miami→RD. 30 días libres, 0.50 USD/ft3/día.')
  ON CONFLICT (tenant_id, name) DO NOTHING;
END;
$$;

-- ── 2. RPC pública — solo owner/admin puede llamarla manualmente ───────────────
CREATE OR REPLACE FUNCTION public.seed_default_warehouses(_tenant uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF NOT private.has_role(_tenant, ARRAY['owner','admin']::public.tenant_role[]) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;
  PERFORM private.seed_default_warehouses_internal(_tenant);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.seed_default_warehouses(uuid) FROM public, anon;
GRANT  EXECUTE ON FUNCTION public.seed_default_warehouses(uuid) TO authenticated;

-- ── 3. admin_create_tenant: agregar seed de almacenes ─────────────────────────
CREATE OR REPLACE FUNCTION public.admin_create_tenant(
  _slug text, _name text, _country char(2), _owner_email text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  tid uuid;
  uid uuid;
  loc text; tz text;
BEGIN
  IF NOT private.is_superadmin() THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  IF EXISTS (SELECT 1 FROM public.reserved_slugs WHERE slug = lower(_slug)) THEN
    RAISE EXCEPTION 'reservado: ese subdominio está reservado';
  END IF;

  IF upper(_country) = 'US' THEN loc := 'en-US'; tz := 'America/New_York';
  ELSE loc := 'es-DO'; tz := 'America/Santo_Domingo'; END IF;

  INSERT INTO public.tenants (slug, name, country, locale, timezone, trial_ends_at)
  VALUES (lower(_slug), _name, upper(_country), loc, tz, now() + interval '14 days')
  RETURNING id INTO tid;

  SELECT u.id INTO uid FROM auth.users u WHERE lower(u.email) = lower(_owner_email) LIMIT 1;
  IF uid IS NOT NULL THEN
    INSERT INTO public.memberships (tenant_id, user_id, role, can_see_costs)
    VALUES (tid, uid, 'owner', true);
  ELSE
    INSERT INTO public.tenant_invites (tenant_id, email, role)
    VALUES (tid, lower(_owner_email), 'owner');
  END IF;

  PERFORM private.seed_stage_definitions_internal(tid);
  PERFORM private.seed_default_warehouses_internal(tid);

  RETURN tid;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.admin_create_tenant(text, text, char, text) FROM public, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.admin_create_tenant(text, text, char, text) TO authenticated;

-- ── 4. Backfill: sembrar almacenes para empresas existentes ───────────────────
DO $$
DECLARE r RECORD;
BEGIN
  FOR r IN SELECT id FROM public.tenants LOOP
    PERFORM private.seed_default_warehouses_internal(r.id);
  END LOOP;
END;
$$;
