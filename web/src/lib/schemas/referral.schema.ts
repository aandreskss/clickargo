import { z } from "zod";

export const ReferralSchema = z.object({
  id:            z.string().uuid().optional(),
  name:          z.string().min(1, "El nombre es obligatorio."),
  contact_name:  z.string().optional().nullable(),
  contact_email: z.string().email("Correo inválido.").optional().nullable().or(z.literal("")),
  contact_phone: z.string().optional().nullable(),
  payment_type:  z.enum(["pct_venta","fixed_container","fixed_service","fixed_shipment","negotiated"]),
  rate:          z.coerce.number().min(0).max(100).optional().nullable(),
  fixed_amount:  z.coerce.number().min(0).optional().nullable(),
  currency:      z.enum(["USD","DOP"]).optional().nullable(),
  notes:         z.string().optional().nullable(),
});

export const DeactivateReferralSchema = z.object({
  id: z.string().uuid(),
});

export const ReferralClientLinkSchema = z.object({
  referral_id: z.string().uuid(),
  account_id:  z.string().uuid(),
});

export const RemoveReferralClientLinkSchema = z.object({
  id:          z.string().uuid(),
  referral_id: z.string().uuid(),
});

export const ReferralPaymentSchema = z.object({
  referral_id:    z.string().uuid(),
  shipment_id:    z.string().uuid().optional().nullable(),
  amount:         z.coerce.number().positive("El monto debe ser mayor que cero."),
  currency:       z.enum(["USD","DOP"]),
  paid_at:        z.string().optional().nullable(),
  reference:      z.string().optional().nullable(),
  notes:          z.string().optional().nullable(),
  payment_status: z.enum(["pending","paid"]).default("pending"),
});

export const MarkReferralPaymentPaidSchema = z.object({
  id:        z.string().uuid(),
  paid_at:   z.string(),
  reference: z.string().optional().nullable(),
});

export type ReferralData = z.infer<typeof ReferralSchema>;
export type ReferralPaymentData = z.infer<typeof ReferralPaymentSchema>;
