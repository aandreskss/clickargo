# Auditoría Multiempresa — ClicKargo

> Generada: 2026-11-30  
> Alcance: web/src/, supabase/migrations/, supabase/tests/, scripts/  
> Propósito: identificar valores hardcodeados de Box To Go que bloquearían el lanzamiento a un segundo cliente.

---

## Resumen ejecutivo

El código está bien estructurado a nivel PLATAFORMA (catálogos globales sin tenant_id) y PAÍS (paquetes DO/US en field-packs.ts), pero tiene **tres regresiones de nivel EMPRESA** que se activan en el momento de crear cualquier empresa nueva:

1. **Almacenes Box To Go clonados automáticamente** — toda empresa recibe Rodemsa, Global Storage y Antillean.
2. **Prefijos Box To Go como defaults** — `get_entity_prefix()` retorna BXCT-, BXTGMI-, etc. si el tenant no configura los suyos.
3. **ADM Cloud hardcodeado en UI y TypeScript** — el nombre del ERP de Box To Go está en componentes, textos de pantalla y la enum `ErpProvider`.

Ninguno es un defecto de seguridad, pero los tres bloquean el alta de un segundo cliente sin modificar código o BD.

---

## Tabla de hallazgos

| # | Archivo:Línea | Valor encontrado | Nivel correcto | Criticidad | Cómo corregir |
|---|---|---|---|---|---|
| 1 | `supabase/migrations/0042_warehouse_seed.sql:17-19` | Siembra Rodemsa, Global Storage y Antillean (30 días / 0.50 USD/ft³) para **cada** tenant nuevo vía `admin_create_tenant` | EMPRESA | 🔴 CRÍTICO | Mover seed a `scripts/seed-tenant.ts`; dejar `admin_create_tenant` sin almacenes. Empresa nueva empieza sin almacenes y los crea en Ajustes. |
| 2 | `supabase/migrations/0025_prefix_config.sql:68-76` | `get_entity_prefix()` retorna 'BXCT-', 'BXTGMI-', etc. si el tenant no tiene `tenant_prefix_config` | EMPRESA | 🔴 CRÍTICO | Cambiar defaults a `''` (cadena vacía). Cuando el prefijo es vacío, el asistente de configuración inicial guía al owner a establecerlos. `next_number` acepta prefijo vacío. |
| 3 | `web/src/app/actions/shipments.ts:33-39` | `SERVICE_PREFIXES = { mar_import: "BXTGMI-", ... }` como fallback en TypeScript | EMPRESA | 🔴 CRÍTICO | Eliminar la constante. Si `get_entity_prefix()` retorna `''`, usar `''` y confiar en que el asistente ya obligó a configurarlos. |
| 4 | `web/src/app/actions/quotes.ts:123` | `?? "BXCT-"` como fallback inline | EMPRESA | 🔴 CRÍTICO | Mismo patrón: eliminar el fallback; `get_entity_prefix()` ya retornará `''`. |
| 5 | `web/src/app/t/[slug]/(app)/ajustes/integracion/page.tsx:46-94` | Sección entera titulada "ADM Cloud" con texto "sistema de facturación de Box To Go" | EMPRESA | 🟠 ALTA | Renombrar sección a "ERP / Sistema de facturación"; leer el nombre del proveedor de `integration_credentials.provider_name` de BD. Texto genérico sin mencionar ninguna empresa. |
| 6 | `web/src/app/t/[slug]/(app)/prefacturas/[id]/page.tsx:137,286` | Botón "Enviar a ADM Cloud" y campo "N° de factura ADM Cloud" | EMPRESA | 🟠 ALTA | Leer el nombre del ERP desde la configuración del tenant. Si no hay ERP configurado, mostrar "Enviar a ERP" o solo "Descargar". |
| 7 | `web/src/lib/erp/index.ts:7` | `type ErpProvider = "csv" \| "json" \| "adm_cloud" \| "none"` | EMPRESA | 🟠 ALTA | Mantener la enum como registro de adaptadores disponibles en esta instalación del servidor; agregar campo `provider_name text` en `integration_credentials` para el nombre visible al usuario. La enum es "qué adaptadores soporta el servidor", no "qué ERP tiene el tenant". |
| 8 | `web/src/lib/env.ts:25` | `ERP_PROVIDER: z.enum(["adm_cloud", ...]).default("none")` como env global | EMPRESA | 🟠 ALTA | La env es correcta como "adaptadores instalados en este servidor"; lo que cambia por tenant es qué proveedor eligió. Renombrar a `ERP_ADAPTERS` o documentar que es lista de adaptadores disponibles, no el elegido por el tenant. |
| 9 | `web/src/app/api/reportes/[report]/route.ts:124` | `wb.creator = "ClicKargo Box To Go"` en metadata del XLSX | EMPRESA | 🟡 MEDIA | Cambiar a `"ClicKargo · " + tenant.name`. El tenant name ya está disponible en la ruta (tenantFromHost). |
| 10 | `web/src/app/t/[slug]/(app)/ajustes/integracion/page.tsx:51` | Texto visible: "sistema de facturación de Box To Go" | EMPRESA | 🟡 MEDIA | Corregido al resolver hallazgo #5. |
| 11 | `web/src/app/t/[slug]/(app)/ajustes/plantillas/page.tsx:106` | `placeholder="Ej: Box To Go · RNC 123456789"` | EMPRESA | 🟡 BAJA | Cambiar a `placeholder="Ej: Mi Empresa · RNC 123456789"`. |
| 12 | `web/src/lib/erp/json-exporter.ts:9` | Comentario "columnas que operaciones necesita para ADM Cloud" | — | ✅ OK-COMENTARIO | Comentario interno; no visible al usuario. Actualizar cuando se generalice. |
| 13 | `web/src/lib/erp/adm-cloud-exporter.ts:5` | Comentario "Pendiente de confirmar con Box To Go" | — | ✅ OK-COMENTARIO | Documentación interna correcta. |
| 14 | `supabase/migrations/0042_warehouse_seed.sql:2-5` | Comentario cabecera: "Siembra los almacenes predeterminados de Box To Go" | — | ✅ OK-COMENTARIO | La migración quedará como histórico; el seed se moverá a scripts/. |
| 15 | `supabase/migrations/0030_warehouses_catalog.sql:15-16,36,38` | Comentarios usando "Rodemsa/Antillean" como ejemplos de unidades de cobro | — | ✅ OK-COMENTARIO | Son ejemplos pedagógicos, no código. Dejar o generalizar. |
| 16 | `supabase/migrations/0046_perf_fk_indexes.sql:70` | Comentario "(Rodemsa, Antillean, etc.)" | — | ✅ OK-COMENTARIO | Comentario de índice. Dejar. |
| 17 | `supabase/tests/20_cierre3.sql:208-245` | Tests T13/T14 verifican Rodemsa, Global Storage y Antillean | — | ✅ OK-EN-TEST | Son tests del seeding de Box To Go, válidos en su contexto. Deberán actualizarse en M1 para verificar que un **tenant nuevo** NO recibe estos almacenes. |
| 18 | `web/src/proxy.ts:10` | Comentario "(boxtogo.dominio.com)" | — | ✅ OK-COMENTARIO | Documentación de código. |
| 19 | `web/src/lib/tenant-url.ts:7-8` | Comentario "boxtogo.clickargo.com" | — | ✅ OK-COMENTARIO | Documentación de código. |
| 20 | `web/src/lib/quote-math.ts:1` | `ITBIS_RATE = 0.18` | PAÍS | ✅ OK | Tasa fija del país DO. Correcto; migrar a `country_packs/do.ts` en M1. |
| 21 | `supabase/migrations/0036_security_views.sql:30,33` | `0.18` en vistas `quote_totals` / `shipment_margin` | PAÍS | ✅ OK-MVP | Fijo para RD hoy. Cuando haya cliente de otro país, leer tasa de `country_settings`. |
| 22 | `web/e2e/smoke.spec.ts:10` | `E2E_TENANT_SLUG ?? "boxtogo"` | — | ✅ OK-EN-TEST | Fixture de E2E, correcto. |
| 23 | `web/e2e/06-storage.spec.ts:3,90,188` | Test "Almacenaje Antillean con 30 días libres" | — | ✅ OK-EN-TEST | Test específico del cliente, en e2e. Correcto. |
| 24 | `web/src/app/globals.css` | Colores `#283F88`, `#97BF27`, `#121C44`, `#C8F850` como tokens CSS | EMPRESA | ✅ OK-MVP | Están en variables CSS semánticas (`--color-primary`, etc.), no sueltos. Para tema visual por tenant se necesitará inyección dinámica de CSS; fuera del alcance de M1. |
| 25 | `web/src/lib/schemas/account.schema.ts:18-19` | `credit_days: [0, 15, 21, 30]` hardcodeado | PAÍS/EMPRESA | ✅ OK-MVP | Estándar en RD. Mover a `country_packs/do.ts` si un país usa diferentes plazos. |

