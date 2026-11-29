import { z } from "zod";

export const UploadSchema = z.object({
  entity: z.enum(["accounts", "quotes", "shipments"]),
  dry_run: z.boolean().default(true),
  duplicate_action: z.enum(["skip", "update"]).default("skip"),
});

export const MappingSchema = z.object({
  batchId: z.string().uuid(),
  mapping: z.record(z.string(), z.string().nullable()),
});

export type UploadInput = z.infer<typeof UploadSchema>;
export type MappingInput = z.infer<typeof MappingSchema>;
