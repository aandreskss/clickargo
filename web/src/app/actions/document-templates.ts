"use server";

import { revalidatePath }    from "next/cache";
import { redirect }          from "next/navigation";
import { createClient }      from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { tenantFromHost }    from "@/lib/tenant";
import { tenantBase }        from "@/lib/tenant-url";
import { errUrl, okUrl }     from "@/lib/messages";
import mammoth               from "mammoth";

const str     = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const bool    = (f: FormData, k: string) => str(f, k) === "1";
const UUID_RE = /^[0-9a-f-]{36}$/i;
// Detecta marcadores {{campo_en_snake_case}}
const MARKER_RE = /\{\{([a-z_][a-z0-9_]*)\}\}/g;

function dtBase(base: string) {
  return `${base}/ajustes/documentos`;
}

// ── Guardar / actualizar plantilla de documento ──────────────────────────────

export async function saveDocumentTemplate(formData: FormData) {
  const base   = await tenantBase();
  const back   = dtBase(base);
  const tenant = await tenantFromHost();
  if (!tenant) redirect("/");

  const id              = str(formData, "id");
  const kind            = str(formData, "kind");
  const name            = str(formData, "name");
  const allowDocxUpload = bool(formData, "allow_docx_upload");

  const VALID_KINDS = [
    "quote", "arrival_notice", "pre_invoice",
    "bl", "hbl", "awb", "hawb",
    "booking_request", "booking_confirmation",
    "sales_sheet", "shipping_instructions",
  ] as const;
  if (!name) redirect(errUrl(back, "nombre_obligatorio"));
  if (!VALID_KINDS.includes(kind as typeof VALID_KINDS[number]))
    redirect(errUrl(back, "tipo_invalido"));

  const supabase = await createClient();

  if (id && UUID_RE.test(id)) {
    const { error } = await supabase
      .from("document_templates")
      .update({ name, allow_docx_upload: allowDocxUpload })
      .eq("id", id)
      .eq("tenant_id", tenant.id);

    if (error) redirect(errUrl(back, "error_generico"));
    revalidatePath(back);
    redirect(okUrl(back, "plantilla_guardada"));
  }

  const { error } = await supabase
    .from("document_templates")
    .insert({
      tenant_id:         tenant.id,
      kind,
      name,
      allow_docx_upload: allowDocxUpload,
      is_default:        false,
    });

  if (error) redirect(errUrl(back, "error_generico"));
  revalidatePath(back);
  redirect(okUrl(back, "plantilla_guardada"));
}

// ── Crear nueva versión con bloques JSONB ────────────────────────────────────

export async function saveTemplateVersion(formData: FormData) {
  const base   = await tenantBase();
  const back   = dtBase(base);
  const tenant = await tenantFromHost();
  if (!tenant) redirect("/");

  const templateId  = str(formData, "template_id");
  const blocksJson  = str(formData, "blocks");

  if (!UUID_RE.test(templateId)) redirect(errUrl(back, "id_invalido"));

  let blocks: unknown;
  try {
    blocks = JSON.parse(blocksJson);
    if (!Array.isArray(blocks)) throw new Error("not array");
  } catch {
    redirect(errUrl(back, "error_generico"));
  }

  const supabase = await createClient();

  // Siguiente número de versión
  const { data: last } = await supabase
    .from("template_versions")
    .select("version_number")
    .eq("template_id", templateId)
    .eq("tenant_id", tenant.id)
    .order("version_number", { ascending: false })
    .limit(1)
    .maybeSingle();

  const nextVersion = (last?.version_number ?? 0) + 1;
  const { data: { user } } = await supabase.auth.getUser();

  const { data: newVersion, error: vErr } = await supabase
    .from("template_versions")
    .insert({
      tenant_id:      tenant.id,
      template_id:    templateId,
      version_number: nextVersion,
      blocks,
      created_by:     user?.id ?? null,
    })
    .select("id")
    .single();

  if (vErr || !newVersion) redirect(errUrl(back, "error_generico"));

  // Activar como versión actual
  const { error: upErr } = await supabase
    .from("document_templates")
    .update({ current_version_id: newVersion.id })
    .eq("id", templateId)
    .eq("tenant_id", tenant.id);

  if (upErr) redirect(errUrl(back, "error_generico"));

  revalidatePath(back);
  redirect(okUrl(back, "version_creada"));
}

// ── Activar versión como actual ──────────────────────────────────────────────

