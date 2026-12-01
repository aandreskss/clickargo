/**
 * smoke.spec.ts
 * Visita todas las rutas del menú principal del tenant de prueba y verifica
 * que ninguna devuelva 404, 500 ni un error boundary visible.
 * Requiere un tenant activo y una sesión autenticada (configurada en global-setup).
 */

import { test, expect } from "@playwright/test";

const SLUG = process.env.E2E_TENANT_SLUG ?? "boxtogo";

const MENU_ROUTES = [
  `/t/${SLUG}/dashboard`,
  `/t/${SLUG}/cuentas`,
  `/t/${SLUG}/cotizaciones`,
  `/t/${SLUG}/embarques`,
  `/t/${SLUG}/almacenaje`,
  `/t/${SLUG}/prefacturas`,
  `/t/${SLUG}/reportes`,
  // Ajustes — base
  `/t/${SLUG}/ajustes/empresa`,
  `/t/${SLUG}/ajustes/numeracion`,
  `/t/${SLUG}/ajustes/equipo`,
  `/t/${SLUG}/ajustes/cargos`,
  `/t/${SLUG}/ajustes/integracion`,
  `/t/${SLUG}/ajustes/plantillas`,
  `/t/${SLUG}/ajustes/notificaciones`,
  `/t/${SLUG}/ajustes/importar`,
  // Ajustes — M3 (almacenaje, navieras, documentos, catálogo)
  `/t/${SLUG}/ajustes/almacenes`,
  `/t/${SLUG}/ajustes/navieras`,
  `/t/${SLUG}/ajustes/documentos`,
  `/t/${SLUG}/ajustes/catalogo`,
  // Ajustes — N1 (comercial: vendedores, referidos, aprobación)
  `/t/${SLUG}/ajustes/comercial`,
  // Reportes — N1 (referidos)
  `/t/${SLUG}/reportes/referidos`,
];

for (const route of MENU_ROUTES) {
  test(`smoke: ${route}`, async ({ page }) => {
    const response = await page.goto(route);

    // No 404 ni 5xx
    expect(
      response?.status(),
      `Ruta ${route} devolvió ${response?.status()}`,
    ).toBeLessThan(400);

    // No error boundary visible ("Ocurrió un error")
    const errorText = page.locator("text=Ocurrió un error inesperado");
    await expect(errorText, `Error boundary visible en ${route}`).not.toBeVisible();

    // No next.js error overlay
    const nextError = page.locator("#__next-build-watcher, [data-nextjs-dialog]");
    await expect(nextError).not.toBeVisible();

    // La página tiene contenido (no está en blanco)
    const body = await page.textContent("body");
    expect(body?.trim().length, `Página ${route} aparece vacía`).toBeGreaterThan(50);
  });
}
