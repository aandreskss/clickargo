# DIAGNÓSTICO — CIERRE 1: Sincronización de base de datos

Fecha: 2026-11-28  
Proyecto Supabase: `vzyqoduuxgmyuilcposg` (logistica-saas, production)  
URL: `clickargo.vercel.app/t/boxtogo` (path-based, Vercel Hobby)

---

## 1. Estado del historial de migraciones

### Locales vs. remotas

| Archivo local | Registrada en remoto | Notas |
|---------------|----------------------|-------|
| 0001–0020 | ✅ Registradas | Aplicadas vía Supabase CLI |
| 0021 | ❌ Sin registro | storage_stays + storage_stay_costs |
| 0022_portal_enum | ❌ Sin registro | ALTER TYPE tenant_role ADD VALUE 'customer' |
| 0022_portal_role | ❌ Sin registro | Portal roles, list_team_members redefinida |
| 0023 | ❌ Sin registro | portal_invitations, tracking_links, notification_* |
| 0024–0034 | ❌ Sin registro | Fases AJ1, I, J y K completas |

**Resultado:** 15 archivos de migración (0021–0034, con dos 0022) están en el repo pero no en el historial remoto.

### Objetos que el usuario reporta como existentes en remoto sin registro

Estos objetos existen físicamente en la BD pero sin entrada en `supabase_migrations`:

| Objeto | Tipo | Migración local que lo define | Veredito |
|--------|------|-------------------------------|---------|
| `storage_stays` | tabla | 0021 | Aplicada manualmente vía SQL Editor |
| `storage_stay_costs` | tabla | 0021 | Aplicada manualmente vía SQL Editor |
| `portal_invitations` | tabla | 0023 | Aplicada manualmente vía SQL Editor |
| `tracking_links` | tabla | 0023 | Aplicada manualmente vía SQL Editor |
| `notification_preferences` | tabla | 0023 | Aplicada manualmente vía SQL Editor |
| `notification_queue` | tabla | 0023 | Aplicada manualmente vía SQL Editor |
| `shipment_margin` | vista | **0018 ✅ aplicada** | Debe existir; si no, fue borrada manualmente |

---

## 2. Objetos que usa el código pero que NO existen en producción

Resultado del escaneo completo de `web/src/**/*.ts(x)` cruzado con el historial de migraciones:

### CRÍTICOS — Causan 500 en cada página que los toca

| Objeto | Tipo | Migración | Páginas afectadas |
|--------|------|-----------|-------------------|
| `tenant_prefix_config` | tabla | 0025 | get_entity_prefix (acciones de cotizaciones y embarques) |
| `get_entity_prefix` | RPC | 0025 | `actions/quotes.ts`, `actions/shipments.ts` → crear doc falla |
| `report_rentabilidad` | vista | 0032 | `/reportes/rentabilidad` |
| `report_embudo` | vista | 0032 | `/reportes/embudo-cotizaciones` |
| `report_puntualidad` | vista | 0032 | `/reportes/puntualidad` |
| `report_embarques_por_mes` | vista | 0032 | `/reportes/embarques-por-etapa` |
| `log_report_export` | RPC | 0032 | `api/reportes/[report]` |
| `import_batches` | tabla | 0033 | `/ajustes/importar` y toda la API de importación |
| `import_rows` | tabla | 0033 | Ídem |
| `revert_import_batch` | RPC | 0033 | `actions/import.ts` |
| `log_import_event` | RPC | 0033 | `actions/import.ts` |
| `warehouses` | tabla | 0030 | `actions/storage.ts`, almacenaje |

### ALTOS — Columnas faltantes en tablas existentes

