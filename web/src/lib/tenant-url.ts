import "server-only";
import { headers } from "next/headers";

const ROOT = (process.env.NEXT_PUBLIC_ROOT_DOMAIN ?? "localhost:3000").split(":")[0];

/**
 * Retorna "" en modo subdominio (boxtogo.clickargo.com) o "/t/{slug}" en modo
 * ruta (clickargo.vercel.app/t/boxtogo). Lee el host header y el slug inyectado
 * por proxy.ts. Usar en Server Actions y Server Components para construir redirects.
 */
export async function tenantBase(): Promise<string> {
  const h    = await headers();
  const host = (h.get("host") ?? "").split(":")[0].toLowerCase();
  if (host.endsWith(`.${ROOT}`)) return "";           // modo subdominio
  const slug = h.get("x-tenant-slug") ?? "";
  return slug ? `/t/${slug}` : "";
}

/**
 * Construye la URL completa para enlaces externos (correos, tracking compartido).
 * - Producción con wildcard: https://slug.clickargo.com/path
 * - Dev / Vercel Hobby:       https://clickargo.vercel.app/t/slug/path
 */
export function tenantExternalUrl(slug: string, path: string): string {
  const root = process.env.NEXT_PUBLIC_ROOT_DOMAIN ?? "localhost:3000";
  const host = root.split(":")[0];
  if (host.startsWith("localhost") || host.includes(".vercel.app")) {
    const proto = host.startsWith("localhost") ? "http" : "https";
    return `${proto}://${root}/t/${slug}${path}`;
  }
  return `https://${slug}.${root}${path}`;
}