---

## Estado del flujo "crear empresa nueva"

Cuando el superadmin ejecuta `admin_create_tenant(slug, name, country, owner_email)`:

| Paso | Estado | Detalle |
|---|---|---|
| Crear fila en `tenants` | ✅ OK | Slug, nombre, país, timezone, locale |
| Crear owner en `auth.users` + membresía | ✅ OK | — |
| Sembrar etapas (`seed_stage_definitions_internal`) | ✅ OK | Etapas genéricas de embarque |
| Sembrar almacenes (`seed_default_warehouses_internal`) | ❌ INCORRECTO | Siembra Rodemsa/Global Storage/Antillean — datos de Box To Go |
| Configurar prefijos | ❌ FALTANTE | No hay filas en `tenant_prefix_config`; el tenant hereda silenciosamente BXCT-, BXTGMI-, etc. |
| Asistente de configuración inicial | ❌ FALTANTE | La empresa nueva llega a Inicio sin saber qué falta. Ajustes está vacío. |
| Integración ERP | ❌ FALTANTE | No hay selección de ERP ni credenciales. `erp_no_configurado` si intenta exportar. |
| Logo y branding | ❌ FALTANTE | No hay guía para subirlo. Aparece "Box" en la sidebar. |

**Resultado actual:** una empresa nueva recibe los almacenes de Box To Go, usa sus prefijos silenciosamente, y no tiene ninguna guía de qué configurar para poder operar.

