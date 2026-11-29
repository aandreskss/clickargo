-- 0035_stage_seeding.sql
-- Corrige: admin_create_tenant() no llamaba seed_stage_definitions().
-- Crea función interna sin verificación de rol para que el superadmin pueda
-- sembrar etapas durante la creación de un tenant (antes de ser miembro).
-- Backfill: sembrar etapas para empresas existentes que las tienen vacías.

-- ── 1. Función interna sin verificación de rol ────────────────────────────────
CREATE OR REPLACE FUNCTION private.seed_stage_definitions_internal(_tenant uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.stage_definitions WHERE tenant_id = _tenant) THEN
    RETURN;
  END IF;

  INSERT INTO public.stage_definitions
    (tenant_id, key, label, name, sort_order, mode, direction, visible_to_customer, is_terminal)
  VALUES
    (_tenant, 'draft',            'Borrador',      'Borrador',      1,  'both', 'both', false, false),
    (_tenant, 'booked',           'Reservado',     'Reservado',     2,  'both', 'both', true,  false),
    (_tenant, 'picked_up',        'Recogido',      'Recogido',      3,  'both', 'both', true,  false),
    (_tenant, 'at_origin',        'En origen',     'En origen',     4,  'both', 'both', true,  false),
    (_tenant, 'in_transit',       'En tránsito',   'En tránsito',   5,  'both', 'both', true,  false),
    (_tenant, 'at_destination',   'En destino',    'En destino',    6,  'both', 'both', true,  false),
    (_tenant, 'out_for_delivery', 'En reparto',    'En reparto',    7,  'both', 'both', true,  false),
    (_tenant, 'delivered',        'Entregado',     'Entregado',     8,  'both', 'both', true,  false),
    (_tenant, 'completed',        'Completado',    'Completado',    9,  'both', 'both', true,  true),
    (_tenant, 'cancelled',        'Cancelado',     'Cancelado',     10, 'both', 'both', false, true);
END;
$$;

-- ── 2. admin_create_tenant llama el seed al crear empresa ─────────────────────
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

  RETURN tid;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.admin_create_tenant(text, text, char, text) FROM public, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.admin_create_tenant(text, text, char, text) TO authenticated;

-- ── 3. Backfill: sembrar etapas para empresas existentes sin etapas ───────────
DO $$
DECLARE r RECORD;
BEGIN
  FOR r IN SELECT id FROM public.tenants LOOP
    IF NOT EXISTS (SELECT 1 FROM public.stage_definitions WHERE tenant_id = r.id LIMIT 1) THEN
      PERFORM private.seed_stage_definitions_internal(r.id);
    END IF;
  END LOOP;
END;
$$;
