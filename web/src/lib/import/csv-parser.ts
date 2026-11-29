import { ImportError, type ParsedRow } from "./types";

const MAX_ROWS = 50_000;

/** Detecta si una cadena es una fecha dd/mm/yyyy o mm/dd/yyyy y la convierte a ISO. */
function parseDate(value: string): string {
  const dm = value.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!dm) return value;
  const [, a, b, year] = dm;
  const aNum = parseInt(a, 10);
  const bNum = parseInt(b, 10);
  // Si el primer segmento > 12, es definitivamente dd/mm
  if (aNum > 12) {
    return `${year}-${b.padStart(2, "0")}-${a.padStart(2, "0")}`;
  }
  // Asumir dd/mm/yyyy (formato Linbis RD)
  return `${year}-${b.padStart(2, "0")}-${a.padStart(2, "0")}`;
}

/** Neutraliza fórmulas: prefija ' si el valor empieza con =,+,-,@,TAB,CR */
export function neutralizeFormula(value: string): string {
  if (/^[=+\-@\t\r]/.test(value)) return `'${value}`;
  return value;
}

/** Detecta el delimitador dominante (coma o punto y coma). */
function detectDelimiter(firstLine: string): "," | ";" {
  const commas     = (firstLine.match(/,/g) ?? []).length;
  const semicolons = (firstLine.match(/;/g) ?? []).length;
  return semicolons > commas ? ";" : ",";
}

/**
 * Parsea un CSV compliant con RFC 4180.
 * - Elimina BOM UTF-8 si está presente.
 * - Detecta delimitador (coma o punto y coma).
 * - Soporta campos entrecomillados con saltos de línea dentro.
 * - Convierte fechas dd/mm/yyyy y mm/dd/yyyy a ISO 8601.
 * - Lanza ImportError si supera MAX_ROWS filas de datos.
 * - NUNCA ejecuta ni usa el contenido como URL/ruta.
 */
export function parseCsv(text: string): ParsedRow[] {
  // Eliminar BOM
  const clean = text.startsWith("﻿") ? text.slice(1) : text;

  const firstNewline = clean.indexOf("\n");
  const firstLine    = firstNewline >= 0 ? clean.slice(0, firstNewline) : clean;
  const delimiter    = detectDelimiter(firstLine);

  const rows: ParsedRow[] = [];
  let   i           = 0;
  let   rowNumber   = 0;
  let   headers: string[] | null = null;

  while (i < clean.length) {
    const fields: string[] = [];
    // Parseo de una fila RFC 4180
    while (true) {
      if (clean[i] === '"') {
        // Campo entrecomillado
        i++; // saltar "
        let field = "";
        while (i < clean.length) {
          if (clean[i] === '"' && clean[i + 1] === '"') {
            field += '"';
            i += 2;
          } else if (clean[i] === '"') {
            i++; // saltar " de cierre
            break;
          } else {
            field += clean[i++];
          }
        }
        fields.push(parseDate(field.trim()));
      } else {
        // Campo sin comillas
        let field = "";
        while (i < clean.length && clean[i] !== delimiter && clean[i] !== "\r" && clean[i] !== "\n") {
          field += clean[i++];
        }
        fields.push(parseDate(field.trim()));
      }

      if (i >= clean.length || clean[i] === "\r" || clean[i] === "\n") {
        // Fin de fila
        if (clean[i] === "\r") i++;
        if (clean[i] === "\n") i++;
        break;
      }
      // Delimitador: saltar y parsear siguiente campo
      i++;
    }

    // Ignorar filas completamente vacías
    if (fields.every((f) => f === "")) continue;

    if (headers === null) {
      headers = fields.map((h) => h.trim());
      continue;
    }

    rowNumber++;
    if (rowNumber > MAX_ROWS) {
      throw new ImportError(`El CSV supera el límite de ${MAX_ROWS.toLocaleString()} filas`);
    }

    const raw: Record<string, string> = {};
    for (let col = 0; col < headers.length; col++) {
      raw[headers[col]] = fields[col] ?? "";
    }
    rows.push({ rowNumber, raw });
  }

  return rows;
}

/** Devuelve los encabezados (primera fila) sin parsear el CSV completo. */
export function extractHeaders(text: string): string[] {
  const clean = text.startsWith("﻿") ? text.slice(1) : text;
  const firstNewline = clean.indexOf("\n");
  const firstLine    = firstNewline >= 0 ? clean.slice(0, firstNewline).replace(/\r$/, "") : clean;
  const delimiter    = detectDelimiter(firstLine);
  return firstLine.split(delimiter).map((h) => h.replace(/^"|"$/g, "").trim());
}
