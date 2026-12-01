"use server";

import { redirect }       from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient }   from "@/lib/supabase/server";
import { tenantFromHost } from "@/lib/tenant";
import { tenantBase }     from "@/lib/tenant-url";
import { errUrl, okUrl }  from "@/lib/messages";
import { z }              from "zod";

const TenantCommercialConfigSchema = z.object({
  allow_self_approval:           z.coerce.boolean(),
  require_closed_before_invoice: z.coerce.boolean(),
});

export async function saveTenantCommercialConfig(formData: FormData) {
  const base = await tenantBase();
  const back = `${base}/ajustes/comercial`;

  const tenant  = await tenantFromHost();
  if (!tenant) redirect("/");
  const supabase = await createClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect(errUrl(back, "error_generico"));

  const { data: mem } = await supabase
    .from("memberships").select("role")
    .eq("tenant_id", tenant.id).eq("user_id", user.id).maybeSingle();
  if (!["owner","admin"].includes(mem?.role ?? ""))
    redirect(errUrl(back, "sin_permiso_ajustes"));

  const result = TenantCommercialConfigSchema.safeParse({
    allow_self_approval:           formData.get("allow_self_approval") === "1",
    require_closed_before_invoice: formData.get("require_closed_before_invoice") === "1",
  });

  if (!result.success) redirect(errUrl(back, "error_generico"));
  const d = result.data;

  const { error } = await supabase
    .from("tenant_commercial_config")
    .upsert(
      {
        tenant_id:                     tenant.id,
        allow_self_approval:           d.allow_self_approval,
        require_closed_before_invoice: d.require_closed_before_invoice,
      },
      { onConflict: "tenant_id" }
    );

  if (error) redirect(errUrl(back, "error_generico"));
  revalidatePath(back);
  redirect(okUrl(back, "config_comercial_guardada"));
}
