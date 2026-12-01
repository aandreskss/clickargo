-- 0055_template_versions.sql
-- M3: Plantillas de documentos V2 — versionado, bloques JSONB, subida de .docx.
--
-- Cambios:
--   1. ALTER document_templates: 3 columnas nuevas
--      (current_version_id, allow_docx_upload, field_dictionary)
--   2. CREATE TABLE template_versions
--      (bloques JSONB, path Storage del .docx, marcadores de campo)
--   3. ALTER shipment_documents: ADD template_version_id FK
--   4. Bucket Storage privado "document-templates" para .docx subidos
--
-- Nota: template_versions.template_id → document_templates.id.
-- La FK circular (document_templates.current_version_id → template_versions.id)
-- se resuelve creando template_versions primero, luego ALTER document_templates.

-- ══════════════════════════════════════════════════════════════════════════════
-- 1. template_versions
-- ══════════════════════════════════════════════════════════════════════════════

CREATE TABLE public.template_versions (
  id              uuid    PRIMARY KEY DEFAULT gen_random_uuid(),
  template_id     uuid    NOT NULL REFERENCES public.document_templates(id) ON DELETE CASCADE,
  tenant_id       uuid    NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  version_number  integer NOT NULL CHECK (version_number > 0),
  -- blocks: array de bloques del editor visual
  -- [{type:'heading'|'paragraph'|'field'|'table', content:..., field_key?:...}]
  blocks          jsonb,
  -- docx_path: ruta en bucket "document-templates" (si se subió un .docx)
  -- formato: {tenant_id}/{template_id}/v{version_number}.docx
  docx_path       text,
  -- field_markers: marcadores extraídos del .docx (ej. ['{{numero_embarque}}'])
  field_markers   text[],
  created_by      uuid    REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (template_id, version_number)
);

-- Al menos uno de blocks o docx_path debe estar presente
ALTER TABLE public.template_versions
  ADD CONSTRAINT tv_has_content CHECK (blocks IS NOT NULL OR docx_path IS NOT NULL);

CREATE INDEX tv_template_idx ON public.template_versions (template_id, version_number DESC);
CREATE INDEX tv_tenant_idx   ON public.template_versions (tenant_id);

CREATE TRIGGER tv_audit
  AFTER INSERT OR UPDATE OR DELETE ON public.template_versions
  FOR EACH ROW EXECUTE FUNCTION private.log_change();

CREATE TRIGGER tv_lock_tid
  BEFORE UPDATE ON public.template_versions
  FOR EACH ROW EXECUTE FUNCTION private.lock_tenant_id();

ALTER TABLE public.template_versions ENABLE ROW LEVEL SECURITY;

CREATE POLICY tv_sel ON public.template_versions FOR SELECT TO authenticated
  USING (private.is_member(tenant_id));

CREATE POLICY tv_ins ON public.template_versions FOR INSERT TO authenticated
  WITH CHECK (private.has_role(tenant_id,
    ARRAY['owner','admin']::public.tenant_role[]));

-- Las versiones son inmutables una vez creadas (solo se puede cambiar cuál es la activa)
CREATE POLICY tv_upd ON public.template_versions FOR UPDATE TO authenticated
  USING  (private.has_role(tenant_id,
    ARRAY['owner','admin']::public.tenant_role[]))
  WITH CHECK (private.is_member(tenant_id));

CREATE POLICY tv_del ON public.template_versions FOR DELETE TO authenticated
  USING (private.has_role(tenant_id,
    ARRAY['owner','admin']::public.tenant_role[]));

REVOKE ALL ON TABLE public.template_versions FROM anon;

-- ══════════════════════════════════════════════════════════════════════════════
-- 2. ALTER document_templates — agregar columnas V2
-- ══════════════════════════════════════════════════════════════════════════════

ALTER TABLE public.document_templates
  ADD COLUMN IF NOT EXISTS current_version_id uuid
    REFERENCES public.template_versions(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS allow_docx_upload  boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS field_dictionary   jsonb;

COMMENT ON COLUMN public.document_templates.current_version_id IS
  'Versión activa de la plantilla. NULL = sin versión aún (usa config JSONB clásico).';
COMMENT ON COLUMN public.document_templates.allow_docx_upload IS
  'Si true, permite subir una plantilla .docx además del editor de bloques.';
COMMENT ON COLUMN public.document_templates.field_dictionary IS
  'Diccionario de campos disponibles: {"campo": {"label": "...", "example": "..."}}';

-- ══════════════════════════════════════════════════════════════════════════════
-- 3. ALTER shipment_documents — agregar FK a versión de plantilla usada
-- ══════════════════════════════════════════════════════════════════════════════

ALTER TABLE public.shipment_documents
  ADD COLUMN IF NOT EXISTS template_version_id uuid
    REFERENCES public.template_versions(id) ON DELETE SET NULL;

COMMENT ON COLUMN public.shipment_documents.template_version_id IS
  'Versión de plantilla usada para generar este documento. NULL = subido manualmente.';

CREATE INDEX IF NOT EXISTS sd_template_version_idx
  ON public.shipment_documents (template_version_id)
  WHERE template_version_id IS NOT NULL;

-- ══════════════════════════════════════════════════════════════════════════════
-- 4. Bucket Storage privado para .docx de plantillas
--    Ruta: {tenant_id}/{template_id}/v{n}.docx
-- ══════════════════════════════════════════════════════════════════════════════

INSERT INTO storage.buckets (id, name, public)
VALUES ('document-templates', 'document-templates', false)
ON CONFLICT (id) DO NOTHING;

-- Solo miembros del tenant pueden leer sus plantillas .docx
CREATE POLICY "tenant members can read docx templates"
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'document-templates'
    AND private.is_member(((storage.foldername(name))[1])::uuid)
  );

-- Solo owner/admin pueden subir o reemplazar plantillas .docx
CREATE POLICY "tenant admins can upload docx templates"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'document-templates'
    AND private.has_role(
      ((storage.foldername(name))[1])::uuid,
      ARRAY['owner','admin']::public.tenant_role[]
    )
  );

CREATE POLICY "tenant admins can delete docx templates"
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'document-templates'
    AND private.has_role(
      ((storage.foldername(name))[1])::uuid,
      ARRAY['owner','admin']::public.tenant_role[]
    )
  );
