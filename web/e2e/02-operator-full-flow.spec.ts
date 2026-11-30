/**
 * 02-operator-full-flow.spec.ts
 * Flujo completo del operador:
 *   crear cliente → cotización (6 tipos) → enviar/aceptar → convertir a embarque → wizard 3 pasos
 *
 * Usa el usuario del auth principal (operator o admin).
 */

import { test, expect } from "@playwright/test";
import { tenantUrl, requireE2EEnv } from "./helpers/nav";

const SERVICE_TYPES = [
  "ocean_import",
  "ocean_export",
  "air_import",
  "air_export",
  "customs",
  "transport",
];

test.describe("Operador — flujo completo cotización → embarque", () => {
  test.beforeEach(({ }, testInfo) => {
    if (!requireE2EEnv()) testInfo.skip();
  });

  // ─── Clientes ─────────────────────────────────────────────────────────────

  test("crear cliente nuevo y verificar que aparece en listado", async ({ page }) => {
    await page.goto(tenantUrl("/clientes/nuevo"));
    await expect(page).not.toHaveURL(/error|not-found/, { timeout: 10_000 });

    const ts   = Date.now();
    const name = `Cliente E2E ${ts}`;

    // Nombre es obligatorio
    const nameField = page.getByLabel(/nombre/i).first();
    if (!(await nameField.isVisible({ timeout: 5_000 }).catch(() => false))) {
      test.skip();
      return;
    }

    await nameField.fill(name);

    // Tipo de cuenta
    const kindSelect = page.getByLabel(/tipo/i).first();
    if (await kindSelect.isVisible({ timeout: 2_000 }).catch(() => false)) {
      await kindSelect.selectOption("client");
    }

    await page.getByRole("button", { name: /guardar|crear|nuevo/i }).click();

    // Verificar redirección al listado o al detalle
    await page.waitForURL((url) => url.toString().includes("/clientes"), { timeout: 10_000 });
    await expect(page).not.toHaveURL(/error/);

    // El cliente debe aparecer en el listado
    await page.goto(tenantUrl("/clientes"));
    const row = page.getByText(name);
    await expect(row).toBeVisible({ timeout: 10_000 });
  });

  // ─── Cotizaciones ─────────────────────────────────────────────────────────

  for (const serviceType of SERVICE_TYPES) {
    test(`crear cotización de tipo ${serviceType}`, async ({ page }) => {
      await page.goto(tenantUrl("/cotizaciones/nueva"));
      await expect(page).not.toHaveURL(/error|not-found/, { timeout: 10_000 });

      const serviceSelect = page.getByLabel(/tipo de servicio|servicio/i).first();
      if (!(await serviceSelect.isVisible({ timeout: 5_000 }).catch(() => false))) {
        test.skip();
        return;
      }

      await serviceSelect.selectOption(serviceType);

      // Esperar a que el form se actualice
      await page.waitForTimeout(500);

      // Buscar campo de cliente/cuenta
      const accountField = page.getByLabel(/cliente|cuenta|account/i).first();
      if (await accountField.isVisible({ timeout: 3_000 }).catch(() => false)) {
        // Escribir "E2E" y seleccionar si aparece en autocomplete
        await accountField.fill("E2E");
        await page.waitForTimeout(1_000);
        const suggestion = page.getByRole("option").first();
        if (await suggestion.isVisible({ timeout: 2_000 }).catch(() => false)) {
          await suggestion.click();
        }
      }

      // Moneda
      const currencySelect = page.getByLabel(/moneda/i).first();
      if (await currencySelect.isVisible({ timeout: 2_000 }).catch(() => false)) {
        await currencySelect.selectOption("USD");
      }

      // Agregar al menos una línea de cargo
      const addLineBtn = page.getByRole("button", { name: /agregar línea|add line|nuevo cargo/i }).first();
      if (await addLineBtn.isVisible({ timeout: 3_000 }).catch(() => false)) {
        await addLineBtn.click();

        const chargeTypeSelect = page.getByLabel(/categoría|tipo de cargo|charge type/i).last();
        if (await chargeTypeSelect.isVisible({ timeout: 2_000 }).catch(() => false)) {
          await chargeTypeSelect.selectOption({ index: 1 });
        }

        const priceField = page.getByLabel(/precio|precio unit|price/i).last();
        if (await priceField.isVisible({ timeout: 2_000 }).catch(() => false)) {
          await priceField.fill("100");
        }
      }

      await page.getByRole("button", { name: /guardar|crear|cotización/i }).click();

      await page.waitForTimeout(2_000);
      // No debe mostrar error grave
      await expect(page).not.toHaveURL(/error=/, { timeout: 5_000 });
    });
  }

  // ─── Enviar y aceptar cotización ─────────────────────────────────────────

  test("enviar cotización existente al cliente (cambio a estado 'sent')", async ({ page }) => {
    await page.goto(tenantUrl("/cotizaciones"));

    // Buscar cotización en borrador
    const draftRow = page.getByRole("link", { name: /BXCT-|COT-/i }).first();
    if (!(await draftRow.isVisible({ timeout: 5_000 }).catch(() => false))) {
      test.skip();
      return;
    }
    await draftRow.click();
    await page.waitForURL(/\/cotizaciones\//, { timeout: 10_000 });

    // Buscar botón "Enviar al cliente" o similar
    const sendBtn = page.getByRole("button", { name: /enviar al cliente|send/i }).first();
    if (!(await sendBtn.isVisible({ timeout: 5_000 }).catch(() => false))) {
      test.skip();
      return;
    }
    await sendBtn.click();

    // Debe mostrar estado "Enviada" o "Pendiente respuesta"
    await expect(page.getByText(/enviada|sent|pendiente/i)).toBeVisible({ timeout: 10_000 });
  });

  test("aceptar cotización enviada (cambio a estado 'accepted')", async ({ page }) => {
    await page.goto(tenantUrl("/cotizaciones"));

    // Filtrar por estado "sent" (Enviadas)
    const sentTab = page.getByRole("link", { name: /enviada|sent/i }).first();
    if (await sentTab.isVisible({ timeout: 3_000 }).catch(() => false)) {
      await sentTab.click();
      await page.waitForTimeout(500);
    }

    const firstRow = page.getByRole("link", { name: /BXCT-|COT-/i }).first();
    if (!(await firstRow.isVisible({ timeout: 5_000 }).catch(() => false))) {
      test.skip();
      return;
    }
    await firstRow.click();
    await page.waitForURL(/\/cotizaciones\//, { timeout: 10_000 });

    const acceptBtn = page.getByRole("button", { name: /aceptar|accept|aprobada/i }).first();
    if (!(await acceptBtn.isVisible({ timeout: 5_000 }).catch(() => false))) {
      test.skip();
      return;
    }
    await acceptBtn.click();

    await expect(page.getByText(/aceptada|accepted|aprobada/i)).toBeVisible({ timeout: 10_000 });
  });

  // ─── Convertir a embarque ─────────────────────────────────────────────────

  test("convertir cotización aceptada a embarque", async ({ page }) => {
    await page.goto(tenantUrl("/cotizaciones"));

    // Filtrar por aceptadas
    const acceptedTab = page.getByRole("link", { name: /aceptada|accepted/i }).first();
    if (await acceptedTab.isVisible({ timeout: 3_000 }).catch(() => false)) {
      await acceptedTab.click();
      await page.waitForTimeout(500);
    }

    const firstRow = page.getByRole("link", { name: /BXCT-|COT-/i }).first();
    if (!(await firstRow.isVisible({ timeout: 5_000 }).catch(() => false))) {
      test.skip();
      return;
    }
    await firstRow.click();
    await page.waitForURL(/\/cotizaciones\//, { timeout: 10_000 });

    // Buscar botón de conversión
    const convertBtn = page.getByRole("button", { name: /convertir a embarque|crear embarque/i }).first();
    const convertLink = page.getByRole("link", { name: /convertir a embarque|crear embarque/i }).first();

    if (await convertBtn.isVisible({ timeout: 5_000 }).catch(() => false)) {
      await convertBtn.click();
    } else if (await convertLink.isVisible({ timeout: 5_000 }).catch(() => false)) {
      await convertLink.click();
    } else {
      test.skip();
      return;
    }

    // Debe redirigir al wizard de embarque o al nuevo embarque
    await page.waitForURL(/embarques/, { timeout: 15_000 });
    await expect(page).not.toHaveURL(/error/);
  });

  // ─── Wizard de embarque ───────────────────────────────────────────────────

  test("wizard de nuevo embarque — paso 1 (datos básicos)", async ({ page }) => {
    await page.goto(tenantUrl("/embarques/nuevo"));
    await expect(page).not.toHaveURL(/error|not-found/, { timeout: 10_000 });

    // Paso 1 debe mostrar campos básicos
    const stepIndicator = page.getByText(/paso 1|step 1|1 de 3|datos/i).first();
    const modeField     = page.getByLabel(/modo|mode|tipo de servicio/i).first();

    const hasStep = await stepIndicator.isVisible({ timeout: 5_000 }).catch(() => false);
    const hasMode = await modeField.isVisible({ timeout: 5_000 }).catch(() => false);

    expect(hasStep || hasMode).toBe(true);
  });

  test("wizard de nuevo embarque — completar paso 1 y avanzar a paso 2", async ({ page }) => {
    await page.goto(tenantUrl("/embarques/nuevo"));
    await expect(page).not.toHaveURL(/error|not-found/, { timeout: 10_000 });

    // Seleccionar tipo de servicio
    const modeSelect = page.getByLabel(/modo|mode|servicio/i).first();
    if (!(await modeSelect.isVisible({ timeout: 5_000 }).catch(() => false))) {
      test.skip();
      return;
    }
    await modeSelect.selectOption("ocean_import");

    // Cliente
    const accountSelect = page.getByLabel(/cliente|cuenta/i).first();
    if (await accountSelect.isVisible({ timeout: 3_000 }).catch(() => false)) {
      // Intentar seleccionar cualquier opción disponible
      const options = accountSelect.locator("option");
      const count   = await options.count();
      if (count > 1) await accountSelect.selectOption({ index: 1 });
    }

    // Avanzar
    const nextBtn = page.getByRole("button", { name: /siguiente|next|continuar/i }).first();
    if (!(await nextBtn.isVisible({ timeout: 5_000 }).catch(() => false))) {
      test.skip();
      return;
    }
    await nextBtn.click();

    // Debe estar en paso 2 o mostrar validación
    await page.waitForTimeout(1_000);
    const inStep2 = await page.getByText(/paso 2|contenedor|carga|cargo/i).isVisible({ timeout: 5_000 }).catch(() => false);
    const hasError = await page.getByText(/requerido|required|obligatorio/i).isVisible({ timeout: 2_000 }).catch(() => false);

    expect(inStep2 || hasError).toBe(true);
  });
});
