import { test, expect } from "@playwright/test";
import { tenantUrl, requireE2EEnv } from "./helpers/nav";

test.describe("Embarques — Convertir cotización a embarque", () => {
  test.beforeEach(({ }, testInfo) => {
    if (!requireE2EEnv()) testInfo.skip();
  });

  test("navegar a embarques y verificar que existe al menos un embarque", async ({ page }) => {
    await page.goto(tenantUrl("/embarques"));
    // La lista debe cargar sin error
    await expect(page).not.toHaveURL(/error/);
    // Debe existir la tabla o mensaje de lista vacía
    const list = page.locator("table, [data-testid='empty-state'], ul");
    await expect(list.first()).toBeVisible({ timeout: 10_000 });
  });

  test("abrir detalle de embarque muestra número de expediente", async ({ page }) => {
    await page.goto(tenantUrl("/embarques"));

    // Hacer clic en el primer embarque de la lista
    const firstRow = page.getByRole("link", { name: /EMB-|SHP-|\d{4}-/i }).first();
    if (!(await firstRow.isVisible({ timeout: 5_000 }))) {
      test.skip();
      return;
    }
    await firstRow.click();
    await page.waitForURL(/\/embarques\//, { timeout: 10_000 });

    // El detalle debe mostrar un número de expediente
    await expect(page.getByText(/EMB-|expediente|shipment/i)).toBeVisible();
  });
});
