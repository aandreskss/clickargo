import { describe, it, expect } from "vitest";
import { parseCsv, neutralizeFormula, extractHeaders } from "./csv-parser";
import { ImportError } from "./types";

describe("parseCsv", () => {
  it("parsea CSV simple con comas", () => {
    const csv = "nombre,correo\nAlpha Corp,alpha@example.com\n";
    const rows = parseCsv(csv);
    expect(rows).toHaveLength(1);
    expect(rows[0].raw.nombre).toBe("Alpha Corp");
    expect(rows[0].raw.correo).toBe("alpha@example.com");
    expect(rows[0].rowNumber).toBe(1);
  });

  it("parsea CSV con punto y coma como delimitador", () => {
    const csv = "nombre;pais\nBeta SA;DO\n";
    const rows = parseCsv(csv);
    expect(rows[0].raw.nombre).toBe("Beta SA");
    expect(rows[0].raw.pais).toBe("DO");
  });

  it("elimina BOM UTF-8", () => {
    const csv = "﻿nombre,pais\nDemo SRL,DO\n";
    const rows = parseCsv(csv);
    expect(rows[0].raw.nombre).toBe("Demo SRL");
  });

  it("soporta campos entrecomillados con comas internas", () => {
    const csv = `nombre,direccion\n"Alpha, Corp","Calle 1, Piso 2"\n`;
    const rows = parseCsv(csv);
    expect(rows[0].raw.nombre).toBe("Alpha, Corp");
    expect(rows[0].raw.direccion).toBe("Calle 1, Piso 2");
  });

  it("soporta comillas dobles escapadas dentro de campo", () => {
    const csv = `nombre\n"He said ""hello"""\n`;
    const rows = parseCsv(csv);
    expect(rows[0].raw.nombre).toBe('He said "hello"');
  });

  it("convierte fecha dd/mm/yyyy a ISO", () => {
    const csv = "nombre,fecha\nDemo SRL,15/03/2026\n";
    const rows = parseCsv(csv);
    expect(rows[0].raw.fecha).toBe("2026-03-15");
  });

  it("convierte fecha con día > 12 (definitivamente dd/mm)", () => {
    const csv = "nombre,fecha\nDemo SRL,25/11/2026\n";
    const rows = parseCsv(csv);
    expect(rows[0].raw.fecha).toBe("2026-11-25");
  });

  it("ignora filas completamente vacías", () => {
    const csv = "nombre,correo\n\nAlpha,a@b.com\n\n";
    const rows = parseCsv(csv);
    expect(rows).toHaveLength(1);
  });

  it("asigna rowNumber incremental empezando en 1", () => {
    const csv = "a,b\n1,2\n3,4\n5,6\n";
    const rows = parseCsv(csv);
    expect(rows.map((r) => r.rowNumber)).toEqual([1, 2, 3]);
  });

  it("lanza ImportError si supera 50 000 filas", () => {
    const header = "id,nombre\n";
    const dataRow = "1,Test\n".repeat(50_001);
    expect(() => parseCsv(header + dataRow)).toThrow(ImportError);
    expect(() => parseCsv(header + dataRow)).toThrow(/límite/);
  });

  it("parsea CSV sin salto de línea final", () => {
    const csv = "nombre,pais\nAlpha,DO";
    const rows = parseCsv(csv);
    expect(rows).toHaveLength(1);
    expect(rows[0].raw.pais).toBe("DO");
  });

  it("parsea CSV con CRLF", () => {
    const csv = "nombre,pais\r\nAlpha,DO\r\nBeta,US\r\n";
    const rows = parseCsv(csv);
    expect(rows).toHaveLength(2);
  });
});

describe("neutralizeFormula", () => {
  it("prefija = formula", () => {
    expect(neutralizeFormula("=SUM(A1)")).toBe("'=SUM(A1)");
  });

  it("prefija + formula", () => {
    expect(neutralizeFormula("+cmd")).toBe("'+cmd");
  });

  it("prefija @ formula", () => {
    expect(neutralizeFormula("@SUM")).toBe("'@SUM");
  });

  it("no modifica texto normal", () => {
    expect(neutralizeFormula("Alpha Corp")).toBe("Alpha Corp");
  });

  it("no modifica número positivo", () => {
    expect(neutralizeFormula("123")).toBe("123");
  });
});

describe("extractHeaders", () => {
  it("extrae cabeceras de CSV con comas", () => {
    const csv = "nombre,correo,telefono\nAlpha,a@b.com,8095551234\n";
    expect(extractHeaders(csv)).toEqual(["nombre", "correo", "telefono"]);
  });

  it("extrae cabeceras de CSV con punto y coma", () => {
    const csv = "nombre;pais;ciudad\nAlpha;DO;Santo Domingo\n";
    expect(extractHeaders(csv)).toEqual(["nombre", "pais", "ciudad"]);
  });

  it("elimina BOM antes de extraer", () => {
    const csv = "﻿nombre,correo\nAlpha,a@b.com\n";
    expect(extractHeaders(csv)![0]).toBe("nombre");
  });
});
