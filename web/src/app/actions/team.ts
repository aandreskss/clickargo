"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { revokeUserSessions } from "@/lib/supabase/admin";
import { tenantFromHost } from "@/lib/tenant";
import {
  InviteMemberSchema,
  ChangeRoleSchema,
  ToggleCanSeeCostsSchema,
  ToggleCanSeeReferralsSchema,
  ToggleCanApproveCostSheetsSchema,
  DeactivateMemberSchema,
} from "@/lib/schemas/team.schema";
import { errUrl, okUrl } from "@/lib/messages";
import { headers } from "next/headers";
import { checkLimit, inviteLimiter } from "@/lib/rate-limit";
import { tenantBase } from "@/lib/tenant-url";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

// ── Contar owners activos (guarda "último owner") ─────────────────────────────
async function countActiveOwners(supabase: Awaited<ReturnType<typeof createClient>>, tenantId: string) {
  const { count } = await supabase
    .from("memberships")
    .select("*", { count: "exact", head: true })
    .eq("tenant_id", tenantId)
    .eq("role", "owner")
    .eq("is_active", true);
  return count ?? 0;
}

// ── Invitar miembro ───────────────────────────────────────────────────────────
export async function inviteMember(formData: FormData) {
  const base = await tenantBase();
  const back = `${base}/ajustes/equipo`;
  const ip = (await headers()).get("x-forwarded-for") ?? "unknown";
  const ok = await checkLimit(inviteLimiter, ip);
  if (!ok) redirect(errUrl(back, "invitacion_limite"));

  const parsed = InviteMemberSchema.safeParse({
    email: str(formData, "email"),
    role:  str(formData, "role"),
  });
  if (!parsed.success) redirect(errUrl(back, "error_generico"));
  const { email, role } = parsed.data;

  const supabase = await createClient();
  const tenant   = await tenantFromHost();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect(errUrl(back, "error_generico"));

  // Solo owner puede invitar a otro owner
  if (role === "owner") {
    const { data: m } = await supabase
      .from("memberships").select("role")
      .eq("tenant_id", tenant.id).eq("user_id", user.id).maybeSingle();
    if (m?.role !== "owner") redirect(errUrl(back, "sin_permiso_ajustes"));
  }

  const { error } = await supabase
    .from("tenant_invites")
    .insert({ tenant_id: tenant.id, email: email.toLowerCase(), role });

  if (error?.code === "23505") redirect(errUrl(back, "invitacion_ya_pendiente"));
  if (error) redirect(errUrl(back, "error_generico"));

  revalidatePath(back);
  redirect(okUrl(back, "invitacion_enviada"));
}

// ── Cambiar rol ───────────────────────────────────────────────────────────────
export async function changeRole(formData: FormData) {
  const base = await tenantBase();
  const back = `${base}/ajustes/equipo`;
  const parsed = ChangeRoleSchema.safeParse({
    membership_id: str(formData, "membership_id"),
    role:          str(formData, "role"),
  });
  if (!parsed.success) redirect(errUrl(back, "error_generico"));
  const { membership_id, role } = parsed.data;

  const supabase = await createClient();
  const tenant   = await tenantFromHost();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect(errUrl(back, "error_generico"));

  // Obtener membresía objetivo
  const { data: target } = await supabase
    .from("memberships").select("user_id, role")
    .eq("id", membership_id).eq("tenant_id", tenant.id).maybeSingle();
  if (!target) redirect(errUrl(back, "error_generico"));

  // No puede cambiar su propio rol
  if (target.user_id === user.id) redirect(errUrl(back, "no_auto_degradar"));

  // Si se degrada desde owner, verificar que queda al menos otro owner activo
  if (target.role === "owner" && role !== "owner") {
    const count = await countActiveOwners(supabase, tenant.id);
    if (count <= 1) redirect(errUrl(back, "ultimo_owner"));
  }

  const { error } = await supabase
    .from("memberships")
    .update({ role })
    .eq("id", membership_id)
    .eq("tenant_id", tenant.id);

  if (error) redirect(errUrl(back, "error_generico"));

  // Revocar sesiones para que el nuevo rol tome efecto inmediatamente
  await revokeUserSessions(target.user_id);

  revalidatePath(back);
  redirect(okUrl(back, "rol_cambiado"));
}

