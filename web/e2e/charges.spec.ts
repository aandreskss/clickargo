import { test, expect } from "@playwright/test";
import { tenantUrl, requireE2EEnv } from "./helpers/nav";

test.describe("Cargos y prefactura", () => {
  test.beforeEach(({ }, testInfo) => {
    if (!requireE2EEnv()) testInfo.skip();
  });

  test("la pestaña de cargos en un embarque es accesible", async ({ page }) => {
    await page.goto(tenantUrl("/embarques"));

    const firstLink = page.getByRole("link", { name: /EMB-|SHP-|\d{4}-/i }).first();
    if (!(await firstLink.isVisible({ timeout: 5_000 }))) {
      test.skip();
      return;
    }
    await firstLink.click();
    await page.waitForURL(/\/embarques\//, { timeout: 10_000 });

    // La pestaña de Cargos debe existir
    const tabCargos = page.getByRole("tab", { name: /cargos/i });
    if (!(await tabCargos.isVisible({ timeout: 5_000 }))) {
      // Algunos diseños usan links en lugar de tabs
      const linkCargos = page.getByRole("link", { name: /cargos/i });
      await expect(linkCargos).toBeVisible();
    } else {
      await tabCargos.click();
      await expect(page.getByText(/cargo|concepto|prefactura/i)).toBeVisible({ timeout: 8_000 });
    }
  });
});
