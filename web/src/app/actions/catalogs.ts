"use server";

import { revalidatePath }  from "next/cache";
import { redirect }        from "next/navigation";
import { createClient }    from "@/lib/supabase/server";
import { tenantFromHost }  from "@/lib/tenant";
import { tenantBase }      from "@/lib/tenant-url";
import { errUrl, okUrl }   from "@/lib/messages";

const str     = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const UUID_RE = /^[0-9a-f-]{36}$/i;

function handlerBase(base: string) {
  return `${base}/ajustes/catalogo`;
}

// ── Guardar handler de aerolínea ─────────────────────────────────────────────

export async function saveAirlineHandler(formData: FormData) {
  const base       = await tenantBase();
  const back       = handlerBase(base);
  const tenant     = await tenantFromHost();
  if (!tenant) redirect("/");

  const id         = str(formData, "id");
  const airportId  = str(formData, "airport_id");
  const airlineId  = str(formData, "airline_id") || null;
  const companyName = str(formData, "company_name");
  const contactName = str(formData, "contact_name") || null;
  const contactEmail = str(formData, "contact_email") || null;
  const contactPhone = str(formData, "contact_phone") || null;
  const notes      = str(formData, "notes") || null;

  if (!airportId || !UUID_RE.test(airportId))
    redirect(errUrl(back, "id_invalido"));
  if (airlineId && !UUID_RE.test(airlineId))
    redirect(errUrl(back, "id_invalido"));
  if (!companyName)
    redirect(errUrl(back, "nombre_obligatorio"));

  const supabase = await createClient();

  if (id && UUID_RE.test(id)) {
    const { error } = await supabase
      .from("airline_handlers")
      .update({
        airport_id:    airportId,
        airline_id:    airlineId,
        company_name:  companyName,
        contact_name:  contactName,
        contact_email: contactEmail,
        contact_phone: contactPhone,
        notes,
      })
      .eq("id", id)
      .eq("tenant_id", tenant.id);

    if (error) redirect(errUrl(back, "error_generico"));
    revalidatePath(back);
    redirect(okUrl(back, "handler_actualizado"));
  }

  const { error } = await supabase
    .from("airline_handlers")
    .insert({
      tenant_id:     tenant.id,
      airport_id:    airportId,
      airline_id:    airlineId,
      company_name:  companyName,
      contact_name:  contactName,
      contact_email: contactEmail,
      contact_phone: contactPhone,
      notes,
    });

  if (error) redirect(errUrl(back, "error_generico"));
  revalidatePath(back);
  redirect(okUrl(back, "handler_guardado"));
}

// ── Eliminar handler de aerolínea ────────────────────────────────────────────

export async function deleteAirlineHandler(formData: FormData) {
  const base   = await tenantBase();
  const back   = handlerBase(base);
  const tenant = await tenantFromHost();
  if (!tenant) redirect("/");

  const id = str(formData, "id");
  if (!id || !UUID_RE.test(id)) redirect(errUrl(back, "id_invalido"));

  const supabase = await createClient();
  const { error } = await supabase
    .from("airline_handlers")
    .delete()
    .eq("id", id)
    .eq("tenant_id", tenant.id);

  if (error) redirect(errUrl(back, "error_generico"));
  revalidatePath(back);
  redirect(okUrl(back, "handler_eliminado"));
}

// ── Guardar entrada del catálogo propio ─────────────────────────────────────

function validateEntryCode(entryType: string, code: string): boolean {
  if (entryType === "port")     return /^[A-Z0-9]{2,10}$/.test(code);
  if (entryType === "airport")  return /^[A-Z]{3}$/.test(code);
  if (entryType === "airline")  return /^[A-Z0-9]{2,3}$/.test(code);
  return code.length >= 1 && code.length <= 20;
}

