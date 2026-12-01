-- 0052_airlines_airports.sql
-- M3: Catálogo global de aerolíneas y aeropuertos (plataforma).
-- Sin tenant_id — legibles por autenticados, mutaciones solo desde service_role.
-- airline_handlers: contactos privados por empresa (tenant_id, datos personales).
--
-- Tablas:
--   1. airlines           — catálogo global de aerolíneas (IATA/ICAO)
--   2. airports           — catálogo global de aeropuertos (IATA)
--   3. airline_airports   — qué aerolíneas operan en qué aeropuertos
--   4. airline_handlers   — handlers/contactos por empresa, aeropuerto y aerolínea

-- ══════════════════════════════════════════════════════════════════════════════
-- 1. airlines
-- ══════════════════════════════════════════════════════════════════════════════

CREATE TABLE public.airlines (
  id           uuid    PRIMARY KEY DEFAULT gen_random_uuid(),
  iata_code    char(2) UNIQUE,          -- código IATA de 2 letras (ej: AA, LA)
  icao_code    char(3) UNIQUE,          -- código ICAO de 3 letras (ej: AAL, LAN)
  name         text    NOT NULL,
  country_code char(2),
  active       boolean NOT NULL DEFAULT true,
  created_at   timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.airlines ENABLE ROW LEVEL SECURITY;

CREATE POLICY airlines_select ON public.airlines FOR SELECT TO authenticated USING (true);

REVOKE INSERT, UPDATE, DELETE ON public.airlines FROM authenticated, anon;

-- ══════════════════════════════════════════════════════════════════════════════
-- 2. airports
-- ══════════════════════════════════════════════════════════════════════════════

CREATE TABLE public.airports (
  id           uuid    PRIMARY KEY DEFAULT gen_random_uuid(),
  iata_code    char(3) UNIQUE NOT NULL,  -- código IATA de 3 letras (ej: SDQ, MIA)
  icao_code    char(4),                  -- código ICAO de 4 letras (ej: MDSD, KMIA)
  name         text    NOT NULL,
  city         text,
  country_code char(2),
  active       boolean NOT NULL DEFAULT true,
  created_at   timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.airports ENABLE ROW LEVEL SECURITY;

CREATE POLICY airports_select ON public.airports FOR SELECT TO authenticated USING (true);

REVOKE INSERT, UPDATE, DELETE ON public.airports FROM authenticated, anon;

-- ══════════════════════════════════════════════════════════════════════════════
-- 3. airline_airports — relación aerolínea ↔ aeropuerto
-- ══════════════════════════════════════════════════════════════════════════════

CREATE TABLE public.airline_airports (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  airline_id  uuid NOT NULL REFERENCES public.airlines(id)  ON DELETE CASCADE,
  airport_id  uuid NOT NULL REFERENCES public.airports(id)  ON DELETE CASCADE,
  UNIQUE (airline_id, airport_id)
);

ALTER TABLE public.airline_airports ENABLE ROW LEVEL SECURITY;

CREATE POLICY airline_airports_select ON public.airline_airports FOR SELECT TO authenticated USING (true);

REVOKE INSERT, UPDATE, DELETE ON public.airline_airports FROM authenticated, anon;

-- ══════════════════════════════════════════════════════════════════════════════
-- 4. airline_handlers — contactos privados por empresa (datos personales de terceros)
--    Solo los miembros de la empresa los ven; nunca el portal del cliente.
-- ══════════════════════════════════════════════════════════════════════════════

CREATE TABLE public.airline_handlers (
  id              uuid    PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid    NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  airport_id      uuid    NOT NULL REFERENCES public.airports(id),
  airline_id      uuid    REFERENCES public.airlines(id),  -- NULL = handler general del aeropuerto
  company_name    text    NOT NULL,
  contact_name    text,
  contact_email   text,
  contact_phone   text,
  notes           text,
  active          boolean NOT NULL DEFAULT true,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX ah_tenant_airport_idx ON public.airline_handlers (tenant_id, airport_id);
CREATE INDEX ah_tenant_airline_idx ON public.airline_handlers (tenant_id, airline_id)
  WHERE airline_id IS NOT NULL;

CREATE TRIGGER ah_audit
  AFTER INSERT OR UPDATE OR DELETE ON public.airline_handlers
  FOR EACH ROW EXECUTE FUNCTION private.log_change();

CREATE TRIGGER ah_updated
  BEFORE UPDATE ON public.airline_handlers
  FOR EACH ROW EXECUTE FUNCTION private.touch_updated_at();

CREATE TRIGGER ah_lock_tid
  BEFORE UPDATE ON public.airline_handlers
  FOR EACH ROW EXECUTE FUNCTION private.lock_tenant_id();

ALTER TABLE public.airline_handlers ENABLE ROW LEVEL SECURITY;

-- Solo miembros del staff ven los handlers (nunca customer)
CREATE POLICY ah_sel ON public.airline_handlers FOR SELECT TO authenticated
  USING (private.is_member(tenant_id));

CREATE POLICY ah_ins ON public.airline_handlers FOR INSERT TO authenticated
  WITH CHECK (private.has_role(tenant_id,
    ARRAY['owner','admin','manager']::public.tenant_role[]));

CREATE POLICY ah_upd ON public.airline_handlers FOR UPDATE TO authenticated
  USING  (private.has_role(tenant_id,
    ARRAY['owner','admin','manager']::public.tenant_role[]))
  WITH CHECK (private.is_member(tenant_id));

CREATE POLICY ah_del ON public.airline_handlers FOR DELETE TO authenticated
  USING (private.has_role(tenant_id,
    ARRAY['owner','admin']::public.tenant_role[]));

REVOKE ALL ON TABLE public.airline_handlers FROM anon;

-- ══════════════════════════════════════════════════════════════════════════════
-- Seed: aerolíneas y aeropuertos frecuentes en operaciones DO/MIA
-- (datos de dominio público — IATA es el estándar de la industria)
-- El script scripts/seed-m3-global.ts agrega el resto desde datos-privados/
-- ══════════════════════════════════════════════════════════════════════════════

INSERT INTO public.airports (iata_code, icao_code, name, city, country_code) VALUES
  ('SDQ', 'MDSD', 'Las Américas Internacional',           'Santo Domingo', 'DO'),
  ('POP', 'MDPP', 'Gregorio Luperón Internacional',       'Puerto Plata',  'DO'),
  ('STI', 'MDST', 'Cibao Internacional',                  'Santiago',      'DO'),
  ('MIA', 'KMIA', 'Miami Internacional',                  'Miami',         'US'),
  ('JFK', 'KJFK', 'John F. Kennedy Internacional',        'Nueva York',    'US'),
  ('ORD', 'KORD', 'O''Hare Internacional',                'Chicago',       'US'),
  ('IAD', 'KIAD', 'Washington Dulles Internacional',      'Washington DC', 'US'),
  ('BOG', 'SKBO', 'El Dorado Internacional',              'Bogotá',        'CO'),
  ('PTY', 'MPTO', 'Tocumen Internacional',                'Ciudad Panamá', 'PA'),
  ('GRU', 'SBGR', 'Guarulhos Internacional',              'São Paulo',     'BR'),
  ('MAD', 'LEMD', 'Adolfo Suárez Barajas',                'Madrid',        'ES'),
  ('AMS', 'EHAM', 'Amsterdam Schiphol',                   'Ámsterdam',     'NL'),
  ('FRA', 'EDDF', 'Frankfurt am Main',                    'Frankfurt',     'DE')
ON CONFLICT (iata_code) DO NOTHING;

INSERT INTO public.airlines (iata_code, icao_code, name, country_code) VALUES
  ('AA', 'AAL', 'American Airlines',   'US'),
  ('DL', 'DAL', 'Delta Air Lines',     'US'),
  ('UA', 'UAL', 'United Airlines',     'US'),
  ('CM', 'CMP', 'Copa Airlines',       'PA'),
  ('LA', 'LAN', 'LATAM Airlines',      'CL'),
  ('IB', 'IBE', 'Iberia',             'ES'),
  ('KL', 'KLM', 'KLM',               'NL'),
  ('LH', 'DLH', 'Lufthansa',          'DE'),
  ('AV', 'AVA', 'Avianca',            'CO'),
  ('5J', 'CEB', 'Cebu Pacific',       'PH'),
  ('FX', 'FDX', 'FedEx Express',      'US'),
  ('5X', 'UPS', 'UPS Airlines',       'US')
ON CONFLICT (iata_code) DO NOTHING;
