import { test, expect } from "@playwright/test";
import { tenantUrl, requireE2EEnv } from "./helpers/nav";

const UNIQUE = `E2E-Cliente-${Date.now()}`;

test.describe("Cuentas — Crear cliente", () => {
  test.beforeEach(({ }, testInfo) => {
    if (!requireE2EEnv()) testInfo.skip();
  });

  test("crear cuenta nueva y verificar que aparece en la lista", async ({ page }) => {
    await page.goto(tenantUrl("/cuentas/nueva"));

    await page.getByLabel(/nombre/i).fill(UNIQUE);
    // Seleccionar tipo cliente
    const tipoSelect = page.getByLabel(/tipo/i).first();
    if (await tipoSelect.isVisible()) await tipoSelect.selectOption("customer");

    await page.getByRole("button", { name: /guardar|crear/i }).click();

    // Debe redirigir a la lista o al detalle de la cuenta
    await page.waitForURL(/\/cuentas/, { timeout: 15_000 });

    // Buscar el nombre en la página
    await page.goto(tenantUrl("/cuentas"));
    await page.getByPlaceholder(/buscar|search/i).fill(UNIQUE);
    await expect(page.getByText(UNIQUE)).toBeVisible({ timeout: 10_000 });
  });
});
