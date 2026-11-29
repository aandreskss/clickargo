import { neutralizeFormula } from "./csv-parser";
import type { ColumnMapping, MappedRow, ParsedRow } from "./types";

/**
 * Aplica el mapeo de columnas a las filas parseadas.
 * - Construye el objeto `mapped` con los campos internos.
 * - Extrae el `externalId` del campo marcado como '__external_id__' en el mapping.
 * - Neutraliza fórmulas en cada valor de texto.
 * - NUNCA ejecuta ni evalúa el contenido.
 */
export function applyMapping(rows: ParsedRow[], mapping: ColumnMapping): MappedRow[] {
  // Determinar qué columna CSV mapea a external_id
  const externalIdCsvCol =
    Object.entries(mapping).find(([internal]) => internal === "__external_id__")?.[1] ?? null;

  return rows.map((row) => {
    const mapped: Record<string, unknown> = {};
    let externalId: string | null = null;

    for (const [internalField, csvCol] of Object.entries(mapping)) {
      if (csvCol === null || csvCol === "") continue;
      if (internalField === "__external_id__") continue;

      const rawValue = row.raw[csvCol] ?? "";
      mapped[internalField] = neutralizeFormula(rawValue);
    }

    if (externalIdCsvCol !== null) {
      const rawExtId = row.raw[externalIdCsvCol] ?? "";
      externalId = rawExtId.trim() || null;
    }

    return { rowNumber: row.rowNumber, mapped, externalId };
  });
}