export async function saveTenantCatalogEntry(formData: FormData) {
  const base   = await tenantBase();
  const back   = handlerBase(base);
  const tenant = await tenantFromHost();
  if (!tenant) redirect("/");

  const id          = str(formData, "id");
  const entryType   = str(formData, "entry_type");
  const code        = str(formData, "code").toUpperCase();
  const name        = str(formData, "name");
  const countryCode = str(formData, "country_code") || null;
  const portType    = str(formData, "port_type")    || null;

  const VALID_TYPES = ["port", "airport", "airline", "carrier", "incoterm"] as const;
  if (!VALID_TYPES.includes(entryType as typeof VALID_TYPES[number]))
    redirect(errUrl(back, "tipo_invalido"));
  if (!code || !name)
    redirect(errUrl(back, "nombre_obligatorio"));
  if (!validateEntryCode(entryType, code))
    redirect(errUrl(back, "codigo_formato_invalido"));

  const metadata: Record<string, string> = {};
  if (countryCode) metadata.country_code = countryCode;
  if (portType)    metadata.port_type    = portType;

  const supabase = await createClient();

  if (id && UUID_RE.test(id)) {
    const { error } = await supabase
      .from("tenant_catalog_entries")
      .update({ code, name, metadata: Object.keys(metadata).length ? metadata : null })
      .eq("id", id)
      .eq("tenant_id", tenant.id);

    if (error) redirect(errUrl(back, "error_generico"));
    revalidatePath(back);
    redirect(okUrl(back, "entrada_catalogo_guardada"));
  }

  // Check if code already exists in global catalog
  let codeExistsGlobally = false;
  if (entryType === "port") {
    const { data } = await supabase.from("ports").select("code").eq("code", code).maybeSingle();
    codeExistsGlobally = !!data;
  } else if (entryType === "airport") {
    const { data } = await supabase.from("airports").select("iata_code").eq("iata_code", code).maybeSingle();
    codeExistsGlobally = !!data;
  } else if (entryType === "airline") {
    const { data } = await supabase.from("airlines").select("iata_code").or(`iata_code.eq.${code},icao_code.eq.${code}`).maybeSingle();
    codeExistsGlobally = !!data;
  }

  const { error } = await supabase
    .from("tenant_catalog_entries")
    .insert({
      tenant_id:  tenant.id,
      entry_type: entryType,
      code,
      name,
      metadata:   Object.keys(metadata).length ? metadata : null,
    });

  if (error) redirect(errUrl(back, "error_generico"));
  revalidatePath(back);
  if (codeExistsGlobally) redirect(okUrl(back, "entrada_guardada_aviso_global"));
  redirect(okUrl(back, "entrada_catalogo_guardada"));
}

// ── Proponer entrada propia al catálogo global ───────────────────────────────

export async function proposeTenantEntryToGlobal(formData: FormData) {
  const base   = await tenantBase();
  const back   = handlerBase(base);
  const tenant = await tenantFromHost();
  if (!tenant) redirect("/");

  const tceId = str(formData, "tce_id");
  if (!tceId || !UUID_RE.test(tceId)) redirect(errUrl(back, "id_invalido"));

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect(errUrl(back, "sin_permiso_ajustes"));

  // Load the entry to propose
  const { data: entry } = await supabase
    .from("tenant_catalog_entries")
    .select("entry_type, code, name, metadata")
    .eq("id", tceId)
    .eq("tenant_id", tenant.id)
    .maybeSingle();
  if (!entry) redirect(errUrl(back, "id_invalido"));

  // Check for existing pending proposal for this entry
  const { data: existing } = await supabase
    .from("catalog_proposals")
    .select("id")
    .eq("tce_entry_id", tceId)
    .eq("status", "pending")
    .maybeSingle();
  if (existing) redirect(errUrl(back, "propuesta_ya_existe"));

  const { error } = await supabase
    .from("catalog_proposals")
    .insert({
      tenant_id:    tenant.id,
      entry_type:   entry.entry_type,
      code:         entry.code,
      name:         entry.name,
      notes:        str(formData, "notes") || null,
      created_by:   user.id,
      tce_entry_id: tceId,
      is_correction: false,
    });

  if (error) redirect(errUrl(back, "error_generico"));
  revalidatePath(back);
  redirect(okUrl(back, "propuesta_desde_entrada"));
}

// ── Eliminar entrada del catálogo propio ─────────────────────────────────────

export async function deleteTenantCatalogEntry(formData: FormData) {
  const base   = await tenantBase();
  const back   = handlerBase(base);
  const tenant = await tenantFromHost();
  if (!tenant) redirect("/");

  const id = str(formData, "id");
  if (!id || !UUID_RE.test(id)) redirect(errUrl(back, "id_invalido"));

  const supabase = await createClient();
  const { error } = await supabase
    .from("tenant_catalog_entries")
    .delete()
    .eq("id", id)
    .eq("tenant_id", tenant.id);

  if (error) redirect(errUrl(back, "error_generico"));
  revalidatePath(back);
  redirect(okUrl(back, "entrada_catalogo_eliminada"));
}

// ── Enviar propuesta al catálogo global ──────────────────────────────────────

export async function saveCatalogProposal(formData: FormData) {
  const base   = await tenantBase();
  const back   = handlerBase(base);
  const tenant = await tenantFromHost();
  if (!tenant) redirect("/");

  const entryType = str(formData, "entry_type");
  const code      = str(formData, "code") || null;
  const name      = str(formData, "name");

  const VALID_TYPES = ["port", "airport", "airline", "carrier", "incoterm"] as const;
  if (!VALID_TYPES.includes(entryType as typeof VALID_TYPES[number]))
    redirect(errUrl(back, "tipo_invalido"));
  if (!name)
    redirect(errUrl(back, "nombre_obligatorio"));

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect(errUrl(back, "sin_permiso_ajustes"));

  const targetGlobalCode = str(formData, "target_global_code") || null;
  const isCorrection     = !!targetGlobalCode;

  const { error } = await supabase
    .from("catalog_proposals")
    .insert({
      tenant_id:          tenant.id,
      entry_type:         entryType,
      code,
      name,
      created_by:         user.id,
      target_global_code: targetGlobalCode,
      is_correction:      isCorrection,
    });

  if (error) redirect(errUrl(back, "error_generico"));
  revalidatePath(back);
  redirect(okUrl(back, "propuesta_enviada"));
}
