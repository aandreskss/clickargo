import { test, expect } from "@playwright/test";
import { tenantUrl, requireE2EEnv } from "./helpers/nav";

test.describe("Documentos — Upload", () => {
  test.beforeEach(({ }, testInfo) => {
    if (!requireE2EEnv()) testInfo.skip();
  });

  test("la sección de documentos en un embarque es accesible", async ({ page }) => {
    await page.goto(tenantUrl("/embarques"));

    const firstLink = page.getByRole("link", { name: /EMB-|SHP-|\d{4}-/i }).first();
    if (!(await firstLink.isVisible({ timeout: 5_000 }))) {
      test.skip();
      return;
    }
    await firstLink.click();
    await page.waitForURL(/\/embarques\//, { timeout: 10_000 });

    // Buscar pestaña o sección de documentos
    const tabDocs = page.getByRole("tab", { name: /documento/i });
    if (await tabDocs.isVisible({ timeout: 5_000 })) {
      await tabDocs.click();
    } else {
      // Scroll hacia el área de documentos
      const docSection = page.getByText(/documentos|archivos/i).first();
      await expect(docSection).toBeVisible({ timeout: 5_000 });
    }

    // El área de upload debe existir (input file o drop zone)
    const uploadArea = page.locator("input[type='file'], [data-testid='dropzone']").first();
    await expect(uploadArea).toBeAttached({ timeout: 8_000 });
  });
});
