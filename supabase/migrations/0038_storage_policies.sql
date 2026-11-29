-- 0038_storage_policies.sql
-- CIERRE 2: políticas de Storage.
-- Limita tamaño y tipos MIME de los buckets.
-- Restringe acceso de escritura: viewer no sube nada.
-- Los DELETE de storage.objects deben ir acompañados de log en la Server Action
-- (ver src/app/actions/documents.ts → deleteDocument → log security_events antes de llamar storage.remove).

-- ══════════════════════════════════════════════════════════════════════════════
-- 1. Bucket: documents — 20 MB · PDF + imágenes comunes
-- ══════════════════════════════════════════════════════════════════════════════

UPDATE storage.buckets
SET
  file_size_limit    = 20971520,  -- 20 MB
  allowed_mime_types = ARRAY[
    'application/pdf',
    'image/jpeg',
    'image/png',
    'image/webp'
  ]
WHERE name = 'documents';

-- ══════════════════════════════════════════════════════════════════════════════
-- 2. Bucket: tenant-assets — 2 MB · imágenes (sin SVG por riesgo XSS)
-- ══════════════════════════════════════════════════════════════════════════════

UPDATE storage.buckets
SET
  file_size_limit    = 2097152,  -- 2 MB
  allowed_mime_types = ARRAY[
    'image/jpeg',
    'image/png',
    'image/gif',
    'image/webp'
  ]
WHERE name = 'tenant-assets';

-- ══════════════════════════════════════════════════════════════════════════════
-- 3. Políticas RLS en storage.objects — documents bucket
-- ══════════════════════════════════════════════════════════════════════════════
-- Patrón: archivos bajo /{tenant_id}/{shipment_id}/{uuid}.ext
-- La carpeta raíz identifica al tenant.

-- SELECT: miembros ven documentos de su empresa
DROP POLICY IF EXISTS "documents: miembros leen" ON storage.objects;
CREATE POLICY "documents: miembros leen" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'documents'
    AND private.is_member((storage.foldername(name))[1]::uuid)
  );

-- INSERT: solo roles operativos suben documentos (no viewer, no customer)
DROP POLICY IF EXISTS "documents: staff sube" ON storage.objects;
CREATE POLICY "documents: staff sube" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'documents'
    AND private.has_role(
      (storage.foldername(name))[1]::uuid,
      ARRAY['owner','admin','manager','operator','finance','sales']::public.tenant_role[]
    )
  );

-- UPDATE: solo roles operativos actualizan metadatos
DROP POLICY IF EXISTS "documents: staff actualiza" ON storage.objects;
CREATE POLICY "documents: staff actualiza" ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'documents'
    AND private.has_role(
      (storage.foldername(name))[1]::uuid,
      ARRAY['owner','admin','manager','operator','finance','sales']::public.tenant_role[]
    )
  );

-- DELETE: solo owner/admin/manager borran documentos
DROP POLICY IF EXISTS "documents: manager borra" ON storage.objects;
CREATE POLICY "documents: manager borra" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'documents'
    AND private.has_role(
      (storage.foldername(name))[1]::uuid,
      ARRAY['owner','admin','manager']::public.tenant_role[]
    )
  );

-- ══════════════════════════════════════════════════════════════════════════════
-- 4. Políticas RLS en storage.objects — tenant-assets bucket
-- ══════════════════════════════════════════════════════════════════════════════
-- Patrón: archivos bajo /{tenant_id}/branding/{slug}.{ext}

-- SELECT: cualquier autenticado ve assets del tenant (logos públicos)
DROP POLICY IF EXISTS "tenant-assets: autenticados leen" ON storage.objects;
CREATE POLICY "tenant-assets: autenticados leen" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'tenant-assets');

-- INSERT/UPDATE: solo owner/admin cargan assets de marca
DROP POLICY IF EXISTS "tenant-assets: owner/admin sube" ON storage.objects;
CREATE POLICY "tenant-assets: owner/admin sube" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'tenant-assets'
    AND private.has_role(
      (storage.foldername(name))[1]::uuid,
      ARRAY['owner','admin']::public.tenant_role[]
    )
  );

DROP POLICY IF EXISTS "tenant-assets: owner/admin actualiza" ON storage.objects;
CREATE POLICY "tenant-assets: owner/admin actualiza" ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'tenant-assets'
    AND private.has_role(
      (storage.foldername(name))[1]::uuid,
      ARRAY['owner','admin']::public.tenant_role[]
    )
  );

DROP POLICY IF EXISTS "tenant-assets: owner/admin borra" ON storage.objects;
CREATE POLICY "tenant-assets: owner/admin borra" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'tenant-assets'
    AND private.has_role(
      (storage.foldername(name))[1]::uuid,
      ARRAY['owner','admin']::public.tenant_role[]
    )
  );
