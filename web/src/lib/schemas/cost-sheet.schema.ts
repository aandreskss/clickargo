import { z } from "zod";

export const CostSheetLineSchema = z.object({
  cost_sheet_id:    z.string().uuid(),
  line_type:        z.enum(["expense", "financial_cost", "referral"]).default("expense"),
  cost_type:        z.enum(["estimated", "real"]).default("real"),
  charge_type_code: z.string().nullable().optional(),
  description:      z.string().min(1, "La descripción es obligatoria").max(300),
  vendor_account_id: z.string().uuid().nullable().optional(),
  vendor_invoice_ref: z.string().max(100).nullable().optional(),
  qty:              z.coerce.number().positive("La cantidad debe ser mayor que cero"),
  unit_cost:        z.coerce.number().min(0, "El costo no puede ser negativo"),
  currency:         z.enum(["USD", "DOP"]),
  expense_date:     z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  payment_status:   z.enum(["pending", "paid"]).default("pending"),
  paid_at:          z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  paid_ref:         z.string().max(100).nullable().optional(),
  rule_ref:         z.string().max(100).nullable().optional(),
  notes:            z.string().max(500).nullable().optional(),
  sort_order:       z.coerce.number().int().default(0),
});

export const UpdateCostSheetLineSchema = CostSheetLineSchema.extend({
  id: z.string().uuid(),
});

export const DeleteCostSheetLineSchema = z.object({
  id:          z.string().uuid(),
  shipment_id: z.string().uuid(),
});

export const CloseCostSheetSchema = z.object({
  id:          z.string().uuid(),
  shipment_id: z.string().uuid(),
  close_notes: z.string().max(500).nullable().optional(),
});

export const ReopenCostSheetSchema = z.object({
  id:     z.string().uuid(),
  reason: z.string().min(1, "El motivo es obligatorio").max(500),
  shipment_id: z.string().uuid(),
});

export const ReimbursableSchema = z.object({
  shipment_id:       z.string().uuid(),
  reimbursable_type: z.enum(["deposit_received", "payment_on_behalf"]),
  description:       z.string().min(1, "La descripción es obligatoria").max(300),
  vendor_account_id: z.string().uuid().nullable().optional(),
  amount:            z.coerce.number().positive("El monto debe ser mayor que cero"),
  currency:          z.enum(["USD", "DOP"]),
  expense_date:      z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  notes:             z.string().max(500).nullable().optional(),
  sort_order:        z.coerce.number().int().default(0),
});

export const DeleteReimbursableSchema = z.object({
  id:          z.string().uuid(),
  shipment_id: z.string().uuid(),
});

export const TenantFinancialConfigSchema = z.object({
  rule_key:     z.enum(["pct_facturacion", "impuesto_bancario", "fee_bancario_fijo", "fee_internacional", "comision_referido"]),
  enabled:      z.coerce.boolean(),
  rate:         z.coerce.number().min(0).nullable().optional(),
  fixed_amount: z.coerce.number().min(0).nullable().optional(),
  currency:     z.enum(["USD", "DOP"]).nullable().optional(),
  label:        z.string().max(100).default(""),
});

export const VendorCommissionConfigSchema = z.object({
  membership_id:   z.string().uuid(),
  commission_type: z.enum(["pct_profit", "pct_venta", "fixed"]),
  rate:            z.coerce.number().min(0),
  currency:        z.enum(["USD", "DOP"]).nullable().optional(),
  trigger_event:   z.enum(["on_close", "on_invoice", "on_collect"]).default("on_close"),
});

// N1 — Flujo de aprobación de hojas de costos

export const SubmitForApprovalSchema = z.object({
  id:          z.string().uuid(),
  shipment_id: z.string().uuid(),
});

export const ApproveCostSheetSchema = z.object({
  id:          z.string().uuid(),
  shipment_id: z.string().uuid(),
  comment:     z.string().optional().nullable(),
});

export const ReturnCostSheetSchema = z.object({
  id:          z.string().uuid(),
  shipment_id: z.string().uuid(),
  comment:     z.string().min(1, "El motivo de devolución es obligatorio."),
});

export const RemoveAdminChargeSchema = z.object({
  id:          z.string().uuid(),  // cost_sheet_lines.id
  shipment_id: z.string().uuid(),
  reason:      z.string().min(1, "El motivo es obligatorio."),
});

// N2 — Hoja de costos en cotizaciones (costos estimados)

export const CreateQuoteCostSheetSchema = z.object({
  quote_id: z.string().uuid(),
});

export const DeleteQuoteCostSheetLineSchema = z.object({
  id:       z.string().uuid(),
  quote_id: z.string().uuid(),
});

export type CostSheetLineInput  = z.infer<typeof CostSheetLineSchema>;
export type ReimbursableInput   = z.infer<typeof ReimbursableSchema>;
export type TenantFinancialConfigInput  = z.infer<typeof TenantFinancialConfigSchema>;
export type VendorCommissionConfigInput = z.infer<typeof VendorCommissionConfigSchema>;
