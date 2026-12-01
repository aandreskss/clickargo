import { z } from "zod";

export const VendorSchema = z.object({
  id:                        z.string().uuid().optional(),
  name:                      z.string().min(1, "El nombre es obligatorio."),
  contact_name:              z.string().optional().nullable(),
  contact_email:             z.string().email("Correo inválido.").optional().nullable().or(z.literal("")),
  contact_phone:             z.string().optional().nullable(),
  vendor_type:               z.enum(["internal", "external"]),
  membership_id:             z.string().uuid().optional().nullable(),
  commission_rate:           z.coerce.number().min(0).max(100),
  admin_charge_rate_override: z.coerce.number().min(0).max(100).optional().nullable(),
  notes:                     z.string().optional().nullable(),
});

export const DeactivateVendorSchema = z.object({
  id: z.string().uuid(),
});

export type VendorData = z.infer<typeof VendorSchema>;