export async function setCurrentVersion(formData: FormData) {
  const base   = await tenantBase();
  const back   = dtBase(base);
  const tenant = await tenantFromHost();
  if (!tenant) redirect("/");

  const templateId = str(formData, "template_id");
  const versionId  = str(formData, "version_id");

  if (!UUID_RE.test(templateId) || !UUID_RE.test(versionId))
    redirect(errUrl(back, "id_invalido"));

  const supabase = await createClient();

  // Verificar que la versión pertenece a esta plantilla y tenant
  const { data: v } = await supabase
    .from("template_versions")
    .select("id")
    .eq("id", versionId)
    .eq("template_id", templateId)
    .eq("tenant_id", tenant.id)
    .maybeSingle();

  if (!v) redirect(errUrl(back, "id_invalido"));

  const { error } = await supabase
    .from("document_templates")
    .update({ current_version_id: versionId })
    .eq("id", templateId)
    .eq("tenant_id", tenant.id);

  if (error) redirect(errUrl(back, "error_generico"));
  revalidatePath(back);
  redirect(okUrl(back, "version_activada"));
}

// ── Subir plantilla .docx ────────────────────────────────────────────────────
// Validaciones de seguridad:
//   1. Tamaño máximo 5 MB
//   2. Extensión .docx (rechaza .docm y otros)
//   3. No macros ni objetos incrustados (detecta warnings OLE de mammoth)
//   4. Extrae marcadores {{campo}} del texto del documento
//   5. Sube al bucket "document-templates" (privado)

export async function uploadDocxTemplate(formData: FormData) {
  const base   = await tenantBase();
  const back   = dtBase(base);
  const tenant = await tenantFromHost();
  if (!tenant) redirect("/");

  const templateId = str(formData, "template_id");
  const file       = formData.get("docx_file");

  if (!UUID_RE.test(templateId)) redirect(errUrl(back, "id_invalido"));
  if (!(file instanceof File))   redirect(errUrl(back, "error_generico"));

  // 1. Validar extensión (solo .docx, no .docm)
  const ext = file.name.split(".").pop()?.toLowerCase();
  if (ext !== "docx") redirect(errUrl(back, "docx_tipo_invalido"));

  // 2. Validar tamaño ≤ 5 MB
  const MAX_BYTES = 5 * 1024 * 1024;
  if (file.size > MAX_BYTES) redirect(errUrl(back, "docx_muy_grande"));

  // 3. Leer el buffer y validar con mammoth
  const arrayBuffer = await file.arrayBuffer();
  const buffer      = Buffer.from(arrayBuffer);

  let extractedText = "";
  try {
    const result = await mammoth.extractRawText({ buffer });
    // Detectar objetos OLE (macros, incrustados) en los mensajes de mammoth
    const hasMacros = result.messages.some(
      (m) => m.type === "warning" && (
        /macro/i.test(m.message) ||
        /ole/i.test(m.message)   ||
        /embedded/i.test(m.message)
      ),
    );
    if (hasMacros) redirect(errUrl(back, "docx_macros_detectadas"));
    extractedText = result.value;
  } catch {
    redirect(errUrl(back, "docx_tipo_invalido"));
  }

  // 4. Extraer marcadores {{campo}}
  const markers: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = MARKER_RE.exec(extractedText)) !== null) {
    if (!markers.includes(m[1])) markers.push(m[1]);
  }

  const supabase = await createClient();

  // Siguiente número de versión
  const { data: last } = await supabase
    .from("template_versions")
    .select("version_number")
    .eq("template_id", templateId)
    .eq("tenant_id", tenant.id)
    .order("version_number", { ascending: false })
    .limit(1)
    .maybeSingle();

  const nextVersion = (last?.version_number ?? 0) + 1;
  const storagePath = `${tenant.id}/${templateId}/v${nextVersion}.docx`;

  // 5. Subir a Storage usando admin client (bucket privado)
  const admin = await createAdminClient();
  const { error: uploadErr } = await admin.storage
    .from("document-templates")
    .upload(storagePath, buffer, {
      contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      upsert: false,
    });

  if (uploadErr) redirect(errUrl(back, "error_generico"));

  const { data: { user } } = await supabase.auth.getUser();

  // 6. Crear template_version con docx_path y markers
  const { data: newVersion, error: vErr } = await supabase
    .from("template_versions")
    .insert({
      tenant_id:      tenant.id,
      template_id:    templateId,
      version_number: nextVersion,
      docx_path:      storagePath,
      field_markers:  markers,
      created_by:     user?.id ?? null,
    })
    .select("id")
    .single();

  if (vErr || !newVersion) {
    // Limpiar el archivo ya subido si falla la BD
    await admin.storage.from("document-templates").remove([storagePath]);
    redirect(errUrl(back, "error_generico"));
  }

  // 7. Activar como versión actual
  await supabase
    .from("document_templates")
    .update({ current_version_id: newVersion.id, allow_docx_upload: true })
    .eq("id", templateId)
    .eq("tenant_id", tenant.id);

  revalidatePath(back);
  redirect(okUrl(back, "docx_subido"));
}
