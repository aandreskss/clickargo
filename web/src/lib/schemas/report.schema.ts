import { z } from "zod";

const SERVICE_TYPES = [
  "mar_import",
  "mar_export",
  "aire_import",
  "aire_export",
  "aduana",
  "transporte",
] as const;

export const ReportFiltersSchema = z.object({
  year: z.coerce.number().int().min(2024).max(2030).optional(),
  month: z.coerce.number().int().min(1).max(12).optional(),
  mode: z.enum(["ocean", "air"]).optional(),
  direction: z.enum(["import", "export"]).optional(),
  service_type: z.enum(SERVICE_TYPES).optional(),
  account_id: z.string().uuid().optional(),
  vendor_id: z.string().uuid().optional(),
  bucket: z.enum(["vigente", "1-30", "31-60", "61-90", "90+"]).optional(),
  status: z.enum(["draft", "ready", "sent_to_erp", "invoiced", "void"]).optional(),
  currency: z.enum(["USD", "DOP"]).optional(),
  group_by: z.enum(["cliente", "ruta", "mes"]).default("cliente"),
  format: z.enum(["csv", "xml", "xlsx"]).default("csv"),
});

export type ReportFilters = z.infer<typeof ReportFiltersSchema>;

export const REPORT_NAMES = [
  // Cierre 1-3 (existentes)
  "embarques-por-etapa",
  "puntualidad",
  "embudo-cotizaciones",
  "rentabilidad",
  // Cierre 4 (nuevos)
  "ventas-mensuales",
  "comisiones",
  "cxc",
  "cxp",
  "embarques-por-cliente",
  "tramites-aduaneros",
  "comparativa-servicios",
  "prefacturas-por-estado",
] as const;

export type ReportName = (typeof REPORT_NAMES)[number];

export const COST_REPORTS: ReadonlyArray<ReportName> = [
  "rentabilidad",
  "ventas-mensuales",
  "comisiones",
  "cxc",
  "cxp",
];