| Columna | Tabla | Migración | Efecto |
|---------|-------|-----------|--------|
| `service_type` | shipments | 0024 | Formulario de embarque: 500 al guardar/leer |
| `customs_managed`, `customs_user_id` | shipments | 0027 | Formulario de embarque: 500 |
| `declaracion_num`, `igra_num`, `booking_date`, etc. (9+5 cols) | shipments | 0028 | Formulario de embarque: 500 |
| `credit_days`, `tax_id_type`, `tax_id` | accounts | 0026 | Formulario de clientes: 500 |
| `billing_unit`, `qty` | storage_stays | 0030 | storage_stays existe físicamente pero le faltan estas columnas → `actions/storage.ts` falla |
| `number_legacy` | pre_invoices | 0031 | `create_pre_invoice` falla si es distinto a lo esperado |
| `itbis_aplica` | charge_types | 0029 | Renombrado de `taxable_default`; formulario de cargos falla |
| `external_source`, `external_id` | accounts, quotes, shipments | 0033 | No bloquean SELECT pero INSERT de importación falla |

### MEDIOS — Objetos que pueden existir físicamente pero con esquema desactualizado

| Objeto | Notas |
|--------|-------|
| `list_team_members` RPC | Versión 0012 está en prod (funciona); 0022_portal_role añade exclusión de customer y posibles cambios |
| `account_contacts` tabla | 0026; código la usa en `/clientes/[id]` |
| `master_containers` tabla | Debe existir (0017 aplicada) |
| Valor `'customer'` en `tenant_role` enum | 0022_portal_enum no aplicada → el enum no tiene 'customer' |
| Valores `'aduana'`, `'transporte'` en `shipment_service_type` enum | 0024 no aplicada |

---

## 3. Causa del error en /t/[slug]/ajustes y /ajustes/equipo (digest 353273306)

### Causa raíz — `tenantFromHost()` retorna `null` en path-based routing

`web/src/lib/tenant.ts` deriva el tenant **solo desde el subdominio**:
```ts
const hostname = host.split(":")[0].toLowerCase();
if (!hostname.endsWith(`.${ROOT}`)) return null;  // ← FALLA aquí
```

En `clickargo.vercel.app/t/boxtogo`, el host es `clickargo.vercel.app`, que **no es subdominio** de ROOT → la función retorna `null`.

Todas las páginas que llaman `tenantFromHost()` luego intentan `tenant.id` sobre `null`:
```ts
const tenant = await tenantFromHost();         // → null
// ...
.eq("id", tenant.id)                           // → TypeError: Cannot read 'id' of null
```

Esto lanza una excepción no capturada en el Server Component. Next.js la atrapa con el error boundary y genera el hash **353273306**.

### Páginas directamente afectadas (todas usan tenantFromHost())

| Ruta | Llama tenantFromHost() | Resultado |
|------|------------------------|-----------|
| `/t/boxtogo/ajustes/empresa` | ✅ sí | 500 — TypeError |
| `/t/boxtogo/ajustes/equipo` | ✅ sí | 500 — TypeError |
| `/t/boxtogo/ajustes/numeracion` | ✅ sí | 500 — TypeError |
| `/t/boxtogo/ajustes/notificaciones` | ✅ sí | 500 — TypeError |
| `/t/boxtogo/ajustes/importar` | ✅ sí | 500 — TypeError |
| `/t/boxtogo/clientes/*` (acciones) | ✅ sí (actions) | 500 en Submit |
| Todas las Server Actions | ✅ sí | 500 en Submit |

**El layout `(app)/layout.tsx` NO usa `tenantFromHost()` — usa `params` → por eso el layout se renderiza correctamente pero el contenido de la página explota.**

### Causa secundaria — Tab hrefs sin prefijo de tenant

Los tabs en las páginas de Ajustes usan rutas absolutas sin `/t/${slug}/`:
```ts
{ href: "/ajustes/empresa" },   // ← debería ser /t/${slug}/ajustes/empresa
{ href: "/ajustes/equipo"  },   // ← debería ser /t/${slug}/ajustes/equipo
```
Cuando el usuario hace clic en un tab, Next.js navega a `/ajustes/equipo`. El proxy.ts no puede detectar el slug (no hay subdominio ni prefijo `/t/`), y redirige al login. Esto explica por qué los logs de Vercel muestran el error en `/ajustes/equipo` (sin el prefijo `/t/boxtogo/`).

