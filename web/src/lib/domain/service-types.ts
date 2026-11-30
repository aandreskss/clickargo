export const SERVICE_TYPES = [
  "mar_import", "mar_export", "aire_import", "aire_export", "aduana", "transporte",
] as const;
export type ServiceType = typeof SERVICE_TYPES[number];

export const SERVICE_TYPE_LABELS: Record<ServiceType, string> = {
  mar_import:  "Marítimo — Importación",
  mar_export:  "Marítimo — Exportación",
  aire_import: "Aéreo — Importación",
  aire_export: "Aéreo — Exportación",
  aduana:      "Aduana",
  transporte:  "Transporte",
};

export const CURRENCIES = ["USD", "DOP"] as const;
export type Currency = typeof CURRENCIES[number];
