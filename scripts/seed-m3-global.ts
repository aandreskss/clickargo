/**
 * seed-m3-global.ts — Siembra el catálogo global de M3 (aerolíneas y aeropuertos).
 *
 * Uso:
 *   npx tsx scripts/seed-m3-global.ts
 *
 * Requisitos:
 *   - Archivo datos-privados/aerolineas_por_aeropuerto.csv (en .gitignore, NUNCA al repo).
 *   - Variables SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY en shell o .env.local.
 *
 * SEGURIDAD: Este script usa service_role (bypassa RLS y REVOKE DML).
 *   - Solo ejecutar desde local con credenciales de producción controladas.
 *   - Nunca ejecutar en CI.
 *   - Los datos de datos-privados/ son datos reales: no loguear ni copiar al repo.
 *
 * Formato CSV esperado (datos-privados/aerolineas_por_aeropuerto.csv):
 *   iata_aeropuerto,icao_aeropuerto,nombre_aeropuerto,ciudad,pais,iata_aerolinea,icao_aerolinea,nombre_aerolinea
 *
 * Las migraciones 0052 ya sembró un subset inicial de aerolíneas y aeropuertos.
 * Este script agrega el resto desde el CSV privado de Box To Go.
 */

import { createClient } from "@supabase/supabase-js";
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";

// Cargar variables de entorno desde .env.local si existe
function loadEnv() {
  const envPath = resolve(process.cwd(), "web/.env.local");
  if (!existsSync(envPath)) return;
  const lines = readFileSync(envPath, "utf-8").split("\n");
  for (const line of lines) {
    const match = /^([A-Z_]+)=(.+)$/.exec(line.trim());
    if (match) process.env[match[1]] ??= match[2].replace(/^["']|["']$/g, "");
  }
}

loadEnv();

const SUPABASE_URL = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const SERVICE_KEY  = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";

if (!SUPABASE_URL || !SERVICE_KEY) {
  console.error("ERROR: SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY son requeridas.");
  process.exit(1);
}

const admin = createClient(SUPABASE_URL, SERVICE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const CSV_PATH = resolve(process.cwd(), "datos-privados/aerolineas_por_aeropuerto.csv");

async function main() {
  if (!existsSync(CSV_PATH)) {
    console.error(`ERROR: No se encontró el archivo ${CSV_PATH}`);
    console.error("       Este archivo contiene datos reales y no debe estar en el repo.");
    process.exit(1);
  }

  const csv    = readFileSync(CSV_PATH, "utf-8");
  const lines  = csv.trim().split("\n");
  const header = lines[0].split(",").map((h) => h.trim().toLowerCase());

  // Índices de columnas
  const col = (name: string) => {
    const i = header.indexOf(name);
    if (i === -1) throw new Error(`Columna '${name}' no encontrada en el CSV.`);
    return i;
  };

  const idxAptIata = col("iata_aeropuerto");
  const idxAptIcao = header.indexOf("icao_aeropuerto");
  const idxAptName = col("nombre_aeropuerto");
  const idxCity    = header.indexOf("ciudad");
  const idxCountry = header.indexOf("pais");
  const idxAlIata  = col("iata_aerolinea");
  const idxAlIcao  = header.indexOf("icao_aerolinea");
  const idxAlName  = col("nombre_aerolinea");

  type AirportRow = { iata_code: string; icao_code?: string; name: string; city?: string; country_code?: string };
  type AirlineRow = { iata_code: string; icao_code?: string; name: string };

  const airports  = new Map<string, AirportRow>();
  const airlines  = new Map<string, AirlineRow>();
  const relations: Array<{ apt_iata: string; al_iata: string }> = [];

  for (let i = 1; i < lines.length; i++) {
    const cols     = lines[i].split(",").map((c) => c.trim());
    const aptIata  = cols[idxAptIata]?.toUpperCase();
    const aptName  = cols[idxAptName];
    const alIata   = cols[idxAlIata]?.toUpperCase();
    const alName   = cols[idxAlName];

    if (!aptIata || aptIata.length < 2) continue;
    if (!airports.has(aptIata)) {
      airports.set(aptIata, {
        iata_code:    aptIata,
        icao_code:    idxAptIcao >= 0 ? cols[idxAptIcao]?.toUpperCase() || undefined : undefined,
        name:         aptName || aptIata,
        city:         idxCity >= 0 ? cols[idxCity] || undefined : undefined,
        country_code: idxCountry >= 0 ? cols[idxCountry]?.toUpperCase().slice(0, 2) || undefined : undefined,
      });
    }

    if (alIata && alIata.length >= 2) {
      if (!airlines.has(alIata)) {
        airlines.set(alIata, {
          iata_code: alIata,
          icao_code: idxAlIcao >= 0 ? cols[idxAlIcao]?.toUpperCase() || undefined : undefined,
          name:      alName || alIata,
        });
      }
      relations.push({ apt_iata: aptIata, al_iata: alIata });
    }
  }

  console.log(`Procesando ${airports.size} aeropuertos, ${airlines.size} aerolíneas...`);

  // Insertar aeropuertos
  const airportData = Array.from(airports.values());
  const { error: aptErr } = await admin
    .from("airports")
    .upsert(airportData, { onConflict: "iata_code", ignoreDuplicates: true });
  if (aptErr) throw new Error(`Error inserting airports: ${aptErr.message}`);
  console.log(`✓ ${airportData.length} aeropuertos procesados.`);

  // Insertar aerolíneas
  const airlineData = Array.from(airlines.values());
  const { error: alErr } = await admin
    .from("airlines")
    .upsert(airlineData, { onConflict: "iata_code", ignoreDuplicates: true });
  if (alErr) throw new Error(`Error inserting airlines: ${alErr.message}`);
  console.log(`✓ ${airlineData.length} aerolíneas procesadas.`);

  // Cargar IDs para las relaciones
  const { data: aptRows } = await admin.from("airports").select("id, iata_code");
  const { data: alRows }  = await admin.from("airlines").select("id, iata_code");

  if (!aptRows || !alRows) throw new Error("No se pudieron cargar los IDs insertados.");

  const aptMap = new Map(aptRows.map((r: { id: string; iata_code: string }) => [r.iata_code, r.id]));
  const alMap  = new Map(alRows.map((r: { id: string; iata_code: string }) => [r.iata_code, r.id]));

  const relData = relations
    .map(({ apt_iata, al_iata }) => ({
      airport_id: aptMap.get(apt_iata),
      airline_id: alMap.get(al_iata),
    }))
    .filter((r): r is { airport_id: string; airline_id: string } =>
      r.airport_id != null && r.airline_id != null
    );

  if (relData.length > 0) {
    const { error: relErr } = await admin
      .from("airline_airports")
      .upsert(relData, { onConflict: "airline_id,airport_id", ignoreDuplicates: true });
    if (relErr) throw new Error(`Error inserting airline_airports: ${relErr.message}`);
    console.log(`✓ ${relData.length} relaciones aerolínea-aeropuerto procesadas.`);
  }

  console.log("✅ Seed global M3 completado.");
}

main().catch((err) => {
  console.error("ERROR:", err.message);
  process.exit(1);
});
