import { describe, it, expect } from "vitest";
import { validateRows } from "./validator";
import type { MappedRow } from "./types";

function row(rowNumber: number, mapped: Record<string, unknown>, externalId: string | null = null): MappedRow {
  return { rowNumber, mapped, externalId };
}

describe("validateRows — accounts", () => {
  it("valida cuenta válida", () => {
    const result = validateRows("accounts", [
      row(1, { name: "Alpha Corp", kind: "customer", email: "a@example.com" }),
    ]);
    expect(result[0].status).toBe("ok");
    expect(result[0].data?.name).toBe("Alpha Corp");
  });

  it("falla si name está vacío", () => {
    const result = validateRows("accounts", [row(1, { name: "", kind: "customer" })]);
    expect(result[0].status).toBe("error");
    expect(result[0].message).toMatch(/nombre/i);
  });

  it("falla si kind no es válido", () => {
    const result = validateRows("accounts", [row(1, { name: "X", kind: "banana" })]);
    expect(result[0].status).toBe("error");
  });

  it("asigna kind=customer por defecto si no viene", () => {
    const result = validateRows("accounts", [row(1, { name: "X" })]);
    expect(result[0].status).toBe("ok");
    expect(result[0].data?.kind).toBe("customer");
  });

  it("falla si email tiene formato inválido", () => {
    const result = validateRows("accounts", [
      row(1, { name: "X", email: "no-es-correo" }),
    ]);
    expect(result[0].status).toBe("error");
    expect(result[0].message).toMatch(/correo/i);
  });

  it("acepta email vacío como válido", () => {
    const result = validateRows("accounts", [row(1, { name: "X", email: "" })]);
    expect(result[0].status).toBe("ok");
  });

  it("preserva externalId en resultado ok", () => {
    const result = validateRows("accounts", [
      row(1, { name: "X" }, "LINBIS-001"),
    ]);
    expect(result[0].externalId).toBe("LINBIS-001");
  });

  it("procesa múltiples filas independientemente", () => {
    const rows = [
      row(1, { name: "Alpha" }),
      row(2, { name: "" }),
      row(3, { name: "Beta" }),
    ];
    const result = validateRows("accounts", rows);
    expect(result.map((r) => r.status)).toEqual(["ok", "error", "ok"]);
  });
});

describe("validateRows — quotes", () => {
  it("valida cotización válida", () => {
    const result = validateRows("quotes", [
      row(1, { number: "COT-001", service_type: "mar_import", currency: "USD" }),
    ]);
    expect(result[0].status).toBe("ok");
  });

  it("falla si service_type es inválido", () => {
    const result = validateRows("quotes", [
      row(1, { number: "COT-001", service_type: "barco" }),
    ]);
    expect(result[0].status).toBe("error");
  });

  it("asigna status=draft por defecto", () => {
    const result = validateRows("quotes", [
      row(1, { number: "COT-001", service_type: "mar_export" }),
    ]);
    expect(result[0].data?.status).toBe("draft");
  });
});

describe("validateRows — shipments", () => {
  it("valida embarque válido", () => {
    const result = validateRows("shipments", [
      row(1, { number: "EMB-001", service_type: "mar_import", stage_key: "booked" }),
    ]);
    expect(result[0].status).toBe("ok");
  });

  it("falla si number está vacío", () => {
    const result = validateRows("shipments", [
      row(1, { number: "", service_type: "mar_import" }),
    ]);
    expect(result[0].status).toBe("error");
  });

  it("falla si mode es inválido", () => {
    const result = validateRows("shipments", [
      row(1, { number: "EMB-001", service_type: "mar_import", mode: "submarine" }),
    ]);
    expect(result[0].status).toBe("error");
  });
});

describe("neutralización de fórmulas (a través del campo mapeado)", () => {
  it("valor con fórmula ya neutralizada pasa validación como string", () => {
    const result = validateRows("accounts", [
      row(1, { name: "'=EVIL()", kind: "customer" }),
    ]);
    // name con prefijo ' es un string válido
    expect(result[0].status).toBe("ok");
  });
});
