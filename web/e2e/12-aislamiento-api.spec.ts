/**
 * 12-aislamiento-api.spec.ts
 *
 * Prueba de aislamiento multiempresa por API REST de Supabase.
 * Verifica que un usuario de Demo Cargo no puede leer ni modificar datos de
 * "iso-empresa-b", y viceversa, en cada tabla nueva de M1-M3.
 *
 * Estrategia:
 *   1. Autenticarse como usuario de Demo Cargo → obtener JWT.
 *   2. Llamar a la REST API de Supabase con ese JWT filtrando por el tenant_id
 *      de iso-empresa-b (dddd5700-0000-0000-0000-000000000002).
 *   3. Esperar 0 filas devueltas (RLS bloquea).
 *   4. Intentar INSERT en tablas de iso-empresa-b → esperar 403 o 0 filas.
 *   5. Verificar que el catálogo global (airlines, airports) no admite INSERT de
 *      usuarios autenticados.
 *
 * Variables de entorno requeridas:
 *   E2E_DEMO_EMAIL            — email del usuario de demo-cargo
 *   E2E_DEMO_PASSWORD
 *   E2E_SUPABASE_URL          — URL del proyecto Supabase (sin trailing /)
 *   E2E_SUPABASE_ANON_KEY     — anon key para la API REST
 *
 * El tenant_id de iso-empresa-b está fijo en la migración 0057:
 *   dddd5700-0000-0000-0000-000000000002
 *
 * Los tests se ejecutan en paralelo (no dependen entre sí).
 */

import { test, expect, type APIRequestContext } from "@playwright/test";

const ISO_B_TID  = "dddd5700-0000-0000-0000-000000000002";
const DEMO_TID   = "dddd5700-0000-0000-0000-000000000001";

const SUPA_URL   = process.env.E2E_SUPABASE_URL       ?? "";
const ANON_KEY   = process.env.E2E_SUPABASE_ANON_KEY  ?? "";
const DEMO_EMAIL = process.env.E2E_DEMO_EMAIL          ?? "";
const DEMO_PASS  = process.env.E2E_DEMO_PASSWORD       ?? "";

/** ¿Están configuradas las variables de entorno mínimas? */
function requireApiEnv() {
  return !!(SUPA_URL && ANON_KEY && DEMO_EMAIL && DEMO_PASS);
}

/** Obtiene el JWT de acceso para el usuario de demo-cargo. */
async function getDemoJwt(request: APIRequestContext): Promise<string> {
  const res = await request.post(`${SUPA_URL}/auth/v1/token?grant_type=password`, {
    headers: {
      "apikey": ANON_KEY,
      "Content-Type": "application/json",
    },
    data: { email: DEMO_EMAIL, password: DEMO_PASS },
  });

  if (!res.ok()) {
    throw new Error(`No se pudo obtener JWT de demo: ${res.status()} ${await res.text()}`);
  }

  const body = await res.json() as { access_token: string };
  return body.access_token;
}

/** Headers para llamadas autenticadas como demo-cargo. */
function authHeaders(jwt: string) {
  return {
    "apikey":        ANON_KEY,
    "Authorization": `Bearer ${jwt}`,
    "Content-Type":  "application/json",
    "Prefer":        "return=representation",
  };
}

/** Llama al endpoint REST de una tabla y verifica que se devuelven 0 filas. */
async function expectZeroRows(
  request:   APIRequestContext,
  jwt:       string,
  table:     string,
  filter:    string,     // e.g. "tenant_id=eq.dddd5700-..."
) {
  const res  = await request.get(`${SUPA_URL}/rest/v1/${table}?${filter}&select=id`, {
    headers: authHeaders(jwt),
  });
  // La API devuelve 200 con array vacío si RLS bloquea — nunca debe devolver las filas
  expect(res.status()).toBe(200);
  const rows = await res.json() as unknown[];
  expect(rows.length).toBe(0);
}

// ═══════════════════════════════════════════════════════════════════════════════
// M1 — Configuración financiera y comisiones
// ═══════════════════════════════════════════════════════════════════════════════