---

## 4. Por qué boxtogo tiene `stage_definitions` vacía

**Función:** `seed_stage_definitions(_tenant)` — creada en 0016 (aplicada ✅).  
**Cuándo se llama:**
- En `supabase/seed.sql` (datos de demo): sí, pero ese seed **nunca se ejecutó en producción**.
- En `admin_create_tenant()` (0005): **NO** — la función no incluye llamada a `seed_stage_definitions`.

**Flujo al crear boxtogo:**
1. Admin llamó `admin_create_tenant('boxtogo', 'Box To Go', 'DO', 'owner@boxtogo.com')`
2. Se creó el tenant, la invitación, el primer usuario — pero **stage_definitions** quedó vacía.
3. No hay trigger ni migración que lo autocomplete.

**Verificación SQL:**
```sql
SELECT COUNT(*) FROM public.stage_definitions WHERE tenant_id = (SELECT id FROM tenants WHERE slug = 'boxtogo');
-- Esperado: 0
```

---

## 5. Problema de los dos archivos `0022`

Los archivos `0022_portal_enum.sql` y `0022_portal_role.sql` tienen el mismo prefijo numérico. El CLI los reporta ambos como versión `"0022"`:
```json
{"local":"0022","remote":"","time":"0022"},
{"local":"0022","remote":"","time":"0022"},
```

Al ejecutar `supabase db push`, ambos se intentarán aplicar en orden alfabético (enum antes que role, que es el orden correcto). Sin embargo, al registrar en `supabase_migrations`, puede haber conflicto si el sistema usa el prefijo como clave única. **Esto debe renombrarse antes de aplicar.**

Solución: renombrar `0022_portal_role.sql` → `0022b_portal_role.sql` (o usar un sufijo que preserve el orden).

---

## 6. Problema C1 — `charge_types`: instalación limpia falla

La migración `0014_charge_types.sql` crea `charge_types` per-tenant (uuid PK, tenant_id NOT NULL).  
La migración `0018_charges.sql` recrea `charge_types` global (text PK, sin tenant_id) **sin DROP TABLE previo**.

En producción: 0018 se aplicó (posiblemente con intervención manual para eliminar la tabla anterior).  
En instalación limpia (`supabase db reset`): 0018 fallará con `ERROR 42P07: relation "charge_types" already exists`.

Además, la función `seed_default_charge_types()` creada en 0014 inserta con columna `tenant_id` que ya no existe en la tabla global — función huérfana.

**Consecuencia:** El criterio de aceptación "supabase db reset levanta el esquema completo desde cero" NO SE CUMPLE hoy.

---

## 7. Inventario completo de objetos usados por el código

### Tablas (`.from()`)

