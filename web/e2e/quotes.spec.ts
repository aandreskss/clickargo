import { test, expect } from "@playwright/test";
import { tenantUrl, requireE2EEnv } from "./helpers/nav";

test.describe("Cotizaciones", () => {
  test.beforeEach(({ }, testInfo) => {
    if (!requireE2EEnv()) testInfo.skip();
  });

  test("crear cotización → aparece en lista con estado Borrador", async ({ page }) => {
    await page.goto(tenantUrl("/cotizaciones/nueva"));

    // Llenar campos mínimos requeridos
    const refInput = page.getByLabel(/referencia/i).first();
    if (await refInput.isVisible()) {
      await refInput.fill(`E2E-COT-${Date.now()}`);
    }

    // Buscar cliente existente en el selector
    const clientInput = page.getByLabel(/cliente/i).first();
    if (await clientInput.isVisible()) {
      await clientInput.click();
      // Seleccionar primer resultado disponible
      const firstOption = page.getByRole("option").first();
      if (await firstOption.isVisible({ timeout: 3_000 })) {
        await firstOption.click();
      }
    }

    await page.getByRole("button", { name: /guardar|crear/i }).click();
    await page.waitForURL(/\/cotizaciones/, { timeout: 15_000 });

    // La cotización debe aparecer con estado Borrador
    await expect(page.getByText(/borrador/i)).toBeVisible({ timeout: 8_000 });
  });
});
