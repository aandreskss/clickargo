-- 0047_neutral_bootstrap.sql
-- Dos cambios para arquitectura multiempresa:
--
-- 1. get_entity_prefix: retorna '' cuando no hay config en tenant_prefix_config.
--    Antes retornaba los prefijos de Box To Go (BXCT-, BXTGMI-, etc.) como defaults
--    del sistema, lo que hacía que toda empresa nueva usara silenciosamente esos
--    prefijos. Ahora retorna '' y el asistente de configuración inicial guía al
--    owner a establecer sus propios prefijos.
--
-- 2. admin_create_tenant: eliminar la llamada a seed_default_warehouses_internal.
--    Los almacenes (Rodemsa, Global Storage, Antillean) son datos de Box To Go,
--    no de la plataforma. Las empresas nuevas empiezan sin almacenes y los crean
--    desde Ajustes o vía scripts/seed-tenant.ts (ejecución manual por cliente).
--
-- Box To Go NO se ve afectada: ya tiene sus almacenes y prefijos en BD.

-- ══════════════════════════════════════════════════════════════════════════════
-- 1. get_entity_prefix con defaults neutrales
-- ══════════════════════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.get_entity_prefix(_tenant uuid, _key text)
RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT COALESCE(
    (SELECT prefix
     FROM public.tenant_prefix_config
     WHERE tenant_id = _tenant AND entity_key = _key),
    ''
  );
$$;

REVOKE EXECUTE ON FUNCTION public.get_entity_prefix(uuid, text) FROM public, anon;
GRANT  EXECUTE ON FUNCTION public.get_entity_prefix(uuid, text) TO authenticated;

-- ══════════════════════════════════════════════════════════════════════════════
-- 2. admin_create_tenant sin seed de almacenes
-- ══════════════════════════════════════════════════════════════════════════════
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

  -- Siembra solo las etapas genéricas de embarque (plataforma).
  -- Almacenes, prefijos, ERP e integraciones son datos de la empresa
  -- y se configuran en Ajustes o vía scripts/seed-tenant.ts.
  PERFORM private.seed_stage_definitions_internal(tid);

  RETURN tid;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.admin_create_tenant(text, text, char, text) FROM public, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.admin_create_tenant(text, text, char, text) TO authenticated;
