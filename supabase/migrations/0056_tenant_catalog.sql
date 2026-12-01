-- 0056_tenant_catalog.sql
-- M3: Catálogo propio por empresa y propuestas al catálogo global.
--
-- Tablas:
--   1. tenant_catalog_entries  — entradas del catálogo propias de la empresa
--      (aerolíneas, aeropuertos, puertos o carriers que el catálogo global aún no tiene)
--   2. catalog_proposals       — propuestas de la empresa al catálogo global
--      (el superadmin aprueba o rechaza)

-- ══════════════════════════════════════════════════════════════════════════════
-- 1. tenant_catalog_entries
--    entry_type: 'port' | 'airport' | 'airline' | 'carrier' | 'incoterm'
--    code: código único dentro de (tenant, entry_type)
-- ══════════════════════════════════════════════════════════════════════════════

CREATE TABLE public.tenant_catalog_entries (
  id          uuid    PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid    NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  entry_type  text    NOT NULL
              CHECK (entry_type IN ('port','airport','airline','carrier','incoterm')),
  code        text    NOT NULL,
  name        text    NOT NULL,
  metadata    jsonb,
  active      boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, entry_type, code)
);

CREATE INDEX tce_tenant_type_idx ON public.tenant_catalog_entries (tenant_id, entry_type, active);

CREATE TRIGGER tce_audit
  AFTER INSERT OR UPDATE OR DELETE ON public.tenant_catalog_entries
  FOR EACH ROW EXECUTE FUNCTION private.log_change();

CREATE TRIGGER tce_updated
  BEFORE UPDATE ON public.tenant_catalog_entries
  FOR EACH ROW EXECUTE FUNCTION private.touch_updated_at();

CREATE TRIGGER tce_lock_tid
  BEFORE UPDATE ON public.tenant_catalog_entries
  FOR EACH ROW EXECUTE FUNCTION private.lock_tenant_id();

ALTER TABLE public.tenant_catalog_entries ENABLE ROW LEVEL SECURITY;

CREATE POLICY tce_sel ON public.tenant_catalog_entries FOR SELECT TO authenticated
  USING (private.is_member(tenant_id));

CREATE POLICY tce_ins ON public.tenant_catalog_entries FOR INSERT TO authenticated
  WITH CHECK (private.has_role(tenant_id,
    ARRAY['owner','admin','manager']::public.tenant_role[]));

CREATE POLICY tce_upd ON public.tenant_catalog_entries FOR UPDATE TO authenticated
  USING  (private.has_role(tenant_id,
    ARRAY['owner','admin','manager']::public.tenant_role[]))
  WITH CHECK (private.is_member(tenant_id));

CREATE POLICY tce_del ON public.tenant_catalog_entries FOR DELETE TO authenticated
  USING (private.has_role(tenant_id,
    ARRAY['owner','admin']::public.tenant_role[]));

REVOKE ALL ON TABLE public.tenant_catalog_entries FROM anon;

-- ══════════════════════════════════════════════════════════════════════════════
-- 2. catalog_proposals
--    Una empresa propone agregar una entrada al catálogo global.
--    El superadmin puede aprobar (→ INSERT en tabla global) o rechazar.
--    status: 'pending' | 'approved' | 'rejected'
-- ══════════════════════════════════════════════════════════════════════════════

CREATE TABLE public.catalog_proposals (
  id              uuid    PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid    NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  entry_type      text    NOT NULL
                  CHECK (entry_type IN ('port','airport','airline','carrier','incoterm')),
  code            text,            -- código propuesto (puede ser vacío si no se conoce)
  name            text    NOT NULL,
  metadata        jsonb,           -- datos adicionales (país, IATA, etc.)
  status          text    NOT NULL DEFAULT 'pending'
                  CHECK (status IN ('pending','approved','rejected')),
  reviewed_by     uuid    REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at     timestamptz,
  reviewer_notes  text,
  created_by      uuid    NOT NULL REFERENCES auth.users(id),
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX cp_tenant_idx  ON public.catalog_proposals (tenant_id, status, created_at DESC);
CREATE INDEX cp_status_idx  ON public.catalog_proposals (status, created_at DESC);  -- para superadmin

CREATE TRIGGER cp_audit
  AFTER INSERT OR UPDATE OR DELETE ON public.catalog_proposals
  FOR EACH ROW EXECUTE FUNCTION private.log_change();

CREATE TRIGGER cp_lock_tid
  BEFORE UPDATE ON public.catalog_proposals
  FOR EACH ROW EXECUTE FUNCTION private.lock_tenant_id();

ALTER TABLE public.catalog_proposals ENABLE ROW LEVEL SECURITY;

-- Los miembros del tenant ven sus propias propuestas
CREATE POLICY cp_sel_tenant ON public.catalog_proposals FOR SELECT TO authenticated
  USING (private.is_member(tenant_id));

-- Cualquier miembro puede proponer (no solo admin)
CREATE POLICY cp_ins ON public.catalog_proposals FOR INSERT TO authenticated
  WITH CHECK (private.is_member(tenant_id) AND created_by = auth.uid());

-- Solo el sistema (service_role) actualiza el status — no hay política UPDATE para autenticados
-- Esto evita que los tenants acepten sus propias propuestas

REVOKE ALL ON TABLE public.catalog_proposals FROM anon;
-- No REVOKE UPDATE de authenticated porque RLS sin política UPDATE = denegado por defecto
-- (RLS habilitado + sin política = deny all para ese verbo)