| Tabla | Migración | ¿Existe en prod? |
|-------|-----------|-----------------|
| accounts | 0001 | ✅ |
| charge_types | 0018 (global) | ✅ |
| container_types | 0013 | ✅ |
| document_templates | 0020 | ✅ |
| documents | 0020 | ✅ |
| exchange_rates | 0018 | ✅ |
| import_batches | 0033 | ❌ Falta |
| import_rows | 0033 | ❌ Falta |
| incoterms | 0013 | ✅ |
| integration_credentials | 0010 | ✅ |
| master_containers | 0017 | ✅ |
| masters | 0017 | ✅ |
| memberships | 0001 | ✅ |
| notification_preferences | 0023 | ⚠️ Existe físicamente (manual) |
| notification_queue | 0023 | ⚠️ Existe físicamente (manual) |
| outbound_emails | 0020 | ✅ |
| portal_invitations | 0023 | ⚠️ Existe físicamente (manual) |
| ports | 0013 | ✅ |
| pre_invoice_lines | 0019 | ✅ |
| pre_invoices | 0019 | ✅ |
| profiles | 0001 | ✅ |
| quote_line_costs | 0011 | ✅ |
| quote_lines | 0011 | ✅ |
| quotes | 0011 | ✅ |
| report_embarques_por_mes | 0032 | ❌ Falta |
| report_embudo | 0032 | ❌ Falta |
| report_puntualidad | 0032 | ❌ Falta |
| report_rentabilidad | 0032 | ❌ Falta |
| shipment_charge_costs | 0018 | ✅ |
| shipment_charges | 0018 | ✅ |
| shipment_containers | 0016 | ✅ |
| shipment_documents | 0020 | ✅ |
| shipment_events | 0016 | ✅ |
| shipment_margin | 0018 | ✅ (si no fue borrada) |
| shipments | 0016 | ✅ (faltan columnas de 0024–0028) |
| storage_stay_costs | 0021 | ⚠️ Existe físicamente (manual) |
| storage_stays | 0021 | ⚠️ Existe físicamente (manual; faltan cols. 0030) |
| tenant_invites | 0001 | ✅ |
| tenants | 0001 | ✅ |
| tracking_events | 0017 | ✅ |
| tracking_links | 0023 | ⚠️ Existe físicamente (manual) |
| warehouses | 0030 | ❌ Falta |

### RPCs (`.rpc()`)

| RPC | Migración | ¿Existe en prod? |
|-----|-----------|-----------------|
| accept_tracking_suggestion | 0017 | ✅ |
| admin_create_tenant | 0005 | ✅ |
| convert_quote_to_shipment | 0016 | ✅ |
| create_pre_invoice | 0019 | ✅ (esquema 0031 no aplicado) |
| dismiss_tracking_suggestion | 0017 | ✅ |
| get_entity_prefix | 0025 | ❌ Falta |
| get_tracking_shipment | 0023 | ⚠️ Puede existir (manual) |
| link_shipment_to_master | 0017 | ✅ |
| list_team_members | 0012 (v1) | ✅ (versión sin exclusión customer) |
| log_import_event | 0033 | ❌ Falta |
| log_report_export | 0032 | ❌ Falta |
| next_number | 0016 | ✅ |
| refresh_master_suggestion | 0017 | ✅ |
| revert_import_batch | 0033 | ❌ Falta |
| search_accounts | 0007 | ✅ |
| search_masters | 0017 | ✅ |
| search_quotes | 0011 | ✅ |
| search_shipments | 0016 | ✅ |
| tenant_by_slug | 0015 | ✅ |
| unlink_shipment_from_master | 0017 | ✅ |
| update_master_schedule | 0017 | ✅ |
| upsert_tracking_event | 0017 | ✅ |
| void_pre_invoice | 0019 | ✅ |

### Storage buckets

| Bucket | Estado |
|--------|--------|
| `documents` | ⚠️ Debe verificarse en Supabase Storage; las políticas de bucket se crean manualmente |

---

## 8. Tabla resumen de problemas

