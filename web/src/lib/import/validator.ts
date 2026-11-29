import { z } from "zod";
import type { ImportEntity, MappedRow, ValidatedRow } from "./types";

// ── Schemas por entidad ───────────────────────────────────────────────────────

const AccountImportSchema = z.object({
  name: z.string().min(1, "El nombre es obligatorio"),
  kind: z
    .enum(["customer", "carrier", "agent"])
    .default("customer"),
  tax_id:  z.string().optional(),
  phone:   z.string().optional(),
  email:   z.string().email("Correo inválido").optional().or(z.literal("")),
  address: z.string().optional(),
});

const QuoteImportSchema = z.object({
  number:       z.string().min(1, "El número es obligatorio"),
  service_type: z.enum([
    "mar_import", "mar_export", "aire_import", "aire_export", "aduana", "transporte",
  ]),
  status: z
    .enum(["draft", "sent", "accepted", "rejected", "converted"])
    .default("draft"),
  currency: z.enum(["USD", "DOP", "EUR"]).default("USD"),
  created_at: z.string().optional(),
});

const ShipmentImportSchema = z.object({
  number:       z.string().min(1, "El número es obligatorio"),
  service_type: z.enum([
    "mar_import", "mar_export", "aire_import", "aire_export", "aduana", "transporte",
  ]),
  stage_key: z.string().default("booked"),
  mode: z.enum(["ocean", "air", "land"]).optional(),
  bl_number:  z.string().optional(),
  eta:        z.string().optional(),
  ata:        z.string().optional(),
  created_at: z.string().optional(),
});

const SCHEMAS: Record<ImportEntity, z.ZodTypeAny> = {
  accounts:  AccountImportSchema,
  quotes:    QuoteImportSchema,
  shipments: ShipmentImportSchema,
};

// ── validateRows ─────────────────────────────────────────────────────────────

/**
 * Valida cada fila mapeada con el schema Zod de la entidad.
 * Siempre devuelve una fila por cada entrada (ok o error); nunca lanza.
 */
export function validateRows(entity: ImportEntity, rows: MappedRow[]): ValidatedRow[] {
  const schema = SCHEMAS[entity];

  return rows.map((row) => {
    const result = schema.safeParse(row.mapped);

    if (!result.success) {
      const issue = result.error.issues[0];
      const field = issue.path.join(".") || "campo";
      return {
        rowNumber: row.rowNumber,
        status:    "error" as const,
        message:   `${field}: ${issue.message}`,
      };
    }

    return {
      rowNumber:  row.rowNumber,
      status:     "ok" as const,
      data:       result.data as Record<string, unknown>,
      externalId: row.externalId ?? undefined,
    };
  });
}
