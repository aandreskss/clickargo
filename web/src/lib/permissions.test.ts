import { describe, it, expect } from "vitest";
import { can, canAny, type Role, type Module, type Action } from "./permissions";

// ── can() ─────────────────────────────────────────────────────────────────────

describe("can — owner: acceso total", () => {
  it("puede ver y crear cotizaciones", () => {
    expect(can("owner", "quotes", "view")).toBe(true);
    expect(can("owner", "quotes", "create")).toBe(true);
  });
  it("puede eliminar embarques", () => {
    expect(can("owner", "shipments", "delete")).toBe(true);
  });
  it("puede gestionar configuración del equipo", () => {
    expect(can("owner", "settings", "manage_team")).toBe(true);
    expect(can("owner", "settings", "manage_settings")).toBe(true);
  });
  it("puede ver costos en cargos", () => {
    expect(can("owner", "charges", "view_costs")).toBe(true);
  });
  it("puede exportar prefacturas", () => {
    expect(can("owner", "pre_invoices", "export")).toBe(true);
  });
});

describe("can — admin: igual que owner", () => {
  it("puede eliminar cuentas", () => {
    expect(can("admin", "accounts", "delete")).toBe(true);
  });
  it("puede ver costos en cotizaciones", () => {
    expect(can("admin", "quotes", "view_costs")).toBe(true);
  });
  it("puede gestionar configuración", () => {
    expect(can("admin", "settings", "manage_settings")).toBe(true);
  });
});

describe("can — manager: sin view_costs ni settings", () => {
  it("puede crear y editar cotizaciones", () => {
    expect(can("manager", "quotes", "create")).toBe(true);
    expect(can("manager", "quotes", "edit")).toBe(true);
  });
  it("NO puede ver costos en cotizaciones", () => {
    expect(can("manager", "quotes", "view_costs")).toBe(false);
  });
  it("NO puede gestionar configuración", () => {
    expect(can("manager", "settings", "manage_settings")).toBe(false);
  });
  it("NO puede ver costos en cargos", () => {
    expect(can("manager", "charges", "view_costs")).toBe(false);
  });
});

describe("can — operator: sin delete ni view_costs", () => {
  it("puede crear embarques", () => {
    expect(can("operator", "shipments", "create")).toBe(true);
  });
  it("NO puede eliminar cotizaciones", () => {
    expect(can("operator", "quotes", "delete")).toBe(false);
  });
  it("NO puede ver costos en cargos", () => {
    expect(can("operator", "charges", "view_costs")).toBe(false);
  });
  it("NO puede ver reportes", () => {
    expect(can("operator", "reports", "view")).toBe(false);
  });
  it("NO tiene acceso a settings", () => {
    expect(can("operator", "settings", "manage_team")).toBe(false);
  });
});

describe("can — finance: view_costs en quotes/shipments; full en charges", () => {
  it("puede ver costos en cotizaciones", () => {
    expect(can("finance", "quotes", "view_costs")).toBe(true);
  });
  it("puede ver costos en embarques", () => {
    expect(can("finance", "shipments", "view_costs")).toBe(true);
  });
  it("puede exportar cargos", () => {
    expect(can("finance", "charges", "export")).toBe(true);
  });
  it("puede ver reportes", () => {
    expect(can("finance", "reports", "view")).toBe(true);
  });
  it("NO puede crear cotizaciones", () => {
    expect(can("finance", "quotes", "create")).toBe(false);
  });
  it("NO puede eliminar almacenaje", () => {
    expect(can("finance", "storage", "delete")).toBe(false);
  });
});

describe("can — sales: acceso limitado", () => {
  it("puede crear cotizaciones", () => {
    expect(can("sales", "quotes", "create")).toBe(true);
  });
  it("solo puede ver embarques, no crear", () => {
    expect(can("sales", "shipments", "view")).toBe(true);
    expect(can("sales", "shipments", "create")).toBe(false);
  });
  it("NO puede ver costos", () => {
    expect(can("sales", "quotes", "view_costs")).toBe(false);
  });
});

describe("can — customs_broker: muy limitado", () => {
  it("puede ver y editar embarques", () => {
    expect(can("customs_broker", "shipments", "view")).toBe(true);
    expect(can("customs_broker", "shipments", "edit")).toBe(true);
  });
  it("NO puede crear embarques", () => {
    expect(can("customs_broker", "shipments", "create")).toBe(false);
  });
  it("NO puede ver prefacturas detalle de costos", () => {
    expect(can("customs_broker", "pre_invoices", "view")).toBe(false);
  });
  it("puede subir documentos", () => {
    expect(can("customs_broker", "documents", "upload")).toBe(true);
  });
});

describe("can — viewer: solo ver", () => {
  it("puede ver cotizaciones", () => {
    expect(can("viewer", "quotes", "view")).toBe(true);
  });
  it("NO puede crear, editar o eliminar", () => {
    const modules: Module[] = ["quotes", "shipments", "accounts", "charges"];
    const actions: Action[] = ["create", "edit", "delete"];
    for (const m of modules) {
      for (const a of actions) {
        expect(can("viewer", m, a)).toBe(false);
      }
    }
  });
  it("NO puede ver costos", () => {
    expect(can("viewer", "charges", "view_costs")).toBe(false);
  });
  it("NO puede gestionar equipo", () => {
    expect(can("viewer", "settings", "manage_team")).toBe(false);
  });
});

describe("can — customer: sin permisos", () => {
  it("NO puede ver ningún módulo interno", () => {
    const modules: Module[] = ["quotes", "shipments", "accounts", "charges", "reports", "settings", "documents"];
    for (const m of modules) {
      expect(can("customer", m, "view")).toBe(false);
    }
  });
});

describe("can — view_costs: solo owner, admin, finance", () => {
  const costsModules: Module[] = ["quotes", "shipments", "charges"];
  const withCosts: Role[] = ["owner", "admin", "finance"];
  const withoutCosts: Role[] = ["manager", "operator", "sales", "customs_broker", "viewer", "customer"];

  it("roles con acceso a costos lo tienen", () => {
    for (const role of withCosts) {
      for (const m of costsModules) {
        if (m === "quotes" || m === "shipments" || m === "charges") {
          expect(can(role, m, "view_costs")).toBe(true);
        }
      }
    }
  });

  it("roles sin acceso a costos no lo tienen", () => {
    for (const role of withoutCosts) {
      for (const m of costsModules) {
        expect(can(role, m, "view_costs")).toBe(false);
      }
    }
  });
});

// ── canAny() ──────────────────────────────────────────────────────────────────

describe("canAny", () => {
  it("retorna true si al menos un check pasa", () => {
    expect(canAny("operator", [
      { module: "quotes", action: "delete" },   // false para operator
      { module: "quotes", action: "view" },     // true
    ])).toBe(true);
  });

  it("retorna false si ningún check pasa", () => {
    expect(canAny("viewer", [
      { module: "quotes", action: "create" },
      { module: "shipments", action: "delete" },
      { module: "settings", action: "manage_team" },
    ])).toBe(false);
  });

  it("retorna false con lista vacía", () => {
    expect(canAny("owner", [])).toBe(false);
  });

  it("owner pasa cualquier check de módulo y acción válidos", () => {
    expect(canAny("owner", [
      { module: "pre_invoices", action: "export" },
    ])).toBe(true);
  });
});
