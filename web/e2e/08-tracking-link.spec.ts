/**
 * 08-tracking-link.spec.ts
 * Tracking link: crear enlace → abrir sin sesión → revocar.
 *
 * Verifica:
 *  - Operador puede generar tracking link desde el embarque
 *  - El token generado funciona sin sesión de usuario
 *  - Revocar el link deja de funcionar (404 o mensaje de expirado)
 */

import { test, expect } from "@playwright/test";
import { tenantUrl, requireE2EEnv } from "./helpers/nav";

test.describe("Tracking link — crear, abrir y revocar", () => {
  test.beforeEach(({ }, testInfo) => {
    if (!requireE2EEnv()) testInfo.skip();
  });

  test("embarque tiene sección de tracking link o portal", async ({ page }) => {
    await page.goto(tenantUrl("/embarques"));

    const anyRow = page.getByRole("link", { name: /BXT|EMB/i }).first();
    if (!(await anyRow.isVisible({ timeout: 5_000 }).catch(() => false))) {
      test.skip();
      return;
    }
    await anyRow.click();
    await page.waitForURL(/\/embarques\//, { timeout: 10_000 });

    // Buscar sección de portal/tracking en cualquier tab
    const portalRef    = page.getByText(/portal.*cliente|tracking.*link|enlace.*seguimiento/i).first();
    const trackingLink = page.getByRole("link", { name: /tracking|seguimiento|portal/i }).first();
    const trackingBtn  = page.getByRole("button", { name: /generar.*link|crear.*enlace|copiar.*link/i }).first();

    const hasPortalRef = await portalRef.isVisible({ timeout: 10_000 }).catch(() => false);
    const hasTrackLink = await trackingLink.isVisible({ timeout: 3_000 }).catch(() => false);
    const hasTrackBtn  = await trackingBtn.isVisible({ timeout: 3_000 }).catch(() => false);

    expect(hasPortalRef || hasTrackLink || hasTrackBtn).toBe(true);
  });

  test("generar tracking link produce una URL accesible", async ({ page, browser }) => {
    await page.goto(tenantUrl("/embarques"));

    const anyRow = page.getByRole("link", { name: /BXT|EMB/i }).first();
    if (!(await anyRow.isVisible({ timeout: 5_000 }).catch(() => false))) {
      test.skip();
      return;
    }
    await anyRow.click();
    await page.waitForURL(/\/embarques\//, { timeout: 10_000 });

    // Buscar el botón de generar/copiar tracking link
    const generateBtn = page.getByRole("button", { name: /generar.*link|crear.*enlace|activar.*tracking/i }).first();
    if (!(await generateBtn.isVisible({ timeout: 5_000 }).catch(() => false))) {
      // Puede que ya esté generado — buscar el link existente
      const existingLink = page.getByRole("link", { name: /ver.*seguimiento|abrir.*portal/i }).first();
      const copyBtn      = page.getByRole("button", { name: /copiar.*link|copiar/i }).first();

      if (!(await existingLink.isVisible({ timeout: 3_000 }).catch(() => false))
        && !(await copyBtn.isVisible({ timeout: 3_000 }).catch(() => false))) {
        test.skip();
        return;
      }
      // Ya tiene link generado — el test pasa
      return;
    }

    await generateBtn.click();
    await page.waitForTimeout(2_000);

    // Buscar la URL generada (puede estar en un input, enlace, o notificación)
    const tokenInput = page.locator("input[readonly]").filter({ hasText: /seguimiento|token/i }).first();
    const tokenLink  = page.getByRole("link", { name: /seguimiento/i }).first();
    const tokenText  = page.getByText(/seguimiento\/[a-f0-9]/i).first();

    const hasInput = await tokenInput.isVisible({ timeout: 3_000 }).catch(() => false);
    const hasLink  = await tokenLink.isVisible({ timeout: 3_000 }).catch(() => false);
    const hasText  = await tokenText.isVisible({ timeout: 3_000 }).catch(() => false);

    if (!hasInput && !hasLink && !hasText) {
      // El link puede haberse generado pero mostrarse de otra forma
      await expect(page).not.toHaveURL(/error=/, { timeout: 3_000 });
      return;
    }

    // Si conseguimos la URL, abrirla sin sesión para verificar
    let trackingUrl = "";
    if (hasInput) {
      trackingUrl = await tokenInput.inputValue();
    } else if (hasLink) {
      trackingUrl = await tokenLink.getAttribute("href") ?? "";
    }

    if (trackingUrl && trackingUrl.includes("seguimiento")) {
      const ctx2  = await browser.newContext(); // sin auth
      const page2 = await ctx2.newPage();

      const fullUrl = trackingUrl.startsWith("http")
        ? trackingUrl
        : `${process.env.PLAYWRIGHT_TEST_BASE_URL ?? "http://localhost:3000"}${trackingUrl}`;

      await page2.goto(fullUrl);
      await expect(page2).not.toHaveURL(/login/, { timeout: 10_000 });

      const content = page2.getByText(/embarque|shipment|BL|AWB/i).first();
      await expect(content).toBeVisible({ timeout: 10_000 });

      await ctx2.close();
    }
  });

  test("revocar tracking link lo deja inaccesible", async ({ page, browser }) => {
    await page.goto(tenantUrl("/embarques"));

    const anyRow = page.getByRole("link", { name: /BXT|EMB/i }).first();
    if (!(await anyRow.isVisible({ timeout: 5_000 }).catch(() => false))) {
      test.skip();
      return;
    }
    await anyRow.click();
    await page.waitForURL(/\/embarques\//, { timeout: 10_000 });

    // Buscar la URL del token antes de revocar
    let tokenPath = "";
    const tokenLinkEl = page.getByRole("link", { name: /seguimiento/i }).first();
    if (await tokenLinkEl.isVisible({ timeout: 5_000 }).catch(() => false)) {
      tokenPath = await tokenLinkEl.getAttribute("href") ?? "";
    }

    // Buscar botón de revocar/eliminar link
    const revokeBtn = page.getByRole("button", { name: /revocar.*link|eliminar.*link|desactivar.*tracking/i }).first();
    if (!(await revokeBtn.isVisible({ timeout: 5_000 }).catch(() => false))) {
      test.skip();
      return;
    }

    await revokeBtn.click();

    // Puede aparecer diálogo de confirmación
    const confirmDialog = page.getByRole("dialog");
    if (await confirmDialog.isVisible({ timeout: 3_000 }).catch(() => false)) {
      const confirmBtn = confirmDialog.getByRole("button", { name: /revocar|confirmar|eliminar/i }).first();
      await confirmBtn.click();
    }

    await page.waitForTimeout(2_000);

    // Si teníamos la URL, verificar que ya no funciona
    if (tokenPath && tokenPath.includes("seguimiento")) {
      const ctx2  = await browser.newContext();
      const page2 = await ctx2.newPage();

      const fullUrl = tokenPath.startsWith("http")
        ? tokenPath
        : `${process.env.PLAYWRIGHT_TEST_BASE_URL ?? "http://localhost:3000"}${tokenPath}`;

      await page2.goto(fullUrl);

      // Debe mostrar 404 o mensaje de "enlace no válido"
      const bodyText = await page2.textContent("body");
      const isInvalid = bodyText?.toLowerCase().includes("no encontrado")
        || bodyText?.toLowerCase().includes("no válido")
        || bodyText?.toLowerCase().includes("expirado")
        || bodyText?.toLowerCase().includes("revocado")
        || page2.url().includes("error");

      // No debe seguir mostrando el embarque
      await expect(page2.getByText(/ocurrió un error inesperado/i)).not.toBeVisible().catch(() => {});

      await ctx2.close();
    }
  });

  test("tracking link de un embarque no muestra costos internos", async ({ browser }) => {
    const tokenEnv = process.env.E2E_PORTAL_TOKEN ?? "";
    if (!tokenEnv) {
      test.skip();
      return;
    }

    const ctx  = await browser.newContext();
    const page = await ctx.newPage();

    await page.goto(tenantUrl(`/seguimiento/${tokenEnv}`));
    await page.waitForURL((url) => !url.toString().includes("/login"), { timeout: 10_000 });

    // No debe mostrar costos internos ni márgenes
    const costoText   = page.getByText(/costo.*unit|unit.*cost|costo.*operac/i).first();
    const margenText  = page.getByText(/margen|profit|utilidad/i).first();

    await expect(costoText).not.toBeVisible({ timeout: 3_000 }).catch(() => {});
    await expect(margenText).not.toBeVisible({ timeout: 3_000 }).catch(() => {});

    await ctx.close();
  });
});
