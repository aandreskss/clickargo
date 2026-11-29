import { test, expect } from "@playwright/test";
import { tenantUrl, requireE2EEnv } from "./helpers/nav";

test.describe("Portal cliente", () => {
  test.beforeEach(({ }, testInfo) => {
    if (!requireE2EEnv()) testInfo.skip();
  });

  test("la página de seguimiento con token válido es accesible sin login", async ({ browser }) => {
    // Este test usa un contexto limpio (sin auth) para simular un cliente externo.
    const E2E_PORTAL_TOKEN = process.env.E2E_PORTAL_TOKEN ?? "";
    if (!E2E_PORTAL_TOKEN) {
      test.skip();
      return;
    }

    const context = await browser.newContext();
    const page    = await context.newPage();

    await page.goto(tenantUrl(`/seguimiento/${E2E_PORTAL_TOKEN}`));

    // La página de seguimiento debe cargar sin redirigir a login
    await expect(page).not.toHaveURL(/login/, { timeout: 10_000 });
    // Debe mostrar información del embarque
    await expect(page.getByText(/embarque|shipment|BL|AWB/i)).toBeVisible({ timeout: 10_000 });

    await context.close();
  });

  test("portal-login es accesible sin auth", async ({ browser }) => {
    const context = await browser.newContext();
    const page    = await context.newPage();

    await page.goto(tenantUrl("/portal-login"));
    // Debe mostrar formulario de acceso para clientes
    await expect(page.getByRole("button", { name: /acceder|entrar|continuar/i })).toBeVisible({ timeout: 10_000 });

    await context.close();
  });
});
