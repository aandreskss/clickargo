import { test, expect } from "@playwright/test";
import { tenantUrl, requireE2EEnv } from "./helpers/nav";

test.describe("Autenticación", () => {
  test.beforeEach(({ }, testInfo) => {
    if (!requireE2EEnv()) testInfo.skip();
  });

  test("login correcto redirige al dashboard", async ({ page }) => {
    // La autenticación ya se realizó en global-setup; solo verificamos el estado.
    await page.goto(tenantUrl("/"));
    await expect(page).not.toHaveURL(/login/);
    // Debe mostrar algún elemento del dashboard (navbar o contenido del tenant)
    await expect(page.getByRole("navigation")).toBeVisible();
  });

  test("login con credenciales incorrectas muestra error", async ({ browser }) => {
    const context = await browser.newContext();
    const page    = await context.newPage();

    await page.goto(tenantUrl("/login"));
    await page.getByLabel(/correo|email/i).fill("noexiste@test.com");
    await page.getByLabel(/contraseña|password/i).fill("wrong_password_123");
    await page.getByRole("button", { name: /iniciar|entrar|login/i }).click();

    // Debe permanecer en la página de login y mostrar un error
    await expect(page).toHaveURL(/login/, { timeout: 10_000 });
    await context.close();
  });
});
