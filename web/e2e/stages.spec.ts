import { test, expect } from "@playwright/test";
import { tenantUrl, requireE2EEnv } from "./helpers/nav";

test.describe("Embarques — Avance de etapas", () => {
  test.beforeEach(({ }, testInfo) => {
    if (!requireE2EEnv()) testInfo.skip();
  });

  test("el detalle de embarque muestra controles de etapa", async ({ page }) => {
    await page.goto(tenantUrl("/embarques"));

    const firstLink = page.getByRole("link", { name: /EMB-|SHP-|\d{4}-/i }).first();
    if (!(await firstLink.isVisible({ timeout: 5_000 }))) {
      test.skip();
      return;
    }
    await firstLink.click();
    await page.waitForURL(/\/embarques\//, { timeout: 10_000 });

    // La página de detalle debe mostrar el badge de etapa actual
    await expect(
      page.getByText(/pre.?embarque|booking|picked|en.?tr[aá]nsito|en.?destino|entregado|completado/i)
    ).toBeVisible({ timeout: 8_000 });
  });
});
