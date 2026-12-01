"use server";

import { revalidatePath }    from "next/cache";
import { redirect }          from "next/navigation";
import { createClient }      from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { errUrl, okUrl }     from "@/lib/messages";

const str     = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const UUID_RE = /^[0-9a-f-]{36}$/i;
const BACK    = "/admin/catalogo";

// ── Verificar superadmin ─────────────────────────────────────────────────────

async function requireSuperadmin() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const { data: profile } = await supabase
    .from("profiles")
    .select("is_superadmin")
    .eq("id", user.id)
    .maybeSingle();
  return profile?.is_superadmin ? user : null;
}

// ── Aerolíneas ───────────────────────────────────────────────────────────────

export async function saveAirline(formData: FormData) {
  const user = await requireSuperadmin();
  if (!user) redirect(errUrl(BACK, "sin_permiso_ajustes"));

  const id          = str(formData, "id");
  const iataCode    = str(formData, "iata_code").toUpperCase().slice(0, 2) || null;
  const icaoCode    = str(formData, "icao_code").toUpperCase().slice(0, 3) || null;
  const name        = str(formData, "name");
  const countryCode = str(formData, "country_code").toUpperCase().slice(0, 2) || null;

  if (!name) redirect(errUrl(BACK, "nombre_obligatorio"));

  const admin = createAdminClient();

  if (id && UUID_RE.test(id)) {
    const { error } = await admin
      .from("airlines")
      .update({ iata_code: iataCode, icao_code: icaoCode, name, country_code: countryCode })
      .eq("id", id);

    if (error) redirect(errUrl(BACK, "error_generico"));
    revalidatePath(`${BACK}/aerolineas`);
    redirect(okUrl(`${BACK}/aerolineas`, "aerolinea_guardada"));
  }

  const { error } = await admin
    .from("airlines")
    .insert({ iata_code: iataCode, icao_code: icaoCode, name, country_code: countryCode });

  if (error) redirect(errUrl(BACK, "error_generico"));
  revalidatePath(`${BACK}/aerolineas`);
  redirect(okUrl(`${BACK}/aerolineas`, "aerolinea_guardada"));
}

// ── Aeropuertos ──────────────────────────────────────────────────────────────

export async function saveAirport(formData: FormData) {
  const user = await requireSuperadmin();
  if (!user) redirect(errUrl(BACK, "sin_permiso_ajustes"));

  const id          = str(formData, "id");
  const iataCode    = str(formData, "iata_code").toUpperCase().slice(0, 3);
  const icaoCode    = str(formData, "icao_code").toUpperCase().slice(0, 4) || null;
  const name        = str(formData, "name");
  const city        = str(formData, "city") || null;
  const countryCode = str(formData, "country_code").toUpperCase().slice(0, 2) || null;

  if (!iataCode || !name) redirect(errUrl(BACK, "nombre_obligatorio"));

  const admin = createAdminClient();

  if (id && UUID_RE.test(id)) {
    const { error } = await admin
      .from("airports")
      .update({ iata_code: iataCode, icao_code: icaoCode, name, city, country_code: countryCode })
      .eq("id", id);

    if (error) redirect(errUrl(BACK, "error_generico"));
    revalidatePath(`${BACK}/aeropuertos`);
    redirect(okUrl(`${BACK}/aeropuertos`, "aeropuerto_guardado"));
  }

  const { error } = await admin
    .from("airports")
    .insert({ iata_code: iataCode, icao_code: icaoCode, name, city, country_code: countryCode });

  if (error) redirect(errUrl(BACK, "error_generico"));
  revalidatePath(`${BACK}/aeropuertos`);
  redirect(okUrl(`${BACK}/aeropuertos`, "aeropuerto_guardado"));
}

// ── Propuestas al catálogo ────────────────────────────────────────────────────

