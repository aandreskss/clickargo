#!/usr/bin/env node
/**
 * check-schema.mjs
 * Analiza el código fuente y verifica que cada tabla/RPC referenciada en
 * .from() y .rpc() exista en al menos una migración.
 * No es exhaustivo, pero atrapa omisiones obvias antes de desplegar.
 *
 * Uso: node scripts/check-schema.mjs
 */

import { readFileSync, readdirSync, statSync } from "fs";
import { join, resolve } from "path";

const ROOT   = resolve(import.meta.dirname, "..");
const SRC    = join(ROOT, "web/src");
const MIG    = join(ROOT, "supabase/migrations");

// ── 1. Tablas y funciones definidas en migraciones ───────────────────────────

function readMigrations() {
  const tables    = new Set();
  const functions = new Set();

  for (const f of readdirSync(MIG).sort()) {
    if (!f.endsWith(".sql")) continue;
    const sql = readFileSync(join(MIG, f), "utf8");

    for (const [, t] of sql.matchAll(/CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:public\.)?"?(\w+)"?/gi))
      tables.add(t.toLowerCase());

    for (const [, fn] of sql.matchAll(/CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+(?:public\.|private\.)?(\w+)\s*\(/gi))
      functions.add(fn.toLowerCase());
  }
  return { tables, functions };
}

// ── 2. Referencias en el código TypeScript ───────────────────────────────────

function walk(dir, results = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, results);
    else if (full.endsWith(".ts") || full.endsWith(".tsx")) results.push(full);
  }
  return results;
}

function extractRefs(files) {
  const tableRefs = new Map();  // name → [file, ...]
  const rpcRefs   = new Map();

  for (const file of files) {
    const src = readFileSync(file, "utf8");
    const rel = file.replace(ROOT + "/", "");

    for (const [, t] of src.matchAll(/\.from\(\s*["'](\w+)["']\s*\)/g)) {
      const key = t.toLowerCase();
      if (!tableRefs.has(key)) tableRefs.set(key, []);
      tableRefs.get(key).push(rel);
    }

    for (const [, fn] of src.matchAll(/\.rpc\(\s*["'](\w+)["']\s*[,)]/g)) {
      const key = fn.toLowerCase();
      if (!rpcRefs.has(key)) rpcRefs.set(key, []);
      rpcRefs.get(key).push(rel);
    }
  }
  return { tableRefs, rpcRefs };
}

// ── 3. Tablas globales (sin tenant_id) que son válidas sin RLS ───────────────
const KNOWN_SYSTEM_TABLES = new Set([
  // Supabase auth/internals
  "users", "sessions", "identities", "audit_log_entries",
  // Supabase storage
  "objects", "buckets",
]);

// ── 4. Comparar y reportar ───────────────────────────────────────────────────

const { tables, functions } = readMigrations();
const files                 = walk(SRC);
const { tableRefs, rpcRefs } = extractRefs(files);

let errors = 0;

console.log(`\n── check-schema ────────────────────────────────────────`);
console.log(`   Migraciones: ${readdirSync(MIG).filter(f => f.endsWith(".sql")).length} archivos`);
console.log(`   Tablas definidas: ${tables.size}`);
console.log(`   Funciones definidas: ${functions.size}`);
console.log(`   Archivos TS/TSX analizados: ${files.length}`);
console.log(`────────────────────────────────────────────────────────\n`);

for (const [name, refs] of tableRefs) {
  if (tables.has(name) || KNOWN_SYSTEM_TABLES.has(name)) continue;
  console.error(`ERROR tabla no encontrada en migraciones: "${name}"`);
  for (const r of [...new Set(refs)].slice(0, 3))
    console.error(`  → ${r}`);
  errors++;
}

for (const [name, refs] of rpcRefs) {
  if (functions.has(name)) continue;
  console.error(`ERROR RPC no encontrada en migraciones: "${name}"`);
  for (const r of [...new Set(refs)].slice(0, 3))
    console.error(`  → ${r}`);
  errors++;
}

if (errors === 0) {
  console.log("OK — todas las tablas y RPCs existen en las migraciones.");
  process.exit(0);
} else {
  console.error(`\n${errors} problema(s) encontrado(s).`);
  process.exit(1);
}
