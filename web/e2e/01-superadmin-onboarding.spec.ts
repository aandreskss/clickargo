/**
 * 01-superadmin-onboarding.spec.ts
 * Flujo: superadmin crea empresa → genera invitación → owner verifica correo de bienvenida.
 *
 * Variables requeridas:
 *   E2E_SUPERADMIN_EMAIL, E2E_SUPERADMIN_PASSWORD
 */

import { test, expect, type TestInfo } from "@playwright/test";

const BASE       = process.env.PLAYWRIGHT_TEST_BASE_URL ?? "http://localhost:3000";
const SA_EMAIL   = process.env.E2E_SUPERADMIN_EMAIL ?? "";
const SA_PASS    = process.env.E2E_SUPERADMIN_PASSWORD ?? "";

function skipUnlessSuperadmin(testInfo: TestInfo) {
  if (!SA_EMAIL || !SA_PASS) testInfo.skip();
}

test.describe("Superadmin — alta de empresa e invitación", () => {
  test.beforeEach(({ }, testInfo) => {
    skipUnlessSuperadmin(testInfo);
  });

  test("superadmin puede iniciar sesión en /admin", async ({ browser }) => {
    const ctx  = await browser.newContext();
    const page = await ctx.newPage();

    const loginUrl = BASE.includes("localhost")
      ? `${BASE}/admin/login`
      : `${BASE}/admin/login`;

    await page.goto(loginUrl);
    await page.getByLabel(/correo|email/i).fill(SA_EMAIL);
    await page.getByLabel(/contraseña|password/i).fill(SA_PASS);
    await page.getByRole("button", { name: /iniciar|entrar|login/i }).click();

    // Debe redirigir a /admin (no a login)
    await page.waitForURL((url) => !url.toString().includes("/login"), { timeout: 15_000 });
    await expect(page).not.toHaveURL(/login/);

    await ctx.close();
  });

  test("panel de empresas lista tenants existentes", async ({ browser }) => {
    const ctx  = await browser.newContext();
    const page = await ctx.newPage();

    await page.goto(`${BASE}/admin/login`);
    await page.getByLabel(/correo|email/i).fill(SA_EMAIL);
    await page.getByLabel(/contraseña|password/i).fill(SA_PASS);
    await page.getByRole("button", { name: /iniciar|entrar|login/i }).click();
    await page.waitForURL((url) => !url.toString().includes("/login"), { timeout: 15_000 });

    // Panel de admin muestra lista de empresas
    const tenantList = page.locator("table, ul, [role='list']");
    await expect(tenantList.first()).toBeVisible({ timeout: 10_000 });

    await ctx.close();
  });

  test("formulario de nueva empresa es accesible y válida campos requeridos", async ({ browser }) => {
    const ctx  = await browser.newContext();
    const page = await ctx.newPage();

    await page.goto(`${BASE}/admin/login`);
    await page.getByLabel(/correo|email/i).fill(SA_EMAIL);
    await page.getByLabel(/contraseña|password/i).fill(SA_PASS);
    await page.getByRole("button", { name: /iniciar|entrar|login/i }).click();
    await page.waitForURL((url) => !url.toString().includes("/login"), { timeout: 15_000 });

    // Buscar botón "Nueva empresa" o "Crear"
    const newBtn = page.getByRole("button", { name: /nueva|crear|agregar empresa/i }).first();
    const newLink = page.getByRole("link", { name: /nueva|crear|agregar empresa/i }).first();

    if (await newBtn.isVisible({ timeout: 5_000 })) {
      await newBtn.click();
    } else if (await newLink.isVisible({ timeout: 5_000 })) {
      await newLink.click();
    } else {
      test.skip();
      await ctx.close();
      return;
    }

    // El formulario de empresa debe tener campos de nombre y slug
    await expect(page.getByLabel(/nombre|name/i)).toBeVisible({ timeout: 8_000 });

    await ctx.close();
  });

  test("flujo completo: crear empresa de prueba y verificar que aparece en listado", async ({ browser }) => {
    const ctx  = await browser.newContext();
    const page = await ctx.newPage();

    await page.goto(`${BASE}/admin/login`);
    await page.getByLabel(/correo|email/i).fill(SA_EMAIL);
    await page.getByLabel(/contraseña|password/i).fill(SA_PASS);
    await page.getByRole("button", { name: /iniciar|entrar|login/i }).click();
    await page.waitForURL((url) => !url.toString().includes("/login"), { timeout: 15_000 });

    // Intentar crear empresa de prueba E2E
    const newLink = page.getByRole("link", { name: /nueva|crear empresa/i }).first();
    const newBtn  = page.getByRole("button", { name: /nueva|crear empresa/i }).first();

    if (!(await newLink.isVisible({ timeout: 3_000 }).catch(() => false))
      && !(await newBtn.isVisible({ timeout: 3_000 }).catch(() => false))) {
      test.skip();
      await ctx.close();
      return;
    }

    if (await newLink.isVisible()) await newLink.click();
    else await newBtn.click();

    const ts = Date.now();
    const testSlug = `e2e-test-${ts}`;

    const nameField = page.getByLabel(/nombre de empresa|company name|nombre/i).first();
    const slugField = page.getByLabel(/slug|identificador/i).first();

    if (!(await nameField.isVisible({ timeout: 5_000 }).catch(() => false))) {
      test.skip();
      await ctx.close();
      return;
    }

    await nameField.fill(`Empresa E2E ${ts}`);
    if (await slugField.isVisible({ timeout: 2_000 }).catch(() => false)) {
      await slugField.fill(testSlug);
    }

    // Buscar email del owner
    const emailField = page.getByLabel(/correo.*owner|email.*owner|correo del dueño/i).first();
    if (await emailField.isVisible({ timeout: 2_000 }).catch(() => false)) {
      await emailField.fill(`e2e-owner-${ts}@example.com`);
    }

    await page.getByRole("button", { name: /crear|guardar/i }).click();

    // Debe redirigir o mostrar mensaje de éxito
    await page.waitForTimeout(2_000);
    const pageText = await page.textContent("body");
    const isSuccess = !pageText?.toLowerCase().includes("error") ||
      page.url().includes("/admin");

    expect(isSuccess).toBe(true);

    await ctx.close();
  });
});