export async function reviewCatalogProposal(formData: FormData) {
  const user = await requireSuperadmin();
  if (!user) redirect(errUrl(BACK, "sin_permiso_ajustes"));

  const proposalId    = str(formData, "proposal_id");
  const action        = str(formData, "action") as "approve" | "reject";
  const reviewerNotes = str(formData, "reviewer_notes") || null;

  if (!UUID_RE.test(proposalId)) redirect(errUrl(BACK, "id_invalido"));
  if (action !== "approve" && action !== "reject") redirect(errUrl(BACK, "tipo_invalido"));

  const admin    = createAdminClient();
  const supabase = await createClient();

  // Load proposal with tce metadata
  const { data: proposal } = await supabase
    .from("catalog_proposals")
    .select("id, tenant_id, entry_type, code, name, metadata, tce_entry_id, target_global_code, is_correction")
    .eq("id", proposalId)
    .eq("status", "pending")
    .maybeSingle();

  if (!proposal) redirect(errUrl(`${BACK}/propuestas`, "id_invalido"));

  const { error: updateErr } = await admin
    .from("catalog_proposals")
    .update({
      status:         action === "approve" ? "approved" : "rejected",
      reviewed_by:    user.id,
      reviewed_at:    new Date().toISOString(),
      reviewer_notes: reviewerNotes,
    })
    .eq("id", proposalId);

  if (updateErr) redirect(errUrl(`${BACK}/propuestas`, "error_generico"));

  if (action === "approve") {
    const code = (proposal.code ?? "").toUpperCase();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const meta = (proposal.metadata ?? {}) as Record<string, any>;

    if (proposal.entry_type === "port" && code) {
      if (proposal.is_correction && proposal.target_global_code) {
        // Correct existing global port
        await admin
          .from("ports")
          .update({ name: proposal.name, country_code: meta.country_code ?? undefined })
          .eq("code", proposal.target_global_code);
      } else {
        // Insert new global port
        await admin
          .from("ports")
          .upsert(
            {
              code,
              name:         proposal.name,
              country_code: meta.country_code ?? "??",
              type:         (meta.port_type as "sea" | "air" | "both") ?? "sea",
              is_featured:  false,
            },
            { onConflict: "code", ignoreDuplicates: false },
          );
      }

      // Migrate shipment references
      if (proposal.tce_entry_id) {
        await admin
          .from("shipments")
          .update({ origin_port_id: code, origin_port_tce_id: null })
          .eq("origin_port_tce_id", proposal.tce_entry_id);
        await admin
          .from("shipments")
          .update({ destination_port_id: code, destination_port_tce_id: null })
          .eq("destination_port_tce_id", proposal.tce_entry_id);
        await admin
          .from("masters")
          .update({ origin_port_id: code, origin_port_tce_id: null })
          .eq("origin_port_tce_id", proposal.tce_entry_id);
        await admin
          .from("masters")
          .update({ destination_port_id: code, destination_port_tce_id: null })
          .eq("destination_port_tce_id", proposal.tce_entry_id);
        // Archive the tenant entry
        await admin
          .from("tenant_catalog_entries")
          .update({ active: false })
          .eq("id", proposal.tce_entry_id);
      }

    } else if (proposal.entry_type === "airline" && code) {
      if (proposal.is_correction && proposal.target_global_code) {
        await admin
          .from("airlines")
          .update({ name: proposal.name })
          .or(`iata_code.eq.${proposal.target_global_code},icao_code.eq.${proposal.target_global_code}`);
      } else {
        const iata = code.length === 2 ? code : null;
        const icao = code.length === 3 ? code : null;
        await admin
          .from("airlines")
          .upsert(
            { iata_code: iata, icao_code: icao, name: proposal.name },
            { onConflict: "iata_code", ignoreDuplicates: false },
          );
      }

    } else if (proposal.entry_type === "airport" && code) {
      if (proposal.is_correction && proposal.target_global_code) {
        await admin
          .from("airports")
          .update({ name: proposal.name })
          .eq("iata_code", proposal.target_global_code);
      } else {
        await admin
          .from("airports")
          .upsert(
            {
              iata_code:    code.slice(0, 3),
              name:         proposal.name,
              country_code: meta.country_code ?? null,
            },
            { onConflict: "iata_code", ignoreDuplicates: false },
          );
      }
    }
    // carrier/incoterm proposals stay as tenant entries; no global table exists

    if (proposal.tce_entry_id && proposal.entry_type !== "port") {
      // Archive for non-port types if tce_entry_id is set
      await admin
        .from("tenant_catalog_entries")
        .update({ active: false })
        .eq("id", proposal.tce_entry_id);
    }
  }

  revalidatePath(`${BACK}/propuestas`);
  redirect(okUrl(
    `${BACK}/propuestas`,
    action === "approve" ? "propuesta_aprobada" : "propuesta_rechazada",
  ));
}

// ── Fusionar propuestas (aprobar una, rechazar las demás como "fusionada") ───

export async function mergeCatalogProposals(formData: FormData) {
  const user = await requireSuperadmin();
  if (!user) redirect(errUrl(BACK, "sin_permiso_ajustes"));

  const keepId     = str(formData, "keep_id");
  const discardIds = str(formData, "discard_ids").split(",").map((s) => s.trim()).filter(Boolean);
  const reviewerNotes = str(formData, "reviewer_notes") || null;

  if (!UUID_RE.test(keepId) || discardIds.some((id) => !UUID_RE.test(id)))
    redirect(errUrl(BACK, "id_invalido"));

  const admin = createAdminClient();
  const now   = new Date().toISOString();

  // Reject discarded proposals with merged_into_id pointing to the kept proposal
  const { error } = await admin
    .from("catalog_proposals")
    .update({
      status:         "rejected",
      reviewed_by:    user.id,
      reviewed_at:    now,
      reviewer_notes: reviewerNotes ?? "Fusionada con otra propuesta.",
      merged_into_id: keepId,
    })
    .in("id", discardIds)
    .eq("status", "pending");

  if (error) redirect(errUrl(`${BACK}/propuestas`, "error_generico"));

  revalidatePath(`${BACK}/propuestas`);
  redirect(okUrl(`${BACK}/propuestas`, "propuesta_fusionada"));
}