| ID | Tabla/Área | Problema | Gravedad | Solución propuesta |
|----|-----------|----------|----------|--------------------|
| **P1** | `tenantFromHost()` / todas las páginas | Retorna null en path-based routing → 500 en TODA página que lo llame | 🔴 CRÍTICA | Leer slug del header `x-forwarded-host` o inyectar `x-tenant-slug` en proxy.ts; actualizar tenant.ts |
| **P2** | Tab hrefs (Ajustes y todas las sub-páginas) | Hrefs usan `/ajustes/...` sin `/t/${slug}/` → navegación rota en Vercel Hobby | 🔴 CRÍTICA | Recibir `slug` como param y construir hrefs con `/t/${slug}/...` |
| **P3** | Migración 0014 vs 0018 | `charge_types` creada dos veces; `supabase db reset` falla | 🔴 CRÍTICA | Agregar `DROP TABLE IF EXISTS charge_types CASCADE` al inicio de 0018; drop de función huérfana |
| **P4** | Migraciones 0021–0034 | 15 migraciones no registradas → 12+ objetos faltantes en prod | 🔴 CRÍTICA | `supabase migration repair --status applied` para 0021–0023 (si están); `supabase db push` para 0024–0034 |
| **P5** | Dos archivos `0022` | Mismo prefijo puede confundir el sistema de migración | 🟠 ALTA | Renombrar a `0022_portal_enum.sql` y `0022b_portal_role.sql` |
| **P6** | `stage_definitions` vacía | `admin_create_tenant()` no siembra etapas → boxtogo sin etapas, nuevas empresas sin etapas | 🟠 ALTA | Modificar `admin_create_tenant` para llamar `seed_stage_definitions`; correr manualmente para boxtogo |
| **P7** | Columnas faltantes en `shipments` | 0024/0027/0028 no aplicadas → formularios de embarque fallan al guardar/leer campos nuevos | 🟠 ALTA | Aplicar 0024–0028 |
| **P8** | `warehouses` faltante | 0030 no aplicada → acciones de almacenaje fallan | 🟠 ALTA | Aplicar 0030 |
| **P9** | `charge_types.itbis_aplica` | 0029 renombró columna; formularios de cargos usan nombre nuevo | 🟠 ALTA | Aplicar 0029 |
| **P10** | Vistas de reportes faltantes | 0032 no aplicada → 4 páginas de reportes dan 500 | 🟠 ALTA | Aplicar 0032 |
| **P11** | Tablas de importación faltantes | 0033 no aplicada → importador completo roto | 🟠 ALTA | Aplicar 0033 |
| **P12** | `get_entity_prefix` RPC faltante | 0025 no aplicada → crear cotización/embarque falla | 🟠 ALTA | Aplicar 0025 |
| **P13** | `account_contacts` faltante | 0026 no aplicada → ficha de cliente rota | 🟡 MEDIA | Aplicar 0026 |
| **P14** | Enum values `'customer'`, `'aduana'`, `'transporte'` | 0022/0024 no aplicadas → comparaciones pueden fallar | 🟡 MEDIA | Aplicar 0022, 0024 |
| **P15** | `storage_stays.billing_unit/qty` | 0030 no aplicada; columnas faltan en tabla que existe físicamente | 🟠 ALTA | Aplicar 0030 (ALTER TABLE) |
| **P16** | Bucket `documents` en Storage | No hay verificación de que las políticas RLS del bucket existan | 🟡 MEDIA | Verificar en Supabase Storage; crear si falta |

---

## 9. Respuesta a preguntas específicas

### ¿Por qué faltan `masters`, `search_masters`?

No faltan. La migración 0017 (que los crea) **sí está aplicada**. Estos objetos existen en producción. Si se observa un error, es porque alguna **columna de shipments que masters usa** (agregada en 0024–0028) no existe todavía.

### ¿Cuáles objetos existen en remoto sin migración en el repo?

Ninguno — todos tienen migración correspondiente. Lo que ocurre es que 0021–0023 fueron aplicadas **manualmente** (vía SQL Editor) sin pasar por `supabase db push`, por lo que el historial `supabase_migrations` no las conoce. Las tablas existen físicamente pero necesitan `supabase migration repair --status applied` para sincronizar el historial.

### ¿Por qué el criterio "supabase db reset levanta todo" no se cumple hoy?

Dos razones:
1. **P3**: 0018 intenta `CREATE TABLE charge_types` que ya existe por 0014.
2. Las migraciones 0021–0034 no están marcadas como aplicadas; `db reset` las intentará aplicar todas (correcto), pero primero hay que resolver P3.

---

## 10. Prerequisitos antes de cualquier migración

Verificar manualmente en SQL Editor de Supabase que estos objetos existen físicamente (para decidir si se hace `repair` o `push`):

