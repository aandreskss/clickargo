// Paquete de país: República Dominicana (DO)
// Fuente de verdad para valores legales/fiscales específicos de RD.
// Las vistas SQL usan 0.18 hardcodeado hasta que haya cliente de otro país.

export const DO = {
  itbis_rate:    0.18,
  credit_days:   [0, 15, 21, 30] as const,
  currencies:    ["USD", "DOP"] as const,
  tax_id_types:  ["RNC", "Cédula", "Tax ID", "ID", "VAT"] as const,
  locale:        "es-DO",
  timezone:      "America/Santo_Domingo",
} as const;

export type DoCreditDays = typeof DO.credit_days[number];
export type DoCurrency   = typeof DO.currencies[number];
export type DoTaxIdType  = typeof DO.tax_id_types[number];