// ── Cambiar acceso a costos ───────────────────────────────────────────────────
export async function toggleCanSeeCosts(formData: FormData) {
  const base = await tenantBase();
  const back = `${base}/ajustes/equipo`;
  const parsed = ToggleCanSeeCostsSchema.safeParse({
    membership_id: str(formData, "membership_id"),
    can_see_costs: formData.get("can_see_costs") === "true",
  });
  if (!parsed.success) redirect(errUrl(back, "error_generico"));
  const { membership_id, can_see_costs } = parsed.data;

  const supabase = await createClient();
  const tenant   = await tenantFromHost();

  const { error } = await supabase
    .from("memberships")
    .update({ can_see_costs })
    .eq("id", membership_id)
    .eq("tenant_id", tenant.id);

  if (error) redirect(errUrl(back, "error_generico"));

  revalidatePath(back);
  redirect(okUrl(back, "costos_actualizados"));
}

// ── Cambiar acceso a referidos ────────────────────────────────────────────────
export async function toggleCanSeeReferrals(formData: FormData) {
  const base = await tenantBase();
  const back = `${base}/ajustes/equipo`;
  const parsed = ToggleCanSeeReferralsSchema.safeParse({
    membership_id:     str(formData, "membership_id"),
    can_see_referrals: formData.get("can_see_referrals") === "true",
  });
  if (!parsed.success) redirect(errUrl(back, "error_generico"));
  const { membership_id, can_see_referrals } = parsed.data;

  const supabase = await createClient();
  const tenant   = await tenantFromHost();

  const { error } = await supabase
    .from("memberships")
    .update({ can_see_referrals })
    .eq("id", membership_id)
    .eq("tenant_id", tenant.id);

  if (error) redirect(errUrl(back, "error_generico"));
  revalidatePath(back);
  redirect(okUrl(back, "referidos_actualizados"));
}

// ── Cambiar permiso de aprobación de hojas ────────────────────────────────────
export async function toggleCanApproveCostSheets(formData: FormData) {
  const base = await tenantBase();
  const back = `${base}/ajustes/equipo`;
  const parsed = ToggleCanApproveCostSheetsSchema.safeParse({
    membership_id:           str(formData, "membership_id"),
    can_approve_cost_sheets: formData.get("can_approve_cost_sheets") === "true",
  });
  if (!parsed.success) redirect(errUrl(back, "error_generico"));
  const { membership_id, can_approve_cost_sheets } = parsed.data;

  const supabase = await createClient();
  const tenant   = await tenantFromHost();

  const { error } = await supabase
    .from("memberships")
    .update({ can_approve_cost_sheets })
    .eq("id", membership_id)
    .eq("tenant_id", tenant.id);

  if (error) redirect(errUrl(back, "error_generico"));
  revalidatePath(back);
  redirect(okUrl(back, "aprobador_actualizado"));
}

// ── Desactivar miembro ────────────────────────────────────────────────────────
export async function deactivateMember(formData: FormData) {
  const base = await tenantBase();
  const back = `${base}/ajustes/equipo`;
  const parsed = DeactivateMemberSchema.safeParse({
    membership_id: str(formData, "membership_id"),
  });
  if (!parsed.success) redirect(errUrl(back, "error_generico"));
  const { membership_id } = parsed.data;

  const supabase = await createClient();
  const tenant   = await tenantFromHost();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect(errUrl(back, "error_generico"));

  const { data: target } = await supabase
    .from("memberships").select("user_id, role")
    .eq("id", membership_id).eq("tenant_id", tenant.id).maybeSingle();
  if (!target) redirect(errUrl(back, "error_generico"));

  if (target.user_id === user.id) redirect(errUrl(back, "no_auto_degradar"));

  if (target.role === "owner") {
    const count = await countActiveOwners(supabase, tenant.id);
    if (count <= 1) redirect(errUrl(back, "ultimo_owner"));
  }

  const { error } = await supabase
    .from("memberships")
    .update({ is_active: false })
    .eq("id", membership_id)
    .eq("tenant_id", tenant.id);

  if (error) redirect(errUrl(back, "error_generico"));

  await revokeUserSessions(target.user_id);

  revalidatePath(back);
  redirect(okUrl(back, "miembro_desactivado"));
}

// ── Reactivar miembro ─────────────────────────────────────────────────────────
export async function reactivateMember(formData: FormData) {
  const base = await tenantBase();
  const back = `${base}/ajustes/equipo`;
  const parsed = DeactivateMemberSchema.safeParse({
    membership_id: str(formData, "membership_id"),
  });
  if (!parsed.success) redirect(errUrl(back, "error_generico"));

  const supabase = await createClient();
  const tenant   = await tenantFromHost();

  const { error } = await supabase
    .from("memberships")
    .update({ is_active: true })
    .eq("id", parsed.data.membership_id)
    .eq("tenant_id", tenant.id);

  if (error) redirect(errUrl(back, "error_generico"));

  revalidatePath(back);
  redirect(okUrl(back, "miembro_reactivado"));
}
