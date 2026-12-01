import { createClient } from "@/lib/supabase/server";
import { decode } from "@/lib/messages";
import { saveAirport } from "@/app/actions/admin-catalog";
import { Button, Card, Field, Notice, Table, Td } from "@/components/ui";

export default async function AdminAeropuertos({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; error?: string }>;
}) {
  const { ok, error } = await searchParams;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: profile } = await supabase
    .from("profiles").select("is_superadmin").eq("id", user!.id).maybeSingle();

  if (!profile?.is_superadmin) {
    return (
      <main className="p-6">
        <p className="text-sm text-red-600">Sin permiso de superadmin.</p>
      </main>
    );
  }

  const { data: airports } = await supabase
    .from("airports")
    .select("id, iata_code, icao_code, name, city, country_code, active")
    .order("iata_code")
    .limit(1000);

  return (
    <main className="mx-auto max-w-4xl space-y-6 p-6">
      <header className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-[var(--color-text)]">Catálogo — Aeropuertos</h1>
        <nav className="flex gap-4 text-sm">
          <a href="/admin" className="text-[var(--color-text-muted)] hover:underline">Empresas</a>
          <a href="/admin/catalogo/aerolineas" className="text-[var(--color-text-muted)] hover:underline">Aerolíneas</a>
          <a href="/admin/catalogo/propuestas" className="text-[var(--color-text-muted)] hover:underline">Propuestas</a>
        </nav>
      </header>

      <Notice error={decode(error)} info={decode(ok)} />

      <Card>
        <h2 className="mb-4 text-base font-semibold text-[var(--color-text)]">Nuevo aeropuerto</h2>
        <form action={saveAirport} className="grid gap-3 sm:grid-cols-6 items-end">
          <Field name="iata_code"    label="IATA (3 letras)" placeholder="SDQ" />
          <Field name="icao_code"    label="ICAO (4 letras)" placeholder="MDSD" required={false} />
          <Field name="name"         label="Nombre"           placeholder="Las Américas Internacional" />
          <Field name="city"         label="Ciudad"           placeholder="Santo Domingo" required={false} />
          <Field name="country_code" label="País (ISO)"       placeholder="DO" required={false} />
          <Button type="submit">Agregar</Button>
        </form>
      </Card>

      <Card>
        <h2 className="mb-4 text-base font-semibold text-[var(--color-text)]">
          Aeropuertos ({airports?.length ?? 0})
        </h2>
        {airports && airports.length > 0 ? (
          <Table cols={["IATA", "ICAO", "Nombre", "Ciudad", "País", "Activo"]}>
            {airports.map((a) => (
              <tr key={a.id}>
                <Td><code className="text-xs font-bold">{a.iata_code}</code></Td>
                <Td><code className="text-xs">{a.icao_code ?? "—"}</code></Td>
                <Td>{a.name}</Td>
                <Td>{a.city ?? "—"}</Td>
                <Td>{a.country_code ?? "—"}</Td>
                <Td>{a.active ? "Sí" : "No"}</Td>
              </tr>
            ))}
          </Table>
        ) : (
          <p className="text-sm text-[var(--color-text-muted)]">Sin aeropuertos en el catálogo.</p>
        )}
      </Card>
    </main>
  );
}
