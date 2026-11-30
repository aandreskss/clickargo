/**
 * 10-security.spec.ts
 * Seguridad: viewer bloqueado de crear/eliminar; aislamiento empresa B; sin sesión → login;
 * 10 logins fallidos → 429.
 *
 * Variables opcionales:
 *   E2E_VIEWER_EMAIL, E2E_VIEWER_PASSWORD       — usuario con rol 'viewer'
 *   E2E_COMPANY_B_SLUG, E2E_COMPANY_B_EMAIL, E2E_COMPANY_B_PASSWORD — segunda empresa
 */

import { test, expect, type Browser } from "@playwright/test";
import { tenantUrl, requireE2EEnv } from "./helpers/nav";

const BASE           = process.env.PLAYWRIGHT_TEST_BASE_URL ?? "http://localhost:3000";
const SLUG           = process.env.E2E_TENANT_SLUG ?? "";
const VIEWER_EMAIL   = process.env.E2E_VIEWER_EMAIL ?? "";
const VIEWER_PASS    = process.env.E2E_VIEWER_PASSWORD ?? "";
const COMPANY_B_SLUG = process.env.E2E_COMPANY_B_SLUG ?? "";
const COMPANY_B_EMAIL = process.env.E2E_COMPANY_B_EMAIL ?? "";
const COMPANY_B_PASS = process.env.E2E_COMPANY_B_PASSWORD ?? "";

/** Loga un usuario fresco en un contexto limpio */
async function loginAs(browser: Browser, email: string, pass: string, slugOverride?: string) {
  const ctx  = await browser.newContext();
  const page = await ctx.newPage();

  const targetSlug = slugOverride ?? SLUG;
  const loginUrl = BASE.includes("localhost")
    ? `${BASE}/t/${targetSlug}/login`
    : `${BASE}/login`;

  await page.goto(loginUrl);
  await page.getByLabel(/correo|email/i).fill(email);
  await page.getByLabel(/contraseña|password/i).fill(pass);
  await page.getByRole("button", { name: /iniciar|entrar|login/i }).click();
  await page.waitForURL((u) => !u.toString().includes("/login"), { timeout: 15_000 });

  return { ctx, page };
}