---

## Lo que está bien y no debe tocarse

- **Catálogos globales** (`charge_types`, `ports`, `incoterms`, `container_types`, `service_types`): sin tenant_id, compartidos por todos. ✅
- **Paquete de país DO** (`field-packs.ts`): campos aduanales, tipos de ID, ITBIS — correctos y por país. ✅
- **RLS y aislamiento de datos**: ningún tenant ve datos de otro. Verificado en tests T1–T23. ✅
- **Patrón `ErpExporter`**: la interfaz y el factory son correctos; solo el nombre "adm_cloud" necesita ser tratado como adaptador del servidor, no como ERP del tenant. ✅
- **Función `tenant_prefix_config` + `get_entity_prefix()`**: la tabla existe y la función la consulta primero; solo el fallback en código y en SQL usa prefijos Box To Go. ✅

---

## Plan propuesto para PASO 2 (requiere aprobación)

### 2.1 — Separar seed de Box To Go del bootstrap global
- Eliminar la llamada a `seed_default_warehouses_internal` de `admin_create_tenant`.
- La función queda disponible pero solo la llama `scripts/seed-tenant.ts` para Box To Go.
- Migración nueva: `0047_remove_warehouse_seed_from_bootstrap.sql` (actualiza `admin_create_tenant`).
- Tests T13/T14 de `20_cierre3.sql` se mueven a un fixture de Box To Go.

### 2.2 — Prefijos neutros por defecto
- `get_entity_prefix()` retorna `''` cuando no hay fila en `tenant_prefix_config`.
- Eliminar `SERVICE_PREFIXES` de `actions/shipments.ts` y el fallback `"BXCT-"` de `actions/quotes.ts`.
- Migración nueva: `0048_neutral_prefix_defaults.sql`.
- UI de Ajustes > Numeración muestra aviso cuando hay prefijos vacíos.

### 2.3 — ERP genérico en UI
- `ajustes/integracion`: sección "Sistema ERP" sin mencionar "ADM Cloud" ni "Box To Go".
- `prefacturas/[id]`: botón "Enviar a ERP" / campo "N° de factura en ERP".
- `wb.creator` en XLSX: `"ClicKargo · " + tenant.name`.
- `ajustes/plantillas`: placeholder genérico.

### 2.4 — Asistente de configuración inicial (5 pasos)
- Detectar en Inicio qué le falta a la empresa nueva: prefijos, categorías/ERP, logo, equipo.
- Banner "Completa la configuración" con enlace directo a cada paso faltante.
- Marcar como completo al guardar cada sección.

### 2.5 — Paquete de país `src/lib/country-packs/do.ts`
- Mover `ITBIS_RATE = 0.18`, lista de `credit_days`, tipos de ID fiscal a `country-packs/do.ts`.
- Las vistas SQL seguirán con 0.18 hardcodeado hasta que haya cliente de otro país (fuera de M1).

### 2.6 — Script `scripts/seed-tenant.ts`
- Leer un archivo `datos-privados/<slug>.json` (en `.gitignore`) con almacenes, prefijos y config ERP.
- Aplicar vía Supabase admin client. Nunca correr en CI.
- Documentar en `docs/OPERACION.md` cómo usarlo para onboarding de un nuevo cliente.

---

*Hallazgos de seguridad: ninguno. Todos los defectos son de configuración de producto, no de aislamiento de datos.*
