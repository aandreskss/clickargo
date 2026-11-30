import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { signOut } from "@/app/actions/auth";
import { Button, Card } from "@/components/ui";
import { NavMenu } from "@/components/nav-menu";
import { createClient } from "@/lib/supabase/server";

const MFA_ROLES = new Set(["owner", "admin"]);

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const supabase = await createClient();
  const { data: t } = await supabase.rpc("tenant_by_slug", { _slug: slug });
  const name = t?.[0]?.name;
  return {
    title: { template: `%s · ${name ?? "Clickargo"}`, default: name ?? "Clickargo" },
  };
}

export default async function AppLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  // Falla cerrado: si el proxy no bloqueó la sesión expirada, lo hacemos aquí.
  if (!user) redirect(`/t/${slug}/login`);

  const { data: t } = await supabase.rpc("tenant_by_slug", { _slug: slug });
  const tenant = t![0];

  // Empresa suspendida: solo lectura visual, sin acceso a escrituras.
  if (tenant.status === "suspended") {
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center p-6">
        <Card>
          <h1 className="mb-2 text-lg font-bold">Empresa suspendida</h1>
          <p className="mb-4 text-sm text-[var(--color-text-muted)]">
            La cuenta de {tenant.name} está suspendida. Contacta a soporte para reactivarla.
          </p>
          <form action={signOut}>
            <input type="hidden" name="base" value={`/t/${slug}`} />
            <Button variant="ghost">Cerrar sesión</Button>
          </form>
        </Card>
      </main>
    );
  }

  // La RLS solo devuelve la membresía si el usuario pertenece a ESTA empresa.
  const { data: m } = await supabase
    .from("memberships").select("role").eq("tenant_id", tenant.id).eq("user_id", user.id).maybeSingle();

  if (!m) {
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center p-6">
        <Card>
          <h1 className="mb-2 text-lg font-bold">Sin acceso a {tenant.name}</h1>
          <p className="mb-4 text-sm text-[var(--color-text-muted)]">
            Tu cuenta ({user.email}) no tiene acceso a esta empresa. Pide al administrador que te invite con este correo.
          </p>
          <form action={signOut}>
            <input type="hidden" name="base" value={`/t/${slug}`} />
            <Button variant="ghost">Cerrar sesión</Button>
          </form>
        </Card>
      </main>
    );
  }

  // Clientes del portal no tienen acceso al panel interno.
  if (m.role === "customer") redirect(`/t/${slug}/portal`);

  // Roles con MFA obligatoria: verificar AAL2 antes de dar acceso.
  if (MFA_ROLES.has(m.role)) {
    const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (aal?.currentLevel !== "aal2") {
      redirect(aal?.nextLevel === "aal2" ? `/t/${slug}/mfa-verify` : `/t/${slug}/mfa-setup`);
    }
  }

  return (
    <div className="flex min-h-screen bg-[var(--color-surface-subtle)]">
      <NavMenu
        slug={slug}
        tenantName={tenant.name}
        userEmail={user.email!}
        role={m.role}
        signOutAction={signOut}
      />
      <main className="min-w-0 flex-1 p-5 pt-[calc(3.5rem+1.25rem)] sm:p-7 lg:pt-7">
        {children}
      </main>
    </div>
  );
}
