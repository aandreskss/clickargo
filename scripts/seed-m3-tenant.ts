/**
 * seed-m3-tenant.ts — Siembra datos de M3 específicos de un tenant:
 *   1. Handlers/contactos de aerolíneas en aeropuertos (airline_handlers)
 *   2. Plantillas de cargos de naviera (carrier_charge_templates + lines)
 *   3. Plantilla de documento FOR-TD-04 vía Supabase (igual que el UI)
 *
 * Uso:
 *   npx tsx scripts/seed-m3-tenant.ts <slug>
 *
 * Requisitos:
 *   - datos-privados/<slug>-m3.json (en .gitignore, NUNCA al repo)
 *   - Variables SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY en shell o .env.local
 *
 * Formato de datos-privados/<slug>-m3.json:
 * {
 *   "handlers": [
 *     {
 *       "airport_iata": "SDQ",
 *       "airline_iata": "AA",           // null = handler general del aeropuerto
 *       "company_name": "Ground Services RD",
 *       "contact_name": "Juan Pérez",   // opcional
 *       "contact_email": "juan@gs.com", // opcional
 *       "contact_phone": "+1-809-555-0001", // opcional
 *       "notes": ""                      // opcional
 *     }
 *   ],
 *   "carrier_templates": [
 *     {
 *       "name": "Cargos Importación MSC",
 *       "carrier_name": "MSC",          // null = aplica a todos los carriers
 *       "operation": "importacion",     // 'importacion'|'exportacion'|'transbordo'|'general'
 *       "lines": [
 *         {
 *           "description": "THC",
 *           "currency": "USD",
 *           "unit_price": 185.00,
 *           "quantity": 1,
 *           "sort_order": 0
 *         }
 *       ]
 *     }
 *   ],
 *   "document_templates": [
 *     {
 *       "name": "FOR-TD-04 Instrucciones de Embarque",
 *       "kind": "shipping_instructions",
 *       "allow_docx_upload": false,
 *       "blocks": [
 *         { "type": "heading", "content": "Instrucciones de Embarque" },
 *         { "type": "field", "field_key": "numero_embarque", "content": "N° Embarque" }
 *       ]
 *     }
 *   ]
 * }
 *
 * SEGURIDAD:
 *   - datos-privados/ NUNCA va al repositorio ni a logs
 *   - Este script usa service_role; solo ejecutar desde local controlado
 *   - Los contactos son datos personales: nunca loguear su contenido
 *   - Nunca ejecutar en CI
 */

import { createClient } from "@supabase/supabase-js";
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";

// ── Tipos ─────────────────────────────────────────────────────────────────────

interface HandlerSeed {
  airport_iata:   string;
  airline_iata?:  string | null;
  company_name:   string;
  contact_name?:  string;
  contact_email?: string;
  contact_phone?: string;
  notes?:         string;
}

interface TemplateLine {
  description: string;
  currency:    "USD" | "DOP";
  unit_price?: number | null;
  quantity:    number;
  sort_order:  number;
}

interface CarrierTemplateSeed {
  name:          string;
  carrier_name?: string | null;
  operation:     "importacion" | "exportacion" | "transbordo" | "general";
  lines:         TemplateLine[];
}

interface DocumentBlock {
  type:       "heading" | "paragraph" | "field" | "table";
  content:    string;
  field_key?: string;
}

interface DocumentTemplateSeed {
  name:              string;
  kind:              string;
  allow_docx_upload: boolean;
  blocks:            DocumentBlock[];
}

