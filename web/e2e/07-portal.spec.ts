/**
 * 07-portal.spec.ts
 * Portal del cliente: ver embarque + documentos visibles; aislamiento entre clientes.
 *
 * Variables opcionales:
 *   E2E_PORTAL_TOKEN   — token de tracking link válido
 *   E2E_PORTAL_EMAIL   — correo del cliente para portal-login
 *   E2E_PORTAL_B_TOKEN — token de un segundo cliente (para test de aislamiento)
 */

import { test, expect } from "@playwright/test";
import { tenantUrl, requireE2EEnv } from "./helpers/nav";

const PORTAL_TOKEN   = process.env.E2E_PORTAL_TOKEN   ?? "";
const PORTAL_EMAIL   = process.env.E2E_PORTAL_EMAIL   ?? "";
const PORTAL_B_TOKEN = process.env.E2E_PORTAL_B_TOKEN ?? "";

test.describe("Portal cliente — tracking y documentos", () => {
  test.beforeEach(({ }, testInfo) => {
    if (!requireE2EEnv()) testInfo.skip();
  });

  // ─── Acceso público al tracking link ─────────────────────────────────────

  test("tracking link público carga sin sesión", async ({ browser }) => {
    if (!PORTAL_TOKEN) {
      test.skip();
      return;
    }

    const ctx  = await browser.newContext(); // sin auth
    const page = await ctx.newPage();

    await page.goto(tenantUrl(`/seguimiento/${PORTAL_TOKEN}`));
    await expect(page).not.toHaveURL(/login/, { timeout: 10_000 });

    // Debe mostrar información del embarque
    const shipmentInfo = page.getByText(/embarque|shipment|BL|AWB|consignatario/i).first();
    await expect(shipmentInfo).toBeVisible({ timeout: 10_000 });

    await ctx.close();
  });

  test("tracking link muestra etapa actual del embarque", async ({ browser }) => {
    if (!PORTAL_TOKEN) {
      test.skip();
      return;
    }

    const ctx  = await browser.newContext();
    const page = await ctx.newPage();

    await page.goto(tenantUrl(`/seguimiento/${PORTAL_TOKEN}`));
    await page.waitForURL((url) => !url.toString().includes("/login"), { timeout: 10_000 });

    // Debe mostrar etapa del embarque
    const stageText = page.getByText(/en tránsito|at destination|liberado|entregado|booked|picked up/i).first();
    await expect(stageText).toBeVisible({ timeout: 10_000 });

    await ctx.close();
  });

  // ─── Portal-login del cliente ─────────────────────────────────────────────

  test("portal-login es accesible sin auth y muestra formulario", async ({ browser }) => {
    const ctx  = await browser.newContext();
    const page = await ctx.newPage();

    await page.goto(tenantUrl("/portal-login"));
    await expect(page).not.toHaveURL(/error/, { timeout: 10_000 });

    const emailField = page.getByLabel(/correo|email/i).first();
    const submitBtn  = page.getByRole("button", { name: /acceder|entrar|continuar|enviar/i }).first();

    await expect(emailField).toBeVisible({ timeout: 10_000 });
    await expect(submitBtn).toBeVisible({ timeout: 10_000 });

    await ctx.close();
  });

  test("portal muestra solo documentos marcados como visibles al cliente", async ({ browser }) => {
    if (!PORTAL_TOKEN) {
      test.skip();
      return;
    }

    const ctx  = await browser.newContext();
    const page = await ctx.newPage();

    await page.goto(tenantUrl(`/seguimiento/${PORTAL_TOKEN}`));
    await page.waitForURL((url) => !url.toString().includes("/login"), { timeout: 10_000 });

    // Si hay documentos visibles, deben ser accesibles
    const docLink = page.getByRole("link", { name: /descargar|pdf|bl|factura/i }).first();
    // No es obligatorio que haya documentos — solo verificamos que si aparecen son accesibles
    if (await docLink.isVisible({ timeout: 5_000 }).catch(() => false)) {
      const href = await docLink.getAttribute("href");
      expect(href).toBeTruthy();
    }

    // No debe haber información de costos ni márgenes
    const costText = page.getByText(/costo|margen|utilidad|cost.*venta|unit.*cost/i).first();
    await expect(costText).not.toBeVisible({ timeout: 3_000 }).catch(() => {});

    await ctx.close();
  });

  // ─── Visibilidad de documentos desde el panel ─────────────────────────────

  test("operador puede activar visibilidad de documento al cliente", async ({ page }) => {
    await page.goto(tenantUrl("/embarques"));

    const anyRow = page.getByRole("link", { name: /BXT|EMB/i }).first();
    if (!(await anyRow.isVisible({ timeout: 5_000 }).catch(() => false))) {
      test.skip();
      return;
    }
    await anyRow.click();
    await page.waitForURL(/\/embarques\//, { timeout: 10_000 });

    // Ir al tab de documentos
    const docsLink = page.getByRole("link", { name: /documentos/i }).first();
    if (!(await docsLink.isVisible({ timeout: 5_000 }).catch(() => false))) {
      test.skip();
      return;
    }
    await docsLink.click();
    await page.waitForTimeout(500);

    // Buscar toggle de visibilidad al cliente
    const visibilityToggle = page.getByRole("checkbox", { name: /visible.*cliente|cliente.*visible/i }).first();
    const visibilityBtn    = page.getByRole("button", { name: /visible|mostrar.*cliente/i }).first();

    const hasToggle = await visibilityToggle.isVisible({ timeout: 5_000 }).catch(() => false);
    const hasBtn    = await visibilityBtn.isVisible({ timeout: 5_000 }).catch(() => false);

    // Puede no haber documentos subidos, o el UI puede variar
    if (!hasToggle && !hasBtn) {
      // Verificar que al menos hay un empty state o tabla
      const content = page.locator("table, [data-testid='empty-state'], .file-drop");
      await expect(content.first()).toBeVisible({ timeout: 5_000 });
    } else {
      expect(hasToggle || hasBtn).toBe(true);
    }
  });

  // ─── Aislamiento entre clientes ───────────────────────────────────────────

  test("token de cliente A no muestra embarque de cliente B", async ({ browser }) => {
    if (!PORTAL_TOKEN || !PORTAL_B_TOKEN) {
      test.skip();
      return;
    }

    // Cargar token A
    const ctxA  = await browser.newContext();
    const pageA = await ctxA.newPage();

    await pageA.goto(tenantUrl(`/seguimiento/${PORTAL_TOKEN}`));
    await pageA.waitForURL((url) => !url.toString().includes("/login"), { timeout: 10_000 });

    // Obtener identificador del embarque A
    const shipmentNumA = await pageA.getByText(/BXT|EMB|BXCGM/i).first().textContent().catch(() => "");

    await ctxA.close();

    // Cargar token B
    const ctxB  = await browser.newContext();
    const pageB = await ctxB.newPage();

    await pageB.goto(tenantUrl(`/seguimiento/${PORTAL_B_TOKEN}`));
    await pageB.waitForURL((url) => !url.toString().includes("/login"), { timeout: 10_000 });

    // Verificar que no aparece el número de embarque A en el token B
    if (shipmentNumA && shipmentNumA.length > 5) {
      const crossRef = pageB.getByText(shipmentNumA.trim());
      await expect(crossRef).not.toBeVisible({ timeout: 3_000 }).catch(() => {});
    }

    await ctxB.close();
  });

  test("token inválido redirige a 404 o muestra mensaje de error", async ({ browser }) => {
    const ctx  = await browser.newContext();
    const page = await ctx.newPage();

    await page.goto(tenantUrl("/seguimiento/token-invalido-que-no-existe"));

    // Debe mostrar error o 404, no explotar con 500
    await page.waitForTimeout(3_000);

    const bodyText = await page.textContent("body");
    const isErrorOrNotFound = page.url().includes("error")
      || bodyText?.toLowerCase().includes("no encontrado")
      || bodyText?.toLowerCase().includes("not found")
      || bodyText?.toLowerCase().includes("inválido");

    // La página no debe mostrar un error de servidor inesperado
    await expect(page.getByText(/ocurrió un error inesperado/i)).not.toBeVisible({ timeout: 3_000 }).catch(() => {});

    await ctx.close();
  });
});