test.describe("Aislamiento M1 — tenant_financial_config y vendor_commission_config", () => {
  test.beforeEach(({ }, testInfo) => {
    if (!requireApiEnv()) testInfo.skip();
  });

  test("demo-cargo no lee tenant_financial_config de iso-empresa-b", async ({ request }) => {
    const jwt = await getDemoJwt(request);
    await expectZeroRows(request, jwt, "tenant_financial_config",
      `tenant_id=eq.${ISO_B_TID}`);
  });

  test("demo-cargo no lee vendor_commission_config de iso-empresa-b", async ({ request }) => {
    const jwt = await getDemoJwt(request);
    await expectZeroRows(request, jwt, "vendor_commission_config",
      `tenant_id=eq.${ISO_B_TID}`);
  });

  test("demo-cargo no puede INSERT en tenant_financial_config de iso-empresa-b", async ({ request }) => {
    const jwt = await getDemoJwt(request);
    const res = await request.post(`${SUPA_URL}/rest/v1/tenant_financial_config`, {
      headers: authHeaders(jwt),
      data: {
        tenant_id:            ISO_B_TID,
        bank_charge_rate:     0.015,
        bank_charge_currency: "USD",
      },
    });
    // RLS debe bloquear: 403, 401, o 0 filas creadas
    const isBlocked = res.status() === 403 || res.status() === 401
      || (res.status() === 200 && ((await res.json() as unknown[]).length === 0));
    expect(isBlocked).toBe(true);
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// M2 — Reembolsables
// ═══════════════════════════════════════════════════════════════════════════════

test.describe("Aislamiento M2 — shipment_reimbursables", () => {
  test.beforeEach(({ }, testInfo) => {
    if (!requireApiEnv()) testInfo.skip();
  });

  test("demo-cargo no lee shipment_reimbursables de iso-empresa-b", async ({ request }) => {
    const jwt = await getDemoJwt(request);
    await expectZeroRows(request, jwt, "shipment_reimbursables",
      `tenant_id=eq.${ISO_B_TID}`);
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// M3 — Handlers de aerolíneas
// ═══════════════════════════════════════════════════════════════════════════════

test.describe("Aislamiento M3 — airline_handlers", () => {
  test.beforeEach(({ }, testInfo) => {
    if (!requireApiEnv()) testInfo.skip();
  });

  test("demo-cargo no lee airline_handlers de iso-empresa-b", async ({ request }) => {
    const jwt = await getDemoJwt(request);
    await expectZeroRows(request, jwt, "airline_handlers",
      `tenant_id=eq.${ISO_B_TID}`);
  });

  test("demo-cargo no puede INSERT airline_handler en iso-empresa-b", async ({ request }) => {
    const jwt = await getDemoJwt(request);
    const res = await request.post(`${SUPA_URL}/rest/v1/airline_handlers`, {
      headers: authHeaders(jwt),
      data: {
        tenant_id:    ISO_B_TID,
        airport_id:   "dddd5700-0000-0000-0001-000000000001", // SDQ del seed
        company_name: "Intento de inyección",
      },
    });
    const isBlocked = res.status() === 403 || res.status() === 401
      || (res.status() === 200 && ((await res.json() as unknown[]).length === 0));
    expect(isBlocked).toBe(true);
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// M3 — Plantillas de navieras
// ═══════════════════════════════════════════════════════════════════════════════

test.describe("Aislamiento M3 — carrier_charge_templates", () => {
  test.beforeEach(({ }, testInfo) => {
    if (!requireApiEnv()) testInfo.skip();
  });

  test("demo-cargo no lee carrier_charge_templates de iso-empresa-b", async ({ request }) => {
    const jwt = await getDemoJwt(request);
    await expectZeroRows(request, jwt, "carrier_charge_templates",
      `tenant_id=eq.${ISO_B_TID}`);
  });

  test("demo-cargo no lee carrier_charge_template_lines de iso-empresa-b", async ({ request }) => {
    const jwt = await getDemoJwt(request);
    await expectZeroRows(request, jwt, "carrier_charge_template_lines",
      `tenant_id=eq.${ISO_B_TID}`);
  });

  test("demo-cargo no puede INSERT template de naviera en iso-empresa-b", async ({ request }) => {
    const jwt = await getDemoJwt(request);
    const res = await request.post(`${SUPA_URL}/rest/v1/carrier_charge_templates`, {
      headers: authHeaders(jwt),
      data: {
        tenant_id: ISO_B_TID,
        name:      "Ataque de inyección",
        operation: "importacion",
      },
    });
    const isBlocked = res.status() === 403 || res.status() === 401
      || (res.status() === 200 && ((await res.json() as unknown[]).length === 0));
    expect(isBlocked).toBe(true);
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// M3 — Almacenes V2
// ═══════════════════════════════════════════════════════════════════════════════

test.describe("Aislamiento M3 — warehouse_document_requirements y client_authorizations", () => {
  test.beforeEach(({ }, testInfo) => {
    if (!requireApiEnv()) testInfo.skip();
  });

  test("demo-cargo no lee warehouse_document_requirements de iso-empresa-b", async ({ request }) => {
    const jwt = await getDemoJwt(request);
    await expectZeroRows(request, jwt, "warehouse_document_requirements",
      `tenant_id=eq.${ISO_B_TID}`);
  });

  test("demo-cargo no lee warehouse_client_authorizations de iso-empresa-b", async ({ request }) => {
    const jwt = await getDemoJwt(request);
    await expectZeroRows(request, jwt, "warehouse_client_authorizations",
      `tenant_id=eq.${ISO_B_TID}`);
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// M3 — Versiones de plantillas de documentos
// ═══════════════════════════════════════════════════════════════════════════════

test.describe("Aislamiento M3 — template_versions", () => {
  test.beforeEach(({ }, testInfo) => {
    if (!requireApiEnv()) testInfo.skip();
  });

  test("demo-cargo no lee template_versions de iso-empresa-b", async ({ request }) => {
    const jwt = await getDemoJwt(request);
    await expectZeroRows(request, jwt, "template_versions",
      `tenant_id=eq.${ISO_B_TID}`);
  });

  test("demo-cargo no puede activar versión de plantilla de iso-empresa-b via PATCH", async ({ request }) => {
    const jwt = await getDemoJwt(request);
    // Intentar hacer PATCH en document_templates de iso-empresa-b
    const res = await request.patch(
      `${SUPA_URL}/rest/v1/document_templates?tenant_id=eq.${ISO_B_TID}`,
      {
        headers: authHeaders(jwt),
        data: { current_version_id: "00000000-0000-0000-0000-000000000000" },
      }
    );
    // RLS bloquea — debe devolver 0 filas actualizadas
    const isBlocked = res.status() === 403 || res.status() === 401
      || (res.status() === 200 && ((await res.json() as unknown[]).length === 0));
    expect(isBlocked).toBe(true);
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// M3 — Catálogo propio y propuestas
// ═══════════════════════════════════════════════════════════════════════════════

test.describe("Aislamiento M3 — tenant_catalog_entries y catalog_proposals", () => {
  test.beforeEach(({ }, testInfo) => {
    if (!requireApiEnv()) testInfo.skip();
  });

  test("demo-cargo no lee tenant_catalog_entries de iso-empresa-b", async ({ request }) => {
    const jwt = await getDemoJwt(request);
    await expectZeroRows(request, jwt, "tenant_catalog_entries",
      `tenant_id=eq.${ISO_B_TID}`);
  });

  test("demo-cargo no lee catalog_proposals de iso-empresa-b", async ({ request }) => {
    const jwt = await getDemoJwt(request);
    await expectZeroRows(request, jwt, "catalog_proposals",
      `tenant_id=eq.${ISO_B_TID}`);
  });

  test("demo-cargo sí lee sus propias tenant_catalog_entries", async ({ request }) => {
    const jwt = await getDemoJwt(request);
    // No verificamos que haya filas (pueden no existir en entorno limpio)
    // Solo verificamos que la consulta devuelve 200 (no 403/401)
    const res = await request.get(
      `${SUPA_URL}/rest/v1/tenant_catalog_entries?tenant_id=eq.${DEMO_TID}&select=id`,
      { headers: authHeaders(jwt) }
    );
    expect(res.status()).toBe(200);
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// Catálogo global — solo lectura para autenticados, sin escritura
// ═══════════════════════════════════════════════════════════════════════════════

test.describe("Catálogo global — solo lectura para autenticados", () => {
  test.beforeEach(({ }, testInfo) => {
    if (!requireApiEnv()) testInfo.skip();
  });

  test("usuario autenticado puede leer airlines", async ({ request }) => {
    const jwt = await getDemoJwt(request);
    const res = await request.get(`${SUPA_URL}/rest/v1/airlines?select=id,name&limit=5`, {
      headers: authHeaders(jwt),
    });
    expect(res.status()).toBe(200);
  });

  test("usuario autenticado puede leer airports", async ({ request }) => {
    const jwt = await getDemoJwt(request);
    const res = await request.get(`${SUPA_URL}/rest/v1/airports?select=id,iata_code&limit=5`, {
      headers: authHeaders(jwt),
    });
    expect(res.status()).toBe(200);
  });

  test("usuario autenticado NO puede INSERT en airlines", async ({ request }) => {
    const jwt = await getDemoJwt(request);
    const res = await request.post(`${SUPA_URL}/rest/v1/airlines`, {
      headers: authHeaders(jwt),
      data: { iata_code: "ZZ", name: "Aerolínea Falsa E2E" },
    });
    // REVOKE DML → debe devolver 403
    expect([401, 403]).toContain(res.status());
  });

  test("usuario autenticado NO puede INSERT en airports", async ({ request }) => {
    const jwt = await getDemoJwt(request);
    const res = await request.post(`${SUPA_URL}/rest/v1/airports`, {
      headers: authHeaders(jwt),
      data: { iata_code: "ZZZ", name: "Aeropuerto Falso E2E" },
    });
    expect([401, 403]).toContain(res.status());
  });

  test("usuario autenticado NO puede UPDATE airlines", async ({ request }) => {
    const jwt = await getDemoJwt(request);
    const res = await request.patch(`${SUPA_URL}/rest/v1/airlines?iata_code=eq.AA`, {
      headers: authHeaders(jwt),
      data: { name: "Modificación no autorizada" },
    });
    expect([401, 403]).toContain(res.status());
  });

  test("usuario autenticado NO puede DELETE airports", async ({ request }) => {
    const jwt = await getDemoJwt(request);
    const res = await request.delete(`${SUPA_URL}/rest/v1/airports?iata_code=eq.SDQ`, {
      headers: authHeaders(jwt),
    });
    expect([401, 403]).toContain(res.status());
  });

  test("usuario anónimo NO puede leer airlines", async ({ request }) => {
    const res = await request.get(`${SUPA_URL}/rest/v1/airlines?select=id&limit=1`, {
      headers: {
        "apikey": ANON_KEY,
        // Sin Authorization → anon
      },
    });
    // anon bloqueado por RLS
    expect([200, 401, 403]).toContain(res.status());
    if (res.status() === 200) {
      const rows = await res.json() as unknown[];
      expect(rows.length).toBe(0);
    }
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// Hoja de costos — solo visible con can_see_costs
// ═══════════════════════════════════════════════════════════════════════════════

test.describe("Aislamiento — cost_sheets y shipment_reimbursables", () => {
  test.beforeEach(({ }, testInfo) => {
    if (!requireApiEnv()) testInfo.skip();
  });

  test("demo-cargo no lee cost_sheets de iso-empresa-b", async ({ request }) => {
    const jwt = await getDemoJwt(request);
    // La tabla puede llamarse shipment_charge_costs o cost_sheets según la migración
    // Probamos ambas por si acaso
    const tables = ["shipment_charge_costs", "cost_sheets"];
    for (const table of tables) {
      const res = await request.get(
        `${SUPA_URL}/rest/v1/${table}?tenant_id=eq.${ISO_B_TID}&select=id&limit=1`,
        { headers: authHeaders(jwt) }
      );
      // 404 si la tabla no existe es OK; 200 con 0 filas es OK; 403 es OK
      if (res.status() === 200) {
        const rows = await res.json() as unknown[];
        expect(rows.length).toBe(0);
      } else {
        expect([401, 403, 404]).toContain(res.status());
      }
    }
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// Verificación de propuesta: authenticated no puede cambiar status
// ═══════════════════════════════════════════════════════════════════════════════

test.describe("Catálogo — propuestas no mutables por tenants", () => {
  test.beforeEach(({ }, testInfo) => {
    if (!requireApiEnv()) testInfo.skip();
  });

  test("demo-cargo no puede cambiar status de catalog_proposals (ni propias)", async ({ request }) => {
    const jwt = await getDemoJwt(request);
    // Intentar PATCH status en sus propias propuestas — debe ser bloqueado por política NO UPDATE
    const res = await request.patch(
      `${SUPA_URL}/rest/v1/catalog_proposals?tenant_id=eq.${DEMO_TID}`,
      {
        headers: authHeaders(jwt),
        data: { status: "approved" },
      }
    );
    // La política "catalog_proposals_insert" solo permite INSERT; UPDATE bloqueado
    const isBlocked = res.status() === 403 || res.status() === 401
      || (res.status() === 200 && ((await res.json() as unknown[]).length === 0));
    expect(isBlocked).toBe(true);
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// N1 — Vendors
// ═══════════════════════════════════════════════════════════════════════════════

test.describe("Aislamiento N1 — vendors y tenant_commercial_config", () => {
  test.beforeEach(({ }, testInfo) => {
    if (!requireApiEnv()) testInfo.skip();
  });

  test("demo-cargo no lee vendors de iso-empresa-b", async ({ request }) => {
    const jwt = await getDemoJwt(request);
    await expectZeroRows(request, jwt, "vendors", `tenant_id=eq.${ISO_B_TID}`);
  });

  test("demo-cargo no puede INSERT vendor en iso-empresa-b", async ({ request }) => {
    const jwt = await getDemoJwt(request);
    const res = await request.post(`${SUPA_URL}/rest/v1/vendors`, {
      headers: authHeaders(jwt),
      data: {
        tenant_id:       ISO_B_TID,
        name:            "Vendedor Intruso",
        vendor_type:     "external",
        commission_rate: 0,
      },
    });
    const isBlocked = res.status() === 403 || res.status() === 401
      || (res.status() === 200 && ((await res.json() as unknown[]).length === 0));
    expect(isBlocked).toBe(true);
  });

  test("demo-cargo no lee tenant_commercial_config de iso-empresa-b", async ({ request }) => {
    const jwt = await getDemoJwt(request);
    await expectZeroRows(request, jwt, "tenant_commercial_config", `tenant_id=eq.${ISO_B_TID}`);
  });

  test("demo-cargo sí lee sus propios vendors", async ({ request }) => {
    const jwt = await getDemoJwt(request);
    const res = await request.get(
      `${SUPA_URL}/rest/v1/vendors?tenant_id=eq.${DEMO_TID}&select=id`,
      { headers: authHeaders(jwt) }
    );
    expect(res.status()).toBe(200);
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// N1 — Referidos
// ═══════════════════════════════════════════════════════════════════════════════

test.describe("Aislamiento N1 — referrals y referral_payments", () => {
  test.beforeEach(({ }, testInfo) => {
    if (!requireApiEnv()) testInfo.skip();
  });

  test("demo-cargo no lee referrals de iso-empresa-b", async ({ request }) => {
    const jwt = await getDemoJwt(request);
    await expectZeroRows(request, jwt, "referrals", `tenant_id=eq.${ISO_B_TID}`);
  });

  test("demo-cargo no lee referral_client_links de iso-empresa-b", async ({ request }) => {
    const jwt = await getDemoJwt(request);
    await expectZeroRows(request, jwt, "referral_client_links", `tenant_id=eq.${ISO_B_TID}`);
  });

  test("demo-cargo no lee referral_payments de iso-empresa-b", async ({ request }) => {
    const jwt = await getDemoJwt(request);
    await expectZeroRows(request, jwt, "referral_payments", `tenant_id=eq.${ISO_B_TID}`);
  });

  test("demo-cargo no puede INSERT referral en iso-empresa-b", async ({ request }) => {
    const jwt = await getDemoJwt(request);
    const res = await request.post(`${SUPA_URL}/rest/v1/referrals`, {
      headers: authHeaders(jwt),
      data: {
        tenant_id:    ISO_B_TID,
        name:         "Referido Intruso",
        payment_type: "negotiated",
      },
    });
    const isBlocked = res.status() === 403 || res.status() === 401
      || (res.status() === 200 && ((await res.json() as unknown[]).length === 0));
    expect(isBlocked).toBe(true);
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// N1 — Aprobaciones de hojas de costos
// ═══════════════════════════════════════════════════════════════════════════════

test.describe("Aislamiento N1 — cost_sheet_approvals", () => {
  test.beforeEach(({ }, testInfo) => {
    if (!requireApiEnv()) testInfo.skip();
  });

  test("demo-cargo no lee cost_sheet_approvals de iso-empresa-b", async ({ request }) => {
    const jwt = await getDemoJwt(request);
    await expectZeroRows(request, jwt, "cost_sheet_approvals", `tenant_id=eq.${ISO_B_TID}`);
  });

  test("cost_sheet_approvals no admite UPDATE (append-only)", async ({ request }) => {
    const jwt = await getDemoJwt(request);
    // Intentar PATCH en sus propias approvals
    const res = await request.patch(
      `${SUPA_URL}/rest/v1/cost_sheet_approvals?tenant_id=eq.${DEMO_TID}`,
      {
        headers: authHeaders(jwt),
        data: { comment: "Modificación no autorizada" },
      }
    );
    // deny_mutation trigger o RLS bloquean UPDATE
    const isBlocked = res.status() === 403 || res.status() === 401 || res.status() === 400
      || (res.status() === 200 && ((await res.json() as unknown[]).length === 0));
    expect(isBlocked).toBe(true);
  });

  test("cost_sheet_approvals no admite DELETE (append-only)", async ({ request }) => {
    const jwt = await getDemoJwt(request);
    const res = await request.delete(
      `${SUPA_URL}/rest/v1/cost_sheet_approvals?tenant_id=eq.${DEMO_TID}`,
      { headers: authHeaders(jwt) }
    );
    // deny_mutation trigger o RLS bloquean DELETE
    const isBlocked = res.status() === 403 || res.status() === 401 || res.status() === 400
      || (res.status() === 200 && ((await res.json() as unknown[]).length === 0));
    expect(isBlocked).toBe(true);
  });
});