interface M3TenantSeed {
  handlers?:           HandlerSeed[];
  carrier_templates?:  CarrierTemplateSeed[];
  document_templates?: DocumentTemplateSeed[];
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function loadEnv() {
  const envPath = resolve(process.cwd(), "web/.env.local");
  if (!existsSync(envPath)) return;
  const lines = readFileSync(envPath, "utf-8").split("\n");
  for (const line of lines) {
    const match = /^([A-Z_]+)=(.+)$/.exec(line.trim());
    if (match) process.env[match[1]] ??= match[2].replace(/^["']|["']$/g, "");
  }
}

function loadSeed(slug: string): M3TenantSeed {
  const path = resolve(process.cwd(), "datos-privados", `${slug}-m3.json`);
  if (!existsSync(path)) {
    throw new Error(`No se encontró datos-privados/${slug}-m3.json`);
  }
  const raw = readFileSync(path, "utf-8");
  return JSON.parse(raw) as M3TenantSeed;
}

// ── Seed handlers ─────────────────────────────────────────────────────────────

async function seedHandlers(
  admin:    ReturnType<typeof createClient>,
  tenantId: string,
  handlers: HandlerSeed[],
) {
  if (!handlers.length) {
    console.log("\nNo hay handlers en el archivo.");
    return;
  }

  // Cargar IDs de aeropuertos y aerolíneas globales
  const { data: aptRows } = await admin.from("airports").select("id, iata_code");
  const { data: alRows }  = await admin.from("airlines").select("id, iata_code");

  if (!aptRows || !alRows) throw new Error("No se pudieron cargar catálogos globales.");

  const aptMap = new Map(aptRows.map((r: { id: string; iata_code: string }) => [r.iata_code.trim(), r.id]));
  const alMap  = new Map(alRows.map((r: { id: string; iata_code: string }) => [r.iata_code?.trim(), r.id]));

  console.log(`\nSembrando ${handlers.length} handler(s)...`);
  let ok = 0, skip = 0;

  for (const h of handlers) {
    const airportId = aptMap.get(h.airport_iata?.toUpperCase().trim());
    if (!airportId) {
      console.warn(`  ⚠ Aeropuerto no encontrado: ${h.airport_iata} — omitiendo handler`);
      skip++;
      continue;
    }

    const airlineId = h.airline_iata
      ? alMap.get(h.airline_iata.toUpperCase().trim()) ?? null
      : null;

    if (h.airline_iata && !airlineId) {
      console.warn(`  ⚠ Aerolínea no encontrada: ${h.airline_iata} — se creará handler general`);
    }

    const { error } = await admin
      .from("airline_handlers")
      .upsert(
        {
          tenant_id:     tenantId,
          airport_id:    airportId,
          airline_id:    airlineId,
          company_name:  h.company_name,
          contact_name:  h.contact_name  || null,
          contact_email: h.contact_email || null,
          contact_phone: h.contact_phone || null,
          notes:         h.notes         || null,
        },
        { onConflict: "tenant_id,airport_id,airline_id", ignoreDuplicates: false },
      );

    if (error) {
      console.error(`  ✗ ${h.airport_iata}/${h.airline_iata ?? "general"}: ${error.message}`);
    } else {
      ok++;
    }
  }

  console.log(`  ✓ ${ok} handler(s) procesados, ${skip} omitidos.`);
}

// ── Seed carrier charge templates ─────────────────────────────────────────────

async function seedCarrierTemplates(
  admin:     ReturnType<typeof createClient>,
  tenantId:  string,
  templates: CarrierTemplateSeed[],
) {
  if (!templates.length) {
    console.log("\nNo hay plantillas de cargos en el archivo.");
    return;
  }

  // Cargar carriers del tenant (accounts.kind = 'carrier')
  const { data: carriers } = await admin
    .from("accounts")
    .select("id, name")
    .eq("tenant_id", tenantId)
    .eq("kind", "carrier");

  const carrierMap = new Map((carriers ?? []).map((c: { id: string; name: string }) =>
    [c.name.trim().toLowerCase(), c.id]
  ));

  console.log(`\nSembrando ${templates.length} plantilla(s) de cargos de naviera...`);

  for (const tpl of templates) {
    const carrierId = tpl.carrier_name
      ? (carrierMap.get(tpl.carrier_name.trim().toLowerCase()) ?? null)
      : null;

    if (tpl.carrier_name && !carrierId) {
      console.warn(`  ⚠ Carrier no encontrado: ${tpl.carrier_name} — se creará plantilla genérica`);
    }

    // Buscar si ya existe (para idempotencia)
    const { data: existing } = await admin
      .from("carrier_charge_templates")
      .select("id")
      .eq("tenant_id", tenantId)
      .eq("name", tpl.name)
      .eq("operation", tpl.operation)
      .maybeSingle();

    let templateId: string;

    if (existing) {
      templateId = existing.id;
      console.log(`  → Plantilla ya existe: ${tpl.name} (${tpl.operation})`);
    } else {
      const { data: inserted, error } = await admin
        .from("carrier_charge_templates")
        .insert({
          tenant_id:  tenantId,
          carrier_id: carrierId,
          operation:  tpl.operation,
          name:       tpl.name,
        })
        .select("id")
        .single();

      if (error || !inserted) {
        console.error(`  ✗ ${tpl.name}: ${error?.message}`);
        continue;
      }
      templateId = inserted.id;
      console.log(`  ✓ Plantilla creada: ${tpl.name} (${tpl.operation})`);
    }

    // Insertar líneas (upsert por descripción no existe, así que primero borramos y recargamos)
    if (tpl.lines?.length) {
      // Borrar líneas existentes para esta plantilla
      await admin
        .from("carrier_charge_template_lines")
        .delete()
        .eq("template_id", templateId);

      const lineRows = tpl.lines.map((l) => ({
        tenant_id:   tenantId,
        template_id: templateId,
        description: l.description,
        currency:    l.currency,
        unit_price:  l.unit_price ?? null,
        quantity:    l.quantity,
        sort_order:  l.sort_order,
      }));

      const { error: lErr } = await admin
        .from("carrier_charge_template_lines")
        .insert(lineRows);

      if (lErr) {
        console.error(`    ✗ Líneas de ${tpl.name}: ${lErr.message}`);
      } else {
        console.log(`    ✓ ${lineRows.length} línea(s) insertadas`);
      }
    }
  }
}

// ── Seed document templates ───────────────────────────────────────────────────

async function seedDocumentTemplates(
  admin:     ReturnType<typeof createClient>,
  tenantId:  string,
  userId:    string,
  templates: DocumentTemplateSeed[],
) {
  if (!templates.length) {
    console.log("\nNo hay plantillas de documentos en el archivo.");
    return;
  }

  console.log(`\nSembrando ${templates.length} plantilla(s) de documentos...`);

  for (const tpl of templates) {
    // Buscar si ya existe
    const { data: existing } = await admin
      .from("document_templates")
      .select("id, current_version_id")
      .eq("tenant_id", tenantId)
      .eq("name", tpl.name)
      .maybeSingle();

    let templateId: string;

    if (existing) {
      templateId = existing.id;
      console.log(`  → Plantilla ya existe: ${tpl.name}`);
      // Actualizar allow_docx_upload si cambió
      await admin
        .from("document_templates")
        .update({ allow_docx_upload: tpl.allow_docx_upload })
        .eq("id", templateId);
    } else {
      const { data: inserted, error } = await admin
        .from("document_templates")
        .insert({
          tenant_id:         tenantId,
          name:              tpl.name,
          kind:              tpl.kind,
          allow_docx_upload: tpl.allow_docx_upload,
          created_by:        userId,
        })
        .select("id")
        .single();

      if (error || !inserted) {
        console.error(`  ✗ ${tpl.name}: ${error?.message}`);
        continue;
      }
      templateId = inserted.id;
      console.log(`  ✓ Plantilla creada: ${tpl.name}`);
    }

    // Obtener número de versión siguiente
    const { count } = await admin
      .from("template_versions")
      .select("*", { count: "exact", head: true })
      .eq("template_id", templateId);

    const versionNumber = (count ?? 0) + 1;

    const { data: version, error: vErr } = await admin
      .from("template_versions")
      .insert({
        template_id:    templateId,
        tenant_id:      tenantId,
        version_number: versionNumber,
        blocks:         tpl.blocks,
        created_by:     userId,
      })
      .select("id")
      .single();

    if (vErr || !version) {
      console.error(`    ✗ Versión ${versionNumber} de ${tpl.name}: ${vErr?.message}`);
      continue;
    }

    // Marcar como versión activa
    await admin
      .from("document_templates")
      .update({ current_version_id: version.id })
      .eq("id", templateId);

    console.log(`    ✓ Versión ${versionNumber} creada y marcada como activa`);
  }
}

// ── Main ──────────────────────────────────────────────────────────────────────

async function main() {
  const slug = process.argv[2];
  if (!slug) {
    console.error("Uso: npx tsx scripts/seed-m3-tenant.ts <slug>");
    process.exit(1);
  }

  loadEnv();

  const SUPABASE_URL  = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const SERVICE_KEY   = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";

  if (!SUPABASE_URL || !SERVICE_KEY) {
    console.error("ERROR: SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY son requeridas.");
    process.exit(1);
  }

  const admin = createClient(SUPABASE_URL, SERVICE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  // 1. Buscar tenant
  const { data: tenants, error: te } = await admin
    .from("tenants")
    .select("id, name")
    .eq("slug", slug)
    .limit(1);

  if (te || !tenants?.length) {
    console.error(`Tenant '${slug}' no encontrado. Ejecuta admin_create_tenant primero.`);
    process.exit(1);
  }
  const tenant = tenants[0];
  console.log(`Tenant: ${tenant.name} (${tenant.id})`);

  // 2. Buscar primer owner del tenant como created_by para plantillas
  const { data: ownerMembership } = await admin
    .from("memberships")
    .select("user_id")
    .eq("tenant_id", tenant.id)
    .eq("role", "owner")
    .eq("is_active", true)
    .limit(1)
    .maybeSingle();

  const seedUserId = ownerMembership?.user_id ?? "00000000-0000-0000-0000-000000000000";

  // 3. Cargar datos privados
  const seed = loadSeed(slug);

  // 4. Handlers
  await seedHandlers(admin, tenant.id, seed.handlers ?? []);

  // 5. Plantillas de cargos de naviera
  await seedCarrierTemplates(admin, tenant.id, seed.carrier_templates ?? []);

  // 6. Plantillas de documentos
  await seedDocumentTemplates(admin, tenant.id, seedUserId, seed.document_templates ?? []);

  console.log("\n✅ Seed M3 tenant completado.");
}

main().catch((err) => {
  console.error("ERROR:", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