```sql
-- Tablas aplicadas manualmente (esperamos que existan)
SELECT table_name FROM information_schema.tables 
WHERE table_schema = 'public' 
  AND table_name IN ('storage_stays','storage_stay_costs','portal_invitations',
                     'tracking_links','notification_preferences','notification_queue')
ORDER BY table_name;

-- Columnas de storage_stays (esperamos billing_unit y qty de 0030)
SELECT column_name FROM information_schema.columns 
WHERE table_schema = 'public' AND table_name = 'storage_stays';

-- Valor 'customer' en el enum
SELECT enum_range(NULL::public.tenant_role);

-- Columnas de shipments (esperamos customs_managed de 0027, etc.)
SELECT column_name FROM information_schema.columns 
WHERE table_schema = 'public' AND table_name = 'shipments' ORDER BY column_name;

-- Funciones existentes
SELECT proname FROM pg_proc p JOIN pg_namespace n ON p.pronamespace = n.oid
WHERE n.nspname = 'public' 
  AND proname IN ('get_entity_prefix','log_report_export','log_import_event',
                  'revert_import_batch','get_tracking_shipment','seed_stage_definitions');
```

---

---

## 11. Implementación de correcciones (CIERRE 1)

Fecha de implementación: 2026-11-28

### Código corregido

| Archivo | Cambio | Problema resuelto |
|---------|--------|-------------------|
| `web/src/proxy.ts` | Inyecta header `x-tenant-slug` con el slug del path `/t/{slug}/` | P1 |
| `web/src/lib/tenant.ts` | Lee `x-tenant-slug` como fallback cuando no hay subdominio | P1 |
| `web/src/app/t/[slug]/(app)/ajustes/*/page.tsx` (8 páginas) | `ajustesTabs(slug)` con hrefs `/t/${slug}/ajustes/...`; params tipado | P2 |

### Migraciones creadas

| Archivo | Propósito | Problema resuelto |
|---------|-----------|-------------------|
| `supabase/migrations/0017z_drop_legacy_charge_types.sql` | Drop de charge_types per-tenant (0014) + función huérfana | P3 |
| `supabase/migrations/0022b_portal_role.sql` | Renombrado de 0022_portal_role.sql para evitar conflicto de prefijo | P5 |
| `supabase/migrations/0035_stage_seeding.sql` | `private.seed_stage_definitions_internal` + `admin_create_tenant` actualizado + backfill | P6 |

### Infraestructura de calidad creada

| Archivo | Propósito |
|---------|-----------|
| `web/src/app/t/[slug]/(app)/error.tsx` | Error boundary Next.js en español con digest |
| `web/src/lib/data/query.ts` | `requireData` y `handleQueryError` helpers con Sentry |
| `scripts/check-schema.mjs` | Verifica que todas las tablas/RPCs del código existan en migraciones |
| `web/e2e/smoke.spec.ts` | Prueba de humo Playwright: visita todas las rutas del menú |

### Pasos manuales pendientes (producción)

Ejecutar en Supabase SQL Editor o desde CLI:

```bash
# 1. Marcar migraciones que ya se aplicaron manualmente como "applied"
supabase migration repair --status applied 20XXXXXX_0021  # storage_stays
supabase migration repair --status applied 20XXXXXX_0022  # portal_enum (ver nota)
supabase migration repair --status applied 20XXXXXX_0022b # portal_role
supabase migration repair --status applied 20XXXXXX_0023  # tracking_links, etc.

# Nota: usar exactamente los timestamps que muestra: supabase migration list

# 2. Marcar 0017z como applied (ya está en prod desde aplicación manual de 0018)
supabase migration repair --status applied 20XXXXXX_0017z

# 3. Aplicar migraciones pendientes (0024-0035)
supabase db push

# 4. Verificar que boxtogo tiene etapas (0035 backfill lo hace automáticamente)
# SELECT COUNT(*) FROM stage_definitions WHERE tenant_id = (SELECT id FROM tenants WHERE slug='boxtogo');
```

### Verificación final local

```bash
npx tsc --noEmit   # → 0 errores
npm run test       # → 187 tests verdes
node scripts/check-schema.mjs  # → OK
```
