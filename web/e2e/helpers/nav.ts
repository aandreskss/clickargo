/** Resuelve la URL base de la aplicación para el tenant de prueba. */
export function tenantUrl(path = ""): string {
  const base = process.env.PLAYWRIGHT_TEST_BASE_URL ?? "http://localhost:3000";
  const slug = process.env.E2E_TENANT_SLUG ?? "";

  if (!slug) return `${base}${path}`;

  const isLocalhost = base.includes("localhost");
  if (isLocalhost) return `${base}/t/${slug}${path}`;

  // Subdominio real (staging/prod)
  const url = new URL(base);
  url.hostname = `${slug}.${url.hostname}`;
  return `${url.origin}${path}`;
}

/** Verifica que las variables de entorno E2E estén configuradas; si no, saltamos el test. */
export function requireE2EEnv(): boolean {
  return !!(
    process.env.E2E_TENANT_SLUG &&
    process.env.E2E_USER_EMAIL &&
    process.env.E2E_USER_PASSWORD
  );
}
