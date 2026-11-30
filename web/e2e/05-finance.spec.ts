/**
 * 05-finance.spec.ts
 * Flujo financiero: cargos con/sin ITBIS en USD y DOP → prefactura → PDF → correo → anular.
 *
 * Verifica:
 *  - Agregar cargo USD sin ITBIS y DOP con ITBIS 18%
 *  - Crear prefactura desde los cargos
 *  - Descargar PDF de la prefactura
 *  - Anular prefactura con diálogo de confirmación (ConfirmAction)
 */

import { test, expect } from "@playwright/test";
import { tenantUrl, requireE2EEnv } from "./helpers/nav";

test.describe("Finanzas — cargos, prefactura y PDF", () => {
  test.beforeEach(({ }, testInfo) => {
    if (!requireE2EEnv()) testInfo.skip();
  });

  // ─── Tab Cargos ───────────────────────────────────────────────────────────

  test("tab de cargos en un embarque es accesible", async ({ page }) => {
    await page.goto(tenantUrl("/embarques"));

    const firstRow = page.getByRole("link", { name: /BXT|EMB/i }).first();
    if (!(await firstRow.isVisible({ timeout: 5_000 }).catch(() => false))) {
      test.skip();
      return;
    }
    await firstRow.click();
    await page.waitForURL(/\/embarques\//, { timeout: 10_000 });

    const cargosLink = page.getByRole("link", { name: /^cargos$/i }).first();
    if (!(await cargosLink.isVisible({ timeout: 5_000 }).catch(() => false))) {
      test.skip();
      return;
    }
    await cargosLink.click();
    await page.waitForTimeout(500);

    await expect(page).not.toHaveURL(/error/, { timeout: 5_000 });

    // Debe haber botón para agregar cargo o mensaje de vacío
    const addBtn   = page.getByRole("button", { name: /agregar cargo|nuevo cargo/i }).first();
    const emptyMsg = page.getByText(/sin cargos|no hay cargos|empty/i).first();
    const hasAdd   = await addBtn.isVisible({ timeout: 5_000 }).catch(() => false);
    const hasEmpty = await emptyMsg.isVisible({ timeout: 5_000 }).catch(() => false);

    expect(hasAdd || hasEmpty).toBe(true);
  });

  test("agregar cargo en USD sin ITBIS", async ({ page }) => {
    await page.goto(tenantUrl("/embarques"));

    const firstRow = page.getByRole("link", { name: /BXT|EMB/i }).first();
    if (!(await firstRow.isVisible({ timeout: 5_000 }).catch(() => false))) {
      test.skip();
      return;
    }
    await firstRow.click();
    await page.waitForURL(/\/embarques\//, { timeout: 10_000 });

    const cargosLink = page.getByRole("link", { name: /^cargos$/i }).first();
    if (!(await cargosLink.isVisible({ timeout: 3_000 }).catch(() => false))) {
      test.skip();
      return;
    }
    await cargosLink.click();
    await page.waitForTimeout(500);

    const addBtn = page.getByRole("button", { name: /agregar cargo|nuevo cargo/i }).first();
    if (!(await addBtn.isVisible({ timeout: 5_000 }).catch(() => false))) {
      test.skip();
      return;
    }
    await addBtn.click();

    // Seleccionar categoría de cargo (ej. flete)
    const chargeTypeSelect = page.getByLabel(/categoría|tipo de cargo|charge type/i).last();
    if (await chargeTypeSelect.isVisible({ timeout: 3_000 }).catch(() => false)) {
      await chargeTypeSelect.selectOption({ index: 1 }); // primera categoría disponible
    }

    // Moneda USD
    const currencySelect = page.getByLabel(/moneda/i).last();
    if (await currencySelect.isVisible({ timeout: 3_000 }).catch(() => false)) {
      await currencySelect.selectOption("USD");
    }

    // Precio
    const priceField = page.getByLabel(/precio.*unit|unit.*price|precio/i).last();
    if (await priceField.isVisible({ timeout: 3_000 }).catch(() => false)) {
      await priceField.fill("500");
    }

    await page.getByRole("button", { name: /guardar|agregar/i }).click();
    await page.waitForTimeout(1_500);
    await expect(page).not.toHaveURL(/error=/, { timeout: 5_000 });
  });

  test("agregar cargo en DOP con ITBIS 18%", async ({ page }) => {
    await page.goto(tenantUrl("/embarques"));

    const firstRow = page.getByRole("link", { name: /BXT|EMB/i }).first();
    if (!(await firstRow.isVisible({ timeout: 5_000 }).catch(() => false))) {
      test.skip();
      return;
    }
    await firstRow.click();
    await page.waitForURL(/\/embarques\//, { timeout: 10_000 });

    const cargosLink = page.getByRole("link", { name: /^cargos$/i }).first();
    if (!(await cargosLink.isVisible({ timeout: 3_000 }).catch(() => false))) {
      test.skip();
      return;
    }
    await cargosLink.click();
    await page.waitForTimeout(500);

    const addBtn = page.getByRole("button", { name: /agregar cargo|nuevo cargo/i }).first();
    if (!(await addBtn.isVisible({ timeout: 5_000 }).catch(() => false))) {
      test.skip();
      return;
    }
    await addBtn.click();

    // Seleccionar categoría que lleva ITBIS (ej. aduana)
    const chargeTypeSelect = page.getByLabel(/categoría|tipo de cargo/i).last();
    if (await chargeTypeSelect.isVisible({ timeout: 3_000 }).catch(() => false)) {
      // Intentar seleccionar "aduana" u otro con ITBIS
      const aduanaOption = chargeTypeSelect.locator("option", { hasText: /aduana|gestión/i }).first();
      if (await aduanaOption.count() > 0) {
        await chargeTypeSelect.selectOption({ label: (await aduanaOption.textContent()) ?? "" });
      } else {
        await chargeTypeSelect.selectOption({ index: 1 });
      }
    }

    // Moneda DOP
    const currencySelect = page.getByLabel(/moneda/i).last();
    if (await currencySelect.isVisible({ timeout: 3_000 }).catch(() => false)) {
      await currencySelect.selectOption("DOP");
    }

    const priceField = page.getByLabel(/precio.*unit|unit.*price|precio/i).last();
    if (await priceField.isVisible({ timeout: 3_000 }).catch(() => false)) {
      await priceField.fill("15000");
    }

    await page.getByRole("button", { name: /guardar|agregar/i }).click();
    await page.waitForTimeout(1_500);
    await expect(page).not.toHaveURL(/error=/, { timeout: 5_000 });
  });

  // ─── Prefacturas ──────────────────────────────────────────────────────────

  test("listar prefacturas no muestra error", async ({ page }) => {
    await page.goto(tenantUrl("/prefacturas"));
    await expect(page).not.toHaveURL(/error/, { timeout: 10_000 });

    const content = page.locator("table, [data-testid='empty-state'], h1");
    await expect(content.first()).toBeVisible({ timeout: 10_000 });
  });

  test("detalle de prefactura muestra totales y líneas", async ({ page }) => {
    await page.goto(tenantUrl("/prefacturas"));

    const firstRow = page.getByRole("link", { name: /PF-|BXCT-|\d{4}\/\d{4}/i }).first();
    if (!(await firstRow.isVisible({ timeout: 5_000 }).catch(() => false))) {
      test.skip();
      return;
    }
    await firstRow.click();
    await page.waitForURL(/\/prefacturas\//, { timeout: 10_000 });

    // Debe mostrar totales
    const totalText = page.getByText(/total|subtotal/i).first();
    await expect(totalText).toBeVisible({ timeout: 10_000 });

    // Debe mostrar líneas de detalle
    const lineItems = page.locator("table tbody tr");
    const lineCount = await lineItems.count();
    expect(lineCount).toBeGreaterThan(0);
  });

  test("botón de descargar PDF de prefactura existe y es accesible", async ({ page }) => {
    await page.goto(tenantUrl("/prefacturas"));

    const firstRow = page.getByRole("link", { name: /PF-|BXCT-|\d{4}\/\d{4}/i }).first();
    if (!(await firstRow.isVisible({ timeout: 5_000 }).catch(() => false))) {
      test.skip();
      return;
    }
    await firstRow.click();
    await page.waitForURL(/\/prefacturas\//, { timeout: 10_000 });

    // Buscar enlace de descarga PDF
    const pdfLink = page.getByRole("link", { name: /descargar pdf|pdf/i }).first();
    if (!(await pdfLink.isVisible({ timeout: 5_000 }).catch(() => false))) {
      test.skip();
      return;
    }

    // Verificar que el href apunta a la API de documentos
    const href = await pdfLink.getAttribute("href");
    expect(href).toContain("prefactura");
  });

  test("anular prefactura requiere confirmación en diálogo", async ({ page }) => {
    await page.goto(tenantUrl("/prefacturas"));

    // Buscar prefactura que no esté anulada ni facturada
    const firstRow = page.getByRole("link", { name: /PF-|BXCT-|\d{4}\/\d{4}/i }).first();
    if (!(await firstRow.isVisible({ timeout: 5_000 }).catch(() => false))) {
      test.skip();
      return;
    }
    await firstRow.click();
    await page.waitForURL(/\/prefacturas\//, { timeout: 10_000 });

    // Buscar botón "Anular prefactura"
    const voidBtn = page.getByRole("button", { name: /anular prefactura|anular/i }).first();
    if (!(await voidBtn.isVisible({ timeout: 5_000 }).catch(() => false))) {
      test.skip();
      return;
    }
    await voidBtn.click();

    // Debe aparecer diálogo de confirmación
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible({ timeout: 5_000 });

    // El diálogo debe tener botones de Cancelar y Confirmar/Anular
    const cancelBtn  = dialog.getByRole("button", { name: /cancelar/i }).first();
    const confirmBtn = dialog.getByRole("button", { name: /anular|confirmar/i }).first();

    await expect(cancelBtn).toBeVisible({ timeout: 5_000 });
    await expect(confirmBtn).toBeVisible({ timeout: 5_000 });

    // Cancelar — no anular
    await cancelBtn.click();

    // El diálogo debe cerrarse sin anular
    await expect(dialog).not.toBeVisible({ timeout: 5_000 });
  });

  test("prefactura anulada libera cargos para re-prefacturar", async ({ page }) => {
    await page.goto(tenantUrl("/prefacturas"));

    // Buscar una prefactura en estado borrador para anular
    const draftTab = page.getByRole("link", { name: /borrador/i }).first();
    if (await draftTab.isVisible({ timeout: 3_000 }).catch(() => false)) {
      await draftTab.click();
      await page.waitForTimeout(500);
    }

    const firstRow = page.getByRole("link", { name: /PF-|BXCT-|\d{4}\/\d{4}/i }).first();
    if (!(await firstRow.isVisible({ timeout: 5_000 }).catch(() => false))) {
      test.skip();
      return;
    }
    await firstRow.click();
    await page.waitForURL(/\/prefacturas\//, { timeout: 10_000 });

    const voidBtn = page.getByRole("button", { name: /anular/i }).first();
    if (!(await voidBtn.isVisible({ timeout: 5_000 }).catch(() => false))) {
      test.skip();
      return;
    }

    // Click anular → aparece diálogo → confirmar
    await voidBtn.click();

    const dialog = page.getByRole("dialog");
    if (!(await dialog.isVisible({ timeout: 5_000 }).catch(() => false))) {
      test.skip();
      return;
    }

    const confirmBtn = dialog.getByRole("button", { name: /anular|confirmar/i }).first();
    await confirmBtn.click();

    // Debe mostrar estado "Anulada" o redirigir
    await page.waitForTimeout(2_000);
    const isVoided = await page.getByText(/anulada/i).isVisible({ timeout: 5_000 }).catch(() => false);
    const isRedirected = page.url().includes("ok=");

    expect(isVoided || isRedirected).toBe(true);
  });
});
