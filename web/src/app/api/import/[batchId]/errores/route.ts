import { type NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { tenantFromHost } from "@/lib/tenant";

function sc(value: string | number | null | undefined): string {
  const str = value == null ? "" : String(value);
  const escaped = str.replace(/"/g, '""');
  if (/^[=+\-@\t\r]/.test(escaped)) return `"'${escaped}"`;
  if (/[,"\r\n]/.test(escaped)) return `"${escaped}"`;
  return escaped;
}

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ batchId: string }> },
) {
  const { batchId } = await params;

  const supabase = await createClient();
  const tenant   = await tenantFromHost();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  // Verificar que el batch pertenece al tenant
  const { data: batch } = await supabase
    .from("import_batches")
    .select("entity, file_name")
    .eq("id", batchId)
    .eq("tenant_id", tenant.id)
    .maybeSingle();

  if (!batch) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const { data: rows } = await supabase
    .from("import_rows")
    .select("row_number, message, external_id")
    .eq("batch_id", batchId)
    .eq("status", "error")
    .order("row_number");

  const BOM  = "﻿";
  const header = `${sc("Fila")},${sc("Motivo")},${sc("ID externo")}`;
  const body   = (rows ?? [])
    .map((r) => `${sc(r.row_number)},${sc(r.message)},${sc(r.external_id)}`)
    .join("\r\n");

  const csv      = BOM + header + "\r\n" + body;
  const filename = `errores-import-${batchId.slice(0, 8)}.csv`;

  return new NextResponse(csv, {
    headers: {
      "Content-Type":        "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control":       "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
