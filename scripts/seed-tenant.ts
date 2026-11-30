/**
 * seed-tenant.ts — Siembra datos específicos de un cliente en ClicKargo.
 *
 * Uso:
 *   npx tsx scripts/seed-tenant.ts <slug>
 *
 * Requisitos:
 *   - Archivo datos-privados/<slug>.json (en .gitignore, NUNCA al repo).
 *   - Variables de entorno SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY en el
 *     shell o en un archivo .env.local en la raíz del proyecto.
 *
 * Formato de datos-privados/<slug>.json:
 * {
 *   "warehouses": [
 *     {
 *       "name": "Mi Almacén",
 *       "billing_unit": "month",   // "day" | "month" | "ft3" | "pallet" | "m2"
 *       "default_free_days": 0,
 *       "default_rate": 0,
 *       "currency": "USD"
 *     }
 *   ],
 *   "prefixes": {
 *     "quotes":                    "COT-",
 *     "shipments_mar_import":      "MI-",
 *     "shipments_mar_export":      "ME-",
 *     "shipments_aire_import":     "AI-",
 *     "shipments_aire_export":     "AE-",
 *     "shipments_aduana":          "AD-",
 *     "shipments_transporte":      "TR-"
 *   }
 * }
 *
 * NUNCA ejecutar en CI. Solo correr manualmente durante el onboarding.
 */

import { createClient } from "@supabase/supabase-js";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// ── Tipos ─────────────────────────────────────────────────────────────────────

interface WarehouseSeed {
  name:               string;
  billing_unit:       "day" | "month" | "ft3" | "pallet" | "m2";
  default_free_days:  number;
  default_rate:       number;
  currency:           "USD" | "DOP";
}

interface TenantSeed {
  warehouses?: WarehouseSeed[];
  prefixes?:   Record<string, string>;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function env(key: string): string {
  const val = process.env[key];
  if (!val) throw new Error(`Variable de entorno requerida: ${key}`);
  return val;
}

function loadSeedFile(slug: string): TenantSeed {
  const path = resolve(process.cwd(), "datos-privados", `${slug}.json`);
  try {
    const raw = readFileSync(path, "utf-8");
    return JSON.parse(raw) as TenantSeed;
  } catch {
    throw new Error(`No se encontró datos-privados/${slug}.json`);
  }
}

// ── Main ──────────────────────────────────────────────────────────────────────

async function main() {
  const slug = process.argv[2];
  if (!slug) {
    console.error("Uso: npx tsx scripts/seed-tenant.ts <slug>");
    process.exit(1);
  }

  const supabase = createClient(
    env("SUPABASE_URL"),
    env("SUPABASE_SERVICE_ROLE_KEY"),
    { auth: { persistSession: false } },
  );

  // 1. Buscar tenant
  const { data: tenants, error: te } = await supabase
    .from("tenants")
    .select("id, name")
    .eq("slug", slug)
    .limit(1);

  if (te || !tenants?.length) {
    console.error(`Tenant '${slug}' no encontrado. Ejecuta admin_create_tenant primero.`);
    process.exit(1);
  }
  const tenant = tenants[0];
  console.log(`Tenant encontrado: ${tenant.name} (${tenant.id})`);

  // 2. Cargar archivo de datos
  const seed = loadSeedFile(slug);

  // 3. Almacenes
  if (seed.warehouses?.length) {
    console.log(`\nSembrando ${seed.warehouses.length} almacén(es)...`);
    for (const w of seed.warehouses) {
      const { error } = await supabase
        .from("warehouses")
        .upsert(
          { tenant_id: tenant.id, ...w },
          { onConflict: "tenant_id,name", ignoreDuplicates: false },
        );
      if (error) {
        console.error(`  ✗ ${w.name}: ${error.message}`);
      } else {
        console.log(`  ✓ ${w.name}`);
      }
    }
  } else {
    console.log("\nNo hay almacenes en el archivo de datos.");
  }

  // 4. Prefijos
  if (seed.prefixes && Object.keys(seed.prefixes).length > 0) {
    console.log(`\nSembrando ${Object.keys(seed.prefixes).length} prefijo(s)...`);
    for (const [key, prefix] of Object.entries(seed.prefixes)) {
      const { error } = await supabase
        .from("tenant_prefix_config")
        .upsert(
          { tenant_id: tenant.id, entity_key: key, prefix },
          { onConflict: "tenant_id,entity_key", ignoreDuplicates: false },
        );
      if (error) {
        console.error(`  ✗ ${key}: ${error.message}`);
      } else {
        console.log(`  ✓ ${key} → ${prefix}`);
      }
    }
  } else {
    console.log("\nNo hay prefijos en el archivo de datos.");
  }

  console.log("\nSeed completado.");
}

main().catch((err) => {
  console.error("Error:", err instanceof Error ? err.message : err);
  process.exit(1);
});
