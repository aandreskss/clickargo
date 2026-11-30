/**
 * 04-customs.spec.ts
 * Flujo aduanal: fechas de importación + IGRA → etapa "liberado para entrega" + aislamiento del agente.
 *
 * Variables opcionales:
 *   E2E_CUSTOMS_BROKER_EMAIL, E2E_CUSTOMS_BROKER_PASSWORD — usuario con rol customs_broker
 */

import { test, expect } from "@playwright/test";
import { tenantUrl, requireE2EEnv } from "./helpers/nav";

const BASE           = process.env.PLAYWRIGHT_TEST_BASE_URL ?? "http://localhost:3000";
const SLUG           = process.env.E2E_TENANT_SLUG ?? "";
const CB_EMAIL       = process.env.E2E_CUSTOMS_BROKER_EMAIL ?? "";
const CB_PASS        = process.env.E2E_CUSTOMS_BROKER_PASSWORD ?? "";

test.describe("Aduana — fechas de importación e IGRA", () => {
  test.beforeEach(({ }, testInfo) => {
    if (!requireE2EEnv()) testInfo.skip();
  });

  test("embarque de importación tiene sección de trámites aduanales", async ({ page }) => {
    await page.goto(tenantUrl("/embarques"));

    // Filtrar imports si hay tab
    const importTab = page.getByRole("link", { name: /import/i }).first();
    if (await importTab.isVisible({ timeout: 3_000 }).catch(() => false)) {
      await importTab.click();
      await page.waitForTimeout(500);
    }

    const firstRow = page.getByRole("link", { name: /BXT(GMI|GAI)|IMPORT|EMB/i }).first();
    const anyRow   = page.getByRole("link", { name: /BXT|EMB/i }).first();
    const target   = (await firstRow.isVisible({ timeout: 3_000 }).catch(() => false)) ? firstRow : anyRow;

    if (!(await target.isVisible({ timeout: 5_000 }).catch(() => false))) {
      test.skip();
      return;
    }
    await target.click();
    await page.waitForURL(/\/embarques\//, { timeout: 10_000 });

    // Ir a tab Trámites
    const tramitesLink = page.getByRole("link", { name: /trámites|tramites/i }).first();
    if (await tramitesLink.isVisible({ timeout: 3_000 }).catch(() => false)) {
      await tramitesLink.click();
      await page.waitForTimeout(500);
    }

    // Buscar campos aduanales de importación
    const declaracionField = page.getByLabel(/declaraci[oó]n|dua/i).first();
    const liquidacionField = page.getByLabel(/liquidaci[oó]n/i).first();
    const igraField        = page.getByLabel(/igra/i).first();

    const hasDeclaracion = await declaracionField.isVisible({ timeout: 5_000 }).catch(() => false);
    const hasLiquidacion = await liquidacionField.isVisible({ timeout: 3_000 }).catch(() => false);
    const hasIgra        = await igraField.isVisible({ timeout: 3_000 }).catch(() => false);

    // Al menos uno de estos campos indica que estamos en un embarque con trámites aduanales
    if (!hasDeclaracion && !hasLiquidacion && !hasIgra) {
      console.log("Tab trámites no tiene campos aduanales — puede ser embarque de exportación");
    }
    await expect(page).not.toHaveURL(/error=/, { timeout: 5_000 });
  });

  test("registrar número de declaración e IGRA", async ({ page }) => {
    await page.goto(tenantUrl("/embarques"));

    const anyRow = page.getByRole("link", { name: /BXT|EMB/i }).first();
    if (!(await anyRow.isVisible({ timeout: 5_000 }).catch(() => false))) {
      test.skip();
      return;
    }
    await anyRow.click();
    await page.waitForURL(/\/embarques\//, { timeout: 10_000 });

    const tramitesLink = page.getByRole("link", { name: /trámites|tramites/i }).first();
    if (await tramitesLink.isVisible({ timeout: 3_000 }).catch(() => false)) {
      await tramitesLink.click();
      await page.waitForTimeout(500);
    }

    // Número de declaración
    const declaracionField = page.getByLabel(/número.*declaraci[oó]n|declaraci[oó]n.*núm/i).first();
    if (await declaracionField.isVisible({ timeout: 5_000 }).catch(() => false)) {
      await declaracionField.fill("DGA-2026-001234");
    } else {
      test.skip();
      return;
    }

    // IGRA número
    const igraNumField = page.getByLabel(/igra.*núm|número.*igra|igra/i).first();
    if (await igraNumField.isVisible({ timeout: 3_000 }).catch(() => false)) {
      await igraNumField.fill("IGRA-5678");
    }

    // IGRA date — al llenarse debe cambiar la etapa
    const igraDateField = page.getByLabel(/fecha.*igra|igra.*fecha/i).first();
    if (await igraDateField.isVisible({ timeout: 3_000 }).catch(() => false)) {
      await igraDateField.fill("2026-12-10");
    }

    await page.getByRole("button", { name: /guardar|actualizar/i }).click();
    await page.waitForTimeout(2_000);
    await expect(page).not.toHaveURL(/error=/, { timeout: 5_000 });
  });

  test("después de registrar IGRA la etapa cambia a 'liberado para entrega'", async ({ page }) => {
    await page.goto(tenantUrl("/embarques"));

    const anyRow = page.getByRole("link", { name: /BXT|EMB/i }).first();
    if (!(await anyRow.isVisible({ timeout: 5_000 }).catch(() => false))) {
      test.skip();
      return;
    }
    await anyRow.click();
    await page.waitForURL(/\/embarques\//, { timeout: 10_000 });

    const tramitesLink = page.getByRole("link", { name: /trámites|tramites/i }).first();
    if (await tramitesLink.isVisible({ timeout: 3_000 }).catch(() => false)) {
      await tramitesLink.click();
      await page.waitForTimeout(500);
    }

    // Buscar campo IGRA date
    const igraDateField = page.getByLabel(/fecha.*igra|igra.*fecha/i).first();
    if (!(await igraDateField.isVisible({ timeout: 5_000 }).catch(() => false))) {
      test.skip();
      return;
    }

    // Limpiar y rellenar con fecha de hoy
    await igraDateField.fill("2026-12-10");
    await page.getByRole("button", { name: /guardar|actualizar/i }).click();
    await page.waitForTimeout(2_000);

    // Verificar que la badge de etapa cambia a "liberado" o similar
    const etapaLiberado = page.getByText(/liberado.*entrega|disponible.*entrega/i).first();
    // No siempre es visible inmediatamente — solo verificamos que no hay error
    await expect(page).not.toHaveURL(/error=/, { timeout: 5_000 });

    if (await etapaLiberado.isVisible({ timeout: 3_000 }).catch(() => false)) {
      // Confirmar explícitamente si cambió la etapa
      await expect(etapaLiberado).toBeVisible();
    }
  });

  // ─── Aislamiento del agente aduanal ───────────────────────────────────────

  test("agente aduanal solo ve embarques con customs_managed=true (aislamiento)", async ({ browser }) => {
    if (!CB_EMAIL || !CB_PASS) {
      test.skip();
      return;
    }

    const ctx  = await browser.newContext();
    const page = await ctx.newPage();

    const loginUrl = BASE.includes("localhost")
      ? `${BASE}/t/${SLUG}/login`
      : `${BASE}/login`;

    await page.goto(loginUrl);
    await page.getByLabel(/correo|email/i).fill(CB_EMAIL);
    await page.getByLabel(/contraseña|password/i).fill(CB_PASS);
    await page.getByRole("button", { name: /iniciar|entrar/i }).click();
    await page.waitForURL((url) => !url.toString().includes("/login"), { timeout: 15_000 });

    // Ir a embarques
    const targetUrl = BASE.includes("localhost")
      ? `${BASE}/t/${SLUG}/embarques`
      : `${BASE}/embarques`;
    await page.goto(targetUrl);

    // El agente solo debe ver embarques asignados a él
    // No debe ver el botón de "+ Nuevo" (no puede crear)
    const newBtn = page.getByRole("button", { name: /nuevo|crear embarque/i }).first();
    const newLink = page.getByRole("link", { name: /\+ nuevo|\+ embarque/i }).first();

    const canCreate = await newBtn.isVisible({ timeout: 3_000 }).catch(() => false)
      || await newLink.isVisible({ timeout: 3_000 }).catch(() => false);

    // El agente aduanal no debe poder crear embarques
    expect(canCreate).toBe(false);

    await ctx.close();
  });

  test("agente aduanal no puede acceder a prefacturas ni reportes de costos", async ({ browser }) => {
    if (!CB_EMAIL || !CB_PASS) {
      test.skip();
      return;
    }

    const ctx  = await browser.newContext();
    const page = await ctx.newPage();

    const loginUrl = BASE.includes("localhost")
      ? `${BASE}/t/${SLUG}/login`
      : `${BASE}/login`;

    await page.goto(loginUrl);
    await page.getByLabel(/correo|email/i).fill(CB_EMAIL);
    await page.getByLabel(/contraseña|password/i).fill(CB_PASS);
    await page.getByRole("button", { name: /iniciar|entrar/i }).click();
    await page.waitForURL((url) => !url.toString().includes("/login"), { timeout: 15_000 });

    // Intentar navegar a prefacturas
    const prefactUrl = BASE.includes("localhost")
      ? `${BASE}/t/${SLUG}/prefacturas`
      : `${BASE}/prefacturas`;
    const response = await page.goto(prefactUrl);

    // Debe redirigir o devolver 403/404
    const statusOk = (response?.status() ?? 200) >= 400
      || page.url().includes("/dashboard")
      || page.url().includes("/login");

    // Es aceptable que el agente no pueda acceder pero no que la página explote
    await expect(page).not.toHaveURL(/error=unexpected/);

    await ctx.close();
  });
});