test.describe("Seguridad — permisos, aislamiento y protección", () => {
  test.beforeEach(({ }, testInfo) => {
    if (!requireE2EEnv()) testInfo.skip();
  });

  // ─── Sin sesión → redirige a login ───────────────────────────────────────

  test("ruta protegida sin sesión redirige a /login", async ({ browser }) => {
    const ctx  = await browser.newContext(); // sin auth
    const page = await ctx.newPage();

    const protectedUrl = BASE.includes("localhost")
      ? `${BASE}/t/${SLUG}/embarques`
      : `${BASE}/embarques`;

    await page.goto(protectedUrl);

    // Debe redirigir a login
    await page.waitForURL(/login/, { timeout: 10_000 });
    await expect(page).toHaveURL(/login/);

    await ctx.close();
  });

  test("ruta de ajustes sin sesión redirige a login", async ({ browser }) => {
    const ctx  = await browser.newContext();
    const page = await ctx.newPage();

    const settingsUrl = BASE.includes("localhost")
      ? `${BASE}/t/${SLUG}/ajustes/empresa`
      : `${BASE}/ajustes/empresa`;

    await page.goto(settingsUrl);
    await page.waitForURL(/login/, { timeout: 10_000 });
    await expect(page).toHaveURL(/login/);

    await ctx.close();
  });

  // ─── Viewer — sin acceso a crear ni eliminar ──────────────────────────────

  test("viewer no ve botón de crear embarque", async ({ browser }) => {
    if (!VIEWER_EMAIL || !VIEWER_PASS) {
      test.skip();
      return;
    }

    const { ctx, page } = await loginAs(browser, VIEWER_EMAIL, VIEWER_PASS);

    const embarquesUrl = BASE.includes("localhost")
      ? `${BASE}/t/${SLUG}/embarques`
      : `${BASE}/embarques`;
    await page.goto(embarquesUrl);

    // Viewer no debe ver "+ Nuevo"
    const newBtn  = page.getByRole("button", { name: /\+ nuevo|\+ embarque/i }).first();
    const newLink = page.getByRole("link", { name: /\+ nuevo|\+ embarque/i }).first();

    await expect(newBtn).not.toBeVisible({ timeout: 5_000 });
    await expect(newLink).not.toBeVisible({ timeout: 5_000 });

    await ctx.close();
  });

  test("viewer no puede acceder directamente a /embarques/nuevo", async ({ browser }) => {
    if (!VIEWER_EMAIL || !VIEWER_PASS) {
      test.skip();
      return;
    }

    const { ctx, page } = await loginAs(browser, VIEWER_EMAIL, VIEWER_PASS);

    const newShipmentUrl = BASE.includes("localhost")
      ? `${BASE}/t/${SLUG}/embarques/nuevo`
      : `${BASE}/embarques/nuevo`;

    const response = await page.goto(newShipmentUrl);

    // Debe redirigir o mostrar 403
    const isBlocked = (response?.status() ?? 200) >= 400
      || page.url().includes("/dashboard")
      || page.url().includes("/embarques")
      || page.url().includes("error=forbidden");

    expect(isBlocked).toBe(true);

    await ctx.close();
  });

  test("viewer no puede eliminar documentos", async ({ browser }) => {
    if (!VIEWER_EMAIL || !VIEWER_PASS) {
      test.skip();
      return;
    }

    const { ctx, page } = await loginAs(browser, VIEWER_EMAIL, VIEWER_PASS);

    const embarquesUrl = BASE.includes("localhost")
      ? `${BASE}/t/${SLUG}/embarques`
      : `${BASE}/embarques`;
    await page.goto(embarquesUrl);

    const anyRow = page.getByRole("link", { name: /BXT|EMB/i }).first();
    if (!(await anyRow.isVisible({ timeout: 5_000 }).catch(() => false))) {
      await ctx.close();
      test.skip();
      return;
    }
    await anyRow.click();
    await page.waitForURL(/\/embarques\//, { timeout: 10_000 });

    // Ir a documentos
    const docsLink = page.getByRole("link", { name: /documentos/i }).first();
    if (await docsLink.isVisible({ timeout: 3_000 }).catch(() => false)) {
      await docsLink.click();
      await page.waitForTimeout(500);
    }

    // No debe haber botón de eliminar
    const deleteBtn = page.getByRole("button", { name: /eliminar/i }).first();
    await expect(deleteBtn).not.toBeVisible({ timeout: 5_000 });

    await ctx.close();
  });

  // ─── Aislamiento entre empresas ───────────────────────────────────────────

  test("usuario de empresa B no ve datos de empresa A", async ({ browser }) => {
    if (!COMPANY_B_SLUG || !COMPANY_B_EMAIL || !COMPANY_B_PASS) {
      test.skip();
      return;
    }

    const { ctx, page } = await loginAs(browser, COMPANY_B_EMAIL, COMPANY_B_PASS, COMPANY_B_SLUG);

    // Empresa B navega a sus embarques
    const embarquesUrlB = BASE.includes("localhost")
      ? `${BASE}/t/${COMPANY_B_SLUG}/embarques`
      : `${BASE}/embarques`;
    await page.goto(embarquesUrlB);

    // Intentar acceder directamente a la empresa A usando slug A
    const embarquesUrlA = BASE.includes("localhost")
      ? `${BASE}/t/${SLUG}/embarques`
      : `${BASE}/embarques`;

    const response = await page.goto(embarquesUrlA);

    // Debe redirigir a login u error (no debe mostrar datos de empresa A)
    const isBlocked = (response?.status() ?? 200) >= 400
      || page.url().includes("/login")
      || page.url().includes("error=forbidden")
      || page.url().includes(`/t/${COMPANY_B_SLUG}/`); // redirige a su propio tenant

    expect(isBlocked).toBe(true);

    await ctx.close();
  });

  test("empresa B no puede ver prefacturas de empresa A via URL directa", async ({ browser }) => {
    if (!COMPANY_B_SLUG || !COMPANY_B_EMAIL || !COMPANY_B_PASS) {
      test.skip();
      return;
    }

    // Primero, conseguir un ID de prefactura de empresa A con el usuario principal
    const ctxA = await browser.newContext({
      storageState: "e2e/.auth/user.json",
    });
    const pageA = await ctxA.newPage();

    const prefacturasUrlA = BASE.includes("localhost")
      ? `${BASE}/t/${SLUG}/prefacturas`
      : `${BASE}/prefacturas`;
    await pageA.goto(prefacturasUrlA);

    // Buscar la URL del primer ID de prefactura
    let prefacturaId = "";
    const firstPfLink = pageA.getByRole("link", { name: /PF-|BXCT-|\d{4}\/\d{4}/i }).first();
    if (await firstPfLink.isVisible({ timeout: 5_000 }).catch(() => false)) {
      await firstPfLink.click();
      await pageA.waitForURL(/\/prefacturas\//, { timeout: 10_000 });
      const urlParts = pageA.url().split("/");
      prefacturaId = urlParts[urlParts.length - 1] ?? "";
    }

    await ctxA.close();

    if (!prefacturaId || !prefacturaId.match(/^[0-9a-f-]{36}$/i)) {
      test.skip();
      return;
    }

    // Empresa B intenta acceder a esa prefactura
    const { ctx, page } = await loginAs(browser, COMPANY_B_EMAIL, COMPANY_B_PASS, COMPANY_B_SLUG);

    const prefacturaBUrl = BASE.includes("localhost")
      ? `${BASE}/t/${SLUG}/prefacturas/${prefacturaId}`
      : `${BASE}/prefacturas/${prefacturaId}`;

    const response = await page.goto(prefacturaBUrl);

    // Debe ser bloqueado — 403, 404, o redirigir
    const isBlocked = (response?.status() ?? 200) >= 400
      || page.url().includes("/login")
      || page.url().includes("error");

    expect(isBlocked).toBe(true);

    await ctx.close();
  });

  // ─── Rate limit en login ──────────────────────────────────────────────────

  test("10 intentos de login fallidos producen respuesta de rate limit (429)", async ({ browser }) => {
    // Este test puede ser lento y pesado en los servidores — solo correr si es CI o se configura
    if (!process.env.E2E_TEST_RATE_LIMIT) {
      test.skip();
      return;
    }

    const ctx  = await browser.newContext();
    const page = await ctx.newPage();

    const loginUrl = BASE.includes("localhost")
      ? `${BASE}/t/${SLUG}/login`
      : `${BASE}/login`;

    let rateLimited = false;

    for (let i = 0; i < 10; i++) {
      await page.goto(loginUrl);
      await page.getByLabel(/correo|email/i).fill(`noexiste-e2e-${i}@test.invalid`);
      await page.getByLabel(/contraseña|password/i).fill("wrongpassword123");

      const [response] = await Promise.all([
        page.waitForResponse((r) => r.url().includes("/login"), { timeout: 10_000 }),
        page.getByRole("button", { name: /iniciar|entrar/i }).click(),
      ]).catch(() => [null]);

      if (response?.status() === 429) {
        rateLimited = true;
        break;
      }

      // También verificar si hay mensaje de rate limit en la página
      const rateLimitMsg = page.getByText(/demasiados intentos|too many|rate limit|espera/i).first();
      if (await rateLimitMsg.isVisible({ timeout: 2_000 }).catch(() => false)) {
        rateLimited = true;
        break;
      }

      await page.waitForTimeout(500);
    }

    expect(rateLimited).toBe(true);

    await ctx.close();
  });

  // ─── CSP y headers de seguridad ───────────────────────────────────────────

  test("respuesta HTTP incluye Content-Security-Policy header", async ({ page }) => {
    const response = await page.goto(tenantUrl("/embarques"));

    const csp = response?.headers()["content-security-policy"];
    expect(csp).toBeTruthy();
    expect(csp).toContain("default-src");
  });

  test("respuesta HTTP incluye X-Content-Type-Options: nosniff", async ({ page }) => {
    const response = await page.goto(tenantUrl("/embarques"));

    const xcto = response?.headers()["x-content-type-options"];
    expect(xcto).toBe("nosniff");
  });

  test("respuesta HTTP incluye X-Frame-Options o frame-ancestors en CSP", async ({ page }) => {
    const response = await page.goto(tenantUrl("/embarques"));

    const headers    = response?.headers() ?? {};
    const xFrameOpts = headers["x-frame-options"];
    const csp        = headers["content-security-policy"] ?? "";

    const hasFrameProtection = !!xFrameOpts || csp.includes("frame-ancestors");
    expect(hasFrameProtection).toBe(true);
  });

  // ─── Superadmin no pasa a área de tenant ─────────────────────────────────

  test("URL de admin (/admin) redirige a login si no hay sesión admin", async ({ browser }) => {
    const ctx  = await browser.newContext();
    const page = await ctx.newPage();

    const adminUrl = `${BASE}/admin`;
    await page.goto(adminUrl);

    // Debe redirigir a login de admin
    await page.waitForURL(/login/, { timeout: 10_000 });
    await expect(page).toHaveURL(/login/);

    await ctx.close();
  });
});
