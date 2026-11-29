export type ImportEntity = "accounts" | "quotes" | "shipments";
export type DuplicateAction = "skip" | "update";

export interface ParsedRow {
  rowNumber: number;
  raw: Record<string, string>;
}

export interface ColumnMapping {
  [internalField: string]: string | null;
}

export interface MappedRow {
  rowNumber: number;
  mapped: Record<string, unknown>;
  externalId: string | null;
}

export interface ValidatedRow {
  rowNumber: number;
  status: "ok" | "error";
  message?: string;
  data?: Record<string, unknown>;
  externalId?: string;
}

export class ImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ImportError";
  }
}
