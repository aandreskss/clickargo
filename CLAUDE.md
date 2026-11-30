# Logística SaaS — contexto permanente

## Qué es
SaaS multi-tenant para agentes de carga (freight forwarders). Primer cliente: Box To Go (BOXTOGO RD,
logística y aduanas en República Dominicana). Después se licencia a otras navieras/agentes.
Referencia funcional: Linbis, pero más simple y 100% en español dominicano.
Alcance actual = SOLO lo que Box To Go usa hoy: cuentas, cotizaciones, embarques (mar import/export,
aire import), master/house, tracking por MBL, cargos y prefactura, documentos/PDF, almacenaje con
terceros, portal de seguimiento del cliente, reportes básicos.
FUERA de alcance (no construir ni dejar a medias): contabilidad, CxC/CxP, WMS, emisión de e-CF,
paquete de EE. UU. (ISF/AMS/AES), cobro de suscripciones, registro self-service de empresas.

## Stack (no cambiar sin pedir permiso)
Next.js 16 (App Router, Server Actions) + TypeScript estricto + Tailwind 4 + Supabase (Postgres, Auth,
Storage) + Vercel. PDF: @react-pdf/renderer. Correo: Resend. Errores: Sentry. Pruebas: Vitest + Playwright.
Rate limiting: @upstash/ratelimit + @upstash/redis. Anti-bot: Cloudflare Turnstile (stub listo en
src/lib/turnstile.ts, se activa con la variable de entorno).
IMPORTANTE: este Next.js tiene cambios incompatibles con lo que recuerdas. Antes de escribir código
lee la guía relevante en web/node_modules/next/dist/docs/. Ya sabemos: el archivo de middleware es
src/proxy.ts (Next.js 16 lo reconoce nativamente; NO crear middleware.ts — genera conflicto de build),
params y searchParams son Promise, cacheComponents está en false.

## Estructura
- supabase/migrations/NNNN_nombre.sql  ← única forma de cambiar la base de datos
- supabase/tests/*.sql                 ← pruebas de aislamiento RLS y seguridad de BD
- web/src/proxy.ts                     ← middleware: subdominio → /t/<slug>/…, CSP con nonce, check AAL2 (Next.js 16 lo reconoce como middleware; NO crear middleware.ts)
- web/src/app/t/[slug]/(app)/…       ← pantallas de cada empresa (tras login + membresía + MFA)
- web/src/app/t/[slug]/mfa-setup/     ← enrolamiento TOTP (fuera del grupo (app))
- web/src/app/t/[slug]/mfa-verify/    ← verificación TOTP (fuera del grupo (app))
- web/src/app/admin/…                 ← panel de superadmin (crear empresas)
- web/src/app/actions/…               ← Server Actions por módulo
- web/src/lib/env.ts                  ← valida variables de entorno al arrancar (server-only)
- web/src/lib/messages.ts             ← mapa de códigos de mensaje para URLs (?error=CODE)
- web/src/lib/rate-limit.ts           ← limitadores Upstash (server-only)
- web/src/lib/reserved-slugs.ts       ← lista canónica de subdominios reservados
- web/src/lib/permissions.ts          ← matriz roles/módulos/acciones, can(), ROLE_LABELS, ASSIGNABLE_ROLES
- web/src/lib/schemas/               ← esquemas Zod por módulo (team, settings, quotes…)
- web/src/lib/…                       ← lógica pura y testeable (sin React)
- web/src/components/ui.tsx           ← ÚNICA capa gráfica (ver "Diseño")
- web/src/components/port-select.tsx  ← autocomplete de puertos (client, recibe initialPorts del servidor)
- web/src/app/_design/page.tsx        ← galería de diseño (solo en development, retorna 404 en prod)
- scripts/check-bundle-secrets.mjs    ← busca secretos en el bundle (.next/static/chunks/)
- .github/workflows/ci.yml            ← CI: tsc, lint, test, audit, gitleaks, build, bundle-scan

## Multi-tenant: reglas que NUNCA se rompen
1. Toda tabla de negocio lleva tenant_id uuid not null references tenants(id) on delete cascade.
2. RLS activado en TODA tabla del esquema public, con políticas por membresía usando
   private.is_member(tenant_id) y private.has_role(tenant_id, roles[]). Nunca desactivar RLS.
3. tenant_id es inmutable (trigger private.lock_tenant_id) y se audita (trigger private.log_change).
4. Las funciones SECURITY DEFINER llevan set search_path = '' y validan membresía dentro.
5. Nunca usar la clave service_role en el navegador. Solo en código de servidor y solo si es
   imprescindible (webhooks); prefiere RPC con validación.
6. Los costos (lo que paga la empresa) viven en tablas separadas con política extra: solo
   memberships.can_see_costs = true. El portal del cliente jamás ve costos ni márgenes.
7. Cada tabla nueva trae su prueba de aislamiento entre empresas en supabase/tests/.
8. Archivos en Storage bajo /{tenant_id}/… con políticas por carpeta.
9. Los slugs reservados viven en public.reserved_slugs (migración 0005) y en src/lib/reserved-slugs.ts.
   Ambas fuentes deben estar sincronizadas.

## SEGURIDAD (prioridad máxima, por encima de cualquier otra)
- Si algo no se puede hacer de forma segura, NO se hace: avísame en lugar de simplificar la seguridad.
- Denegar por defecto, mínimo privilegio, nunca confiar en el cliente, fallar cerrado.
- SECRETOS: jamás en el repositorio, en el chat, en logs, en NEXT_PUBLIC_* ni en el navegador. Si ves o
  te piden pegar una clave, detente y avísame para rotarla. service_role/clave secreta solo en
  src/lib/supabase/admin.ts (server-only) y solo en las tareas listadas en docs/SEGURIDAD.md.
- ENTRADAS: todo dato externo es hostil. Valida con Zod en servidor (schemas en src/lib/schemas/).
  El tenant se deriva del host y la membresía, nunca de un campo del formulario. Las búsquedas de texto
  van por RPC parametrizada (search_accounts, search_quotes), nunca por .or() con texto del usuario.
- SQL: solo consultas parametrizadas; nada de concatenar texto del usuario. Funciones SECURITY DEFINER
  con search_path vacío y validación de membresía dentro.
- WEB: CSP dinámico con nonce (generado en proxy.ts, nonce en header x-nonce); HSTS, nosniff y
  frame-ancestors 'none' en next.config.ts; sin dangerouslySetInnerHTML (regla ESLint react/no-danger);
  redirecciones solo a lista blanca en auth.ts; mensajes en URL SOLO como códigos de src/lib/messages.ts.
- MENSAJES DE URL: usar siempre errUrl(base, 'code') y okUrl(base, 'code') de src/lib/messages.ts.
  Las páginas llaman decode(key) antes de pasar el valor a <Notice>. Nunca texto libre en ?error= ni ?ok=.
- ARCHIVOS: firma real, lista blanca, tamaño máximo, antivirus, bucket privado, URLs firmadas cortas.
- COSTOS: tablas separadas con política extra; el portal del cliente jamás ve costos ni notas internas.
- AUTENTICACIÓN: MFA TOTP obligatoria para owner, admin y superadmin (AAL2 verificado en
  (app)/layout.tsx y en proxy.ts para /admin). Registro solo por invitación (7 días de validez);
  segunda capa en private.hook_before_user_created (Auth Hook — configurar manualmente en Supabase).
  Rate limiting: 5 logins/15 min y 3 registros/hora por IP (src/lib/rate-limit.ts, Upstash Redis).
  Mínimo 12 caracteres de contraseña. Errores genéricos al usuario.
- AUDITORÍA: audit_log y security_events son append-only (triggers en migración 0009 lo fuerzan).
  Solo SECURITY DEFINER puede insertar en security_events. Ver tipos de evento en docs/SEGURIDAD.md.
- DEPENDENCIAS: no agregues paquetes sin justificarlo; revisa mantenimiento y vulnerabilidades; lockfile
  siempre; npm audit sin alta ni crítica (el CI falla si hay vulnerabilidades altas).
- FALLAS: ante un error se niega el acceso y se muestra un mensaje genérico en español; el detalle va
  solo al log del servidor.
- Cada fase termina con T1 (RLS) y T7 (intrusión) sin hallazgos críticos ni altos.

## Países
Lo común va en columnas; lo específico del país va en data jsonb definido en web/src/lib/field-packs.ts
(paquete DO implementado, US solo esqueleto). País de la empresa = tenants.country. No inventar
campos aduanales: si dudas, deja el campo opcional y márcalo en docs/PREGUNTAS_OPERACION.md.

## REGLA MULTIEMPRESA — Tres niveles de configuración

Toda funcionalidad, catálogo o valor fijo debe clasificarse en uno de estos tres niveles antes de
escribir código. Nunca hardcodear un valor que pertenezca a un nivel más específico del que se está
implementando.

### PLATAFORMA (global, solo superadmin puede editar)
Catálogos de referencia sin tenant_id: puertos, aeropuertos, navieras, aerolíneas, rutas, incoterms,
tipos de contenedor, tipos de servicio globales, categorías de cargo base. Los mantiene el superadmin
desde /admin. Las empresas los consumen en modo solo lectura para construir cotizaciones y embarques.
Nunca hardcodear listas de categorías de cargo, etapas o tipos de servicio en código TypeScript/React.

### PAÍS (paquete por país, tablas country_settings; fuente: src/lib/country-packs/<país>.ts)
Lo que impone la ley o la práctica estándar del mercado local: nombre y tasa del impuesto de venta
(ITBIS en RD, IVA en otros países), tipos de identificación fiscal válidos (RNC, cédula…), impuesto
bancario, formato de comprobante fiscal, monedas legales.
Se aplica al crear la empresa según tenants.country. RD es el único paquete completo hoy. El código
NUNCA asume RD por defecto en ningún lugar fuera del paquete DO.

### EMPRESA (tenant_id en BD, editable desde Ajustes por owner/admin)
Todo lo demás: nombre, logo, prefijos de numeración (COT/EMB editables), monedas permitidas, tasa
de cambio, almacenes propios, categorías de cargo adicionales, comisiones por rol, integraciones
(ERP, correo, tracking) con credenciales cifradas propias, plantillas de documentos y tema visual.
Nunca escribir en código los prefijos, tasas, nombre de ERP, almacenes ni reglas de un tenant
concreto; esos datos viven en su fila de la BD y se cargan en tiempo de ejecución.

## Diseño y UX (producto "100% user friendly")
- Todo en español dominicano claro. Cero jerga técnica en pantalla ("embarque", no "shipment").
- Cada pantalla responde: ¿dónde estoy?, ¿qué sigue?, ¿qué falta? El siguiente paso siempre visible.
- Crear embarque en 3 pasos y ~15 campos; autocompletar desde cliente, cotización y último embarque.
- Búsqueda global con Ctrl+K. Deshacer en vez de "¿estás seguro?" cuando sea posible.
- Estados vacíos que enseñan (qué es esto y qué hacer), errores que dicen cómo arreglarlos.
- Móvil primero: tablas que se vuelven tarjetas; botones táctiles de mínimo 44 px.
- Accesible: etiquetas en todo input, contraste AA, navegación por teclado, foco visible.
- SEPARACIÓN LÓGICA/GRÁFICO (obligatoria): las páginas NO llevan colores, tamaños ni sombras sueltos.
  Usan componentes de src/components/ui.tsx (Button, Field, Textarea, Select, Card, Table, Td, Tr,
  Badge, Notice, Tabs, EmptyState, PageHeader, Stepper, ConfirmUndo, CommandPalette…) y tokens
  semánticos de globals.css (--color-primary, --color-surface, --radius, --shadow-card, etc.).
  Cambiar el aspecto = tocar solo esa capa.
- ui.tsx lleva 'use client' (ConfirmUndo y CommandPalette usan hooks). Todos los componentes son
  presentacionales; ninguno llama APIs de servidor.

## Cómo trabajar
- Empieza en modo Plan: lee el repo, propón el plan, espera aprobación.
- Cambios pequeños y verificables. Después de cada bloque: npx tsc --noEmit y npm run build.
- Lógica de negocio pura en src/lib con pruebas Vitest. Flujos clave con Playwright.
- Mensajes de commit en español, imperativo, un tema por commit.
- Nunca inventes datos reales. El seed de demostración usa una empresa ficticia, no datos de Box To Go.
- Secretos solo en .env.local y variables de Vercel; jamás en el repo ni en el chat.
- No toques el proyecto Supabase de la web de Box To Go ni su dominio: este producto es independiente.
- Variables de entorno nuevas: documentar en web/.env.example Y en src/lib/env.ts (Zod schema).

## Progreso de fases

| Fase | Nombre | Estado | Notas |
|------|--------|--------|-------|
| A | Cimientos (tokens, equipo, ajustes, catálogos) | ✅ Completa | Migraciones 0001–0015 aplicadas; tests 07–09 pendientes de correr; bucket Storage pendiente |
| S | Seguridad (Auth, MFA, invitaciones, rate limit) | ✅ Código completo | Configuración manual Supabase/Redis/Turnstile pendiente |
| B | Cotizaciones (quotes, quote_lines, quote_line_costs) | ✅ Completa | Migración 0011 aplicada |
| C | Embarques | ✅ Completa | Migración 0016 aplicada; test 10 pasando; dashboard ¿Qué hago hoy? activo |
| D+E | Master / House BL + Tracking | ✅ Completa | Migración 0017 aplicada; test 11 listo; webhook Terminal49 con HMAC; cron diario; sugerencias en dashboard |
| E2 | Cargos, margen y prefactura | ✅ Completa | Migraciones 0018+0019 aplicadas; test 12 listo; ERP layer (CSV/JSON/ADM skeleton); AES-256-GCM credentials; tab Cargos en embarques; /prefacturas + /prefacturas/[id]; ajustes/integracion |
| F | PDF y correo (cotizaciones + embarques) | ✅ Completa | Migración 0020 aplicada (2026-11-26); test 13 listo; @react-pdf/renderer + Resend; API routes /api/documentos/*; docs/ subida Storage con magic bytes; ajustes/plantillas; FileDropZone con kindOptions; toggle visible_to_customer; proxy Content-Disposition en archivos/[id] |
| G | Almacenaje con terceros | ✅ Completa | repair_0018_0019 + 0021 aplicados (2026-11-26); test 14 PASS; storage_stays + storage_stay_costs (can_see_costs); calcStay() puro + 10 Vitest tests; 5 Server Actions idempotentes; tab Almacenaje en embarques/[id]; /almacenaje lista global; dashboard 2 tarjetas alerta |
| H | Portal cliente | ✅ Completa | Migraciones 0022_portal_enum + 0022_portal_role + 0023 aplicadas; test 15 listo; portal /portal + /portal-login + /portal-accept + /seguimiento/[token]; cron /api/cron/notifications (0 9 * * *); notificaciones en /ajustes/notificaciones; tracking link en embarques/[id]; sección portal en clientes/[id]; tsc PASS |
| AJ1 | Ajuste Reglas de Negocio Box To Go | ✅ Completo | Migraciones 0024–0031 aplicadas; tests 16–17 escritos; tsc PASS + 111 Vitest verdes (2026-11-27). Nunca editar migraciones 0001–0023. |
| I | Reportes básicos | ✅ Completa | Migración 0032 aplicada (4 vistas security_invoker + índices + log_report_export RPC); seed.sql demo (60 embarques, 42 cotizaciones, 35 con costos); tokens --color-chart-N; reportsLimiter; report.schema.ts; report-chart.tsx (BarChart + MonthlyStackedChart, sin librerías); 5 páginas Server Component + link "Reportes" en nav; API /api/reportes/[report] (CSV + BOM UTF-8 + rate limit + guard can_see_costs); test 18 (T1 multi-tenant, T2b/T2c can_see_costs, T3 anon, T4 vistas); tsc 0 errores + 111 Vitest verdes (2026-11-27). |
| J | Importador CSV (Linbis) | ✅ Completa | Migración 0033 aplicada (import_batches, import_rows, external_source/external_id + partial unique indexes en accounts/quotes/shipments, revert_import_batch RPC SECURITY DEFINER, log_import_event RPC); lib/import/ (csv-parser, field-mapper, validator + tests); import.schema.ts; Server Actions (uploadCsv, saveMapping, previewImport, confirmImport, revertImport); Wizard UI 5 pasos en /ajustes/importar; API /api/import/[batchId]/errores CSV; docs/IMPORTADOR.md placeholder; tab "Importar" en ajustes; test 19 (T1–T7); tsc 0 errores + 146 Vitest verdes (2026-11-28). |
| K | Calidad, seguridad y despliegue | ✅ Completa | permissions.test.ts (41 tests, 187 total); vitest.config.ts con coverage v8 (thresholds 80%/70%); playwright.config.ts + 8 specs E2E + global-setup; CI job e2e (activable con var E2E_ENABLED); action-error.ts helper Sentry; import.ts usa handleActionError; migración 0034 (4 índices de rendimiento: idx_memberships_user_active, idx_shipments_reference, idx_import_batches_tenant_created, idx_import_rows_batch_status); docs/RESPALDOS.md + docs/OPERACION.md; service_role verificado solo en server; tsc 0 errores + 187 Vitest verdes (2026-11-28). |
| C1 | Cierre 1 — Sincronización BD + pantallas rotas | ✅ Código completo | P1: proxy.ts inyecta x-tenant-slug; tenant.ts lo lee como fallback. P2: ajustesTabs(slug) en las 8 páginas de ajustes con hrefs /t/${slug}/... + params tipado. P3: 0017z_drop_legacy_charge_types.sql (drop tabla per-tenant de 0014). P5: 0022_portal_role.sql → 0022b_portal_role.sql. P6: 0035_stage_seeding.sql (private.seed_stage_definitions_internal + admin_create_tenant actualizado + backfill). Error boundary error.tsx; helper query.ts; check-schema.mjs; smoke.spec.ts. Pasos manuales en docs/DIAGNOSTICO-CIERRE.md §11. tsc 0 errores + 187 Vitest verdes (2026-11-28). |
| C2 | Cierre 2 — Seguridad | ✅ Código completo | 0036: quote_totals security_invoker=true + revoke DML; shipment_margin + report_* DML revocado. 0037: deny_mutation SET search_path=''; admin_create_tenant + seed_stage_definitions revocados de authenticated; convert_quote_to_shipment requiere rol operativo; search_* con ILIKE escapado y LEAST(_limit,100); auto_approve_staff_documents trigger; documents DELETE solo owner/admin/manager. 0038: buckets docs 20MB + tenant-assets 2MB con MIME whitelist; RLS storage.objects por carpeta. admin.ts usa createAdminClient() con verificación is_superadmin previa. masters/nuevo + masters/editar sin nombres de env vars en notices. T20 + T21 escritos. docs/SEGURIDAD.md actualizado. tsc pendiente de verificar. |
| C3 | Cierre 3 — Reglas de Box To Go de Punta a Punta | ✅ Código completo | 0039: CHECK IN ('USD','DOP') en quotes, quote_lines, quote_line_costs, shipment_charges, shipment_charge_costs, storage_stays, warehouses; pre_invoices acepta NULL (moneda mixta). 0040: quote_lines.charge_type_code FK→charge_types + item_description; charge_type_code NOT NULL. 0041: pre_invoices.totals_by_currency jsonb; create_pre_invoice rechaza clientes mezclados, totaliza por moneda en JSONB. 0042: private.seed_default_warehouses_internal + RPC público + backfill; admin_create_tenant llama seed. domain/service-types.ts fuente única de SERVICE_TYPES y CURRENCIES. QuoteForm con categoría del catálogo (charge_types); ITBIS derivado en servidor (action lee itbis_aplica). account-form: selects tax_id_type y credit_days; actions/accounts guarda ambos; validación RNC solo cuando tipo=RNC. embarques/[id]/page: tab "Trámites" (agente origen, hbl_issued_by, gestión aduanal + assignment customs_broker, 9 fechas import, 5 fechas export); updateShipmentDates Server Action. Test 20 (18 tests estructurales). tsc 0 errores (2026-11-29). Migraciones 0039–0042. |
| C4 | Cierre 4 — Reportes Operativos Box To Go | ✅ Código completo | 0043: commission_rate numeric(5,2) en memberships + 8 vistas security_invoker (ventas_mensuales, comisiones, cxc, cxp, embarques_por_cliente, tramites_aduaneros, comparativa_servicios, prefacturas_por_estado) + GRANTs + índices. exceljs instalado para XLSX. report.schema.ts ampliado (12 nombres + format/vendor_id/bucket/status/currency en filters + COST_REPORTS). API route /api/reportes/[report] extendida: soporte format=csv|xml|xlsx; VIEW_MAP + COLS + toRow para 8 nuevos; buildXml() y buildXlsx() (exceljs). 8 páginas Server Component en /reportes/*/page.tsx: 3 botones export (CSV/XLSX/XML), filtros específicos, KPIs, BarChart, Table. reportes/index actualizado: 12 cards (7 sin restricción, 5 con can_see_costs). docs/REPORTES-XML.md documentando schema XML. Test 21 (16 tests: commission_rate, 8 vistas, security_invoker, GRANTs). tsc 0 errores (2026-11-29). |
| C5–C8 | Cierres 5-8 | ✅ Completos | PDF embarques (BL/HBL/AWB/HAWB/booking/sales sheet/instrucciones), almacenaje, portal, importación CSV Linbis. Migraciones 0044–0045. Tests 22. tsc 0 errores. |
| C9 | Cierre 9 — Auditoría final + despliegue | ✅ Completo | 0046: índices en FKs sin índice (shipments, shipment_charges, storage_stays, pre_invoice_lines, notification_queue, outbound_emails, shipment_documents). T23_cierre9.sql: 7 bloques de auditoría (RLS, tenant_id, audit triggers, append-only, SECURITY DEFINER, anon grants, security_invoker, FK indexes, aislamiento import_batches). Las 46 migraciones aplicadas en producción vía Supabase CLI. Fix crítico de Vercel: proxy.ts ya es middleware nativo en Next.js 16 (no necesita middleware.ts) + tenantBase() agregado a las 11 actions de negocio para que todos los redirects incluyan /t/[slug]/ en modo path. Commits pusheados a GitHub (2026-11-29). |

### Patrones establecidos (reutilizar en fases siguientes)
- Server Actions: `tenantFromHost()`, Zod, `errUrl/okUrl` → ver `src/app/actions/quotes.ts`
- Búsquedas: RPC SECURITY DEFINER con `private.is_member()` → ver `search_quotes`
- Costos internos: tabla separada (`quote_line_costs`) + política extra `can_see_costs` en memberships
- Lógica pura: `src/lib/quote-math.ts` + Vitest (patrón a seguir para cálculos de embarques)
- Serialización de líneas en formularios cliente: JSON en hidden input → `line_index` para mapear costos
- Estados expirados sin cron: calcular al momento de mostrar (patrón `effectiveStatus`)
- Numeración: RPC `next_number(_tenant, 'tabla', 'PREFIJO-')` → COT-000001, EMB-000001, etc.
- Equipo: RPC `list_team_members(_tenant)` SECURITY DEFINER que expone email (solo owner/admin);
  guarda "último owner" contando `role='owner' AND is_active=true` antes de degradar/desactivar;
  revocación de sesiones vía REST `POST /auth/v1/admin/users/{id}/logout` (scope global) desde admin.ts
- Roles y permisos: `src/lib/permissions.ts` → `can(role, module, action)` para guardianes en UI;
  RLS en BD es la fuente de verdad; permissions.ts es capa de presentación, nunca de seguridad
- Configuración del tenant: columnas sueltas en `tenants` para datos estructurados (logo_url, tax_id…);
  `tenants.settings` JSONB para configuración flexible (contadores, etc.)
- Storage: bucket privado `tenant-assets`; archivos bajo `{tenant_id}/branding/logo.{ext}`;
  validar firma real del archivo (bytes mágicos) antes de subir; generar URL firmada al mostrar
- Catálogos globales: tablas sin tenant_id (ports, incoterms, container_types); RLS con SELECT para
  authenticated, INSERT/UPDATE/DELETE revocado explícitamente; seed en la migración
- Autocomplete del servidor al cliente: el server component consulta los datos, los pasa como prop
  `initialPorts` al componente cliente; sin fetch adicional en el cliente → ver `port-select.tsx`
- Embarques — flujo de etapas: lógica pura en `src/lib/stage-rules.ts` (nextStage, canAdvance,
  canRollback, TERMINAL_STAGES); validación server-side en la action antes de UPDATE; event append-only
  en `shipment_events` (deny_mutation triggers); `advanceStage` re-fetch completo desde BD (nunca confiar en cliente)
- Embarques — wizard de 3 pasos: cada paso guarda en BD al avanzar (draft recovery automático);
  paso 2 maneja contenedores con JSON hidden input + ContainerEditor (client component con inputs nativos,
  no Field/Select de ui.tsx porque no reenvían onChange); ISO 6346 se valida pero no bloquea el guardado
- Embarques — edición directa: `src/app/actions/shipments.ts → updateShipment` combina los campos
  de paso 2 y paso 3 en una sola action; accesible desde `/embarques/[id]/editar` si no es terminal
- Tests RLS con superusuario: `SET LOCAL session_replication_role = 'replica'` para insertar FK falsas;
  `SET LOCAL ROLE authenticated` en bloque separado para que RLS aplique en el SELECT de verificación;
  `set_config('test.key', value, true)` para pasar valores entre bloques DO dentro de una transacción
- Migraciones con cambio de tipo de retorno: usar `DROP FUNCTION IF EXISTS` antes de `CREATE OR REPLACE`
  cuando los OUT parameters cambian (ej. 0015 agrega logo_url a tenant_by_slug)
- Masters — agrupación de houses: `shipments.master_id` FK hacia `masters`; etapa del master =
  la más atrasada de los houses activos (`private.recalc_master_stage`); sugerencias de avance en
  `masters.pending_suggestion_*` (nunca avance automático); `accept_tracking_suggestion` avanza todos
  los houses no-terminales y recalcula; `dismiss_tracking_suggestion` limpia sin avanzar
- Tracking — webhook seguro: leer body como texto antes de parsear JSON (para HMAC); verificar firma
  con `timingSafeEqual`; tolerancia ±5 min contra replay; rechazar >512 KB antes de leer body;
  payload raw guardado en `tracking_events.raw` sin interpretar URLs (anti-SSRF); INSERT via admin
  client (service_role) porque no hay sesión de usuario en webhook; `refresh_master_suggestion` solo
  callable por service_role (REVOKED de public/anon/authenticated)
- Tracking — idempotencia: UNIQUE(master_id, provider, event_code, occurred_at) + ON CONFLICT DO NOTHING
- Tracking — cron: `GET /api/cron/tracking` protegido con `Bearer CRON_SECRET`; Vercel cron en
  `vercel.json` con schedule `0 8 * * *`; polls masters con tracking_enabled + eta >= hoy + last_tracked_at stale
- Adaptadores de tracking: interfaz `TrackingProvider` en `src/lib/tracking/provider.ts`;
  `ManualProvider` (no-op); `Terminal49Provider` (HMAC-SHA256, poll GET /trackers, startTracking POST);
  `getTrackingProvider(name)` en `src/lib/tracking/index.ts` selecciona según env
- RPC search_masters: SECURITY DEFINER, no expone internal_notes; retorna type inline con alias en tsc
- Cargos de venta: `shipment_charges` + trigger `sc_lock_invoiced` bloquea edición cuando `pre_invoice_id IS NOT NULL`; costos en tabla separada `shipment_charge_costs` con RLS extra `can_see_costs`; vista `shipment_margin` con `security_invoker=true` filtra costos automáticamente según RLS del usuario
- Prefacturas inmutables: `pre_invoice_lines` con triggers `deny_mutation` (append-only); `shipment_charge_id` sin ON DELETE CASCADE (snapshot sobrevive al cargo original); trigger `pi_lock_financials` bloquea cambios financieros cuando status ≠ draft
- FK circular cargos↔prefacturas: igual que 0017 (masters↔tracking_events) — crear pre_invoices primero, luego ALTER TABLE ADD CONSTRAINT en shipment_charges
- Credenciales ERP: AES-256-GCM en `src/lib/erp/crypto.ts` (server-only); RLS solo expone masked_display, nunca encrypted_payload; guardado vía upsert en `integration_credentials`; masked_display generado con `maskSecret()` antes de guardar
- ERP exporter: interfaz `ErpExporter` en `src/lib/erp/exporter.ts`; `CsvExporter.toCsv()` neutraliza fórmulas (prefijo `'` si empieza con =,+,-,@,TAB,CR); factory `getErpExporter(provider)` selecciona según env ERP_PROVIDER; `AdmCloudExporter` es skeleton con TODO comentado pendiente de API docs de Box To Go
- Lógica monetaria: `src/lib/money.ts` → `round2` (Math.round × 100 / 100 evita IEEE 754), `calcLineTotal`, `calcGroupTotals`, `calcMargin`, `fmtMoney`; 17 Vitest tests en `money.test.ts`
- API export route: `GET /api/prefacturas/[id]/export?format=csv|json`; verifica sesión + membresía + rol antes de generar; registra en security_events; retorna como attachment con Content-Disposition
- PDFs on-demand: `@react-pdf/renderer` vía API routes server-side (nunca client); `renderToBuffer(React.createElement(Comp, props) as unknown as React.ReactElement<DocumentProps>)` + `new Response(new Uint8Array(buffer), {...})`; datos de branding en `src/lib/pdf/pdf-data.ts`; logo como data URL base64 (signed URL 30s → fetch → base64); plantillas configurables en `document_templates`
- Correo con Resend: cliente lazy-init en `src/lib/mail/resend.ts`; `sendWithPdfAttachment` en `src/lib/mail/send.ts` con rate limit (10/h usuario, 50/h tenant) + sanitización de subject (strip `\r\n`) + INSERT en `outbound_emails` (append-only); null-safe si `RESEND_API_KEY` no está configurada
- Documentos de embarque: validación magic bytes en `src/lib/documents/validate.ts`; nombre seguro UUID en `src/lib/documents/sanitize.ts`; signed URLs con anti path-traversal en `src/lib/documents/storage.ts`; `scan_status` column (pending/clean/quarantined) filtra en RLS
- Dialog component: en `ui.tsx`; Escape + click-fuera cierran; portal centrado con overlay; `open` guarda en state del componente padre
- SendEmailTrigger: `src/components/send-email-trigger.tsx`; abre Dialog con form email/asunto/cuerpo; native `<button form="...">` en footer (Button component no acepta prop `form`)
- FileDropZone: `src/components/file-drop-zone.tsx`; valida MIME + tamaño client-side; `formRef.current?.requestSubmit()` al seleccionar archivo; progressive enhancement (funciona sin drag)
- Almacenaje con terceros: `storage_stays` (estadías) + `storage_stay_costs` (1:1, can_see_costs); lógica pura en `src/lib/storage-math.ts` (`calcStay`, `calcStayCost`) con Vitest usando UTC methods (`getUTCFullYear/Month/Date`) para evitar bug de timezone; idempotencia via `charge_id` FK (ON DELETE SET NULL); `createChargeFromStay` server-side calcula con calcStay() antes de INSERT; Supabase nested joins tipados con `as unknown as T` para bypassear inferencia de arrays; constraints BD: `ss_out_after_in`, `ss_released_has_out`
- Portal del cliente: rol 'customer' en tenant_role enum; `private.is_member()` actualizado para excluir 'customer' (cascada automática a todas las políticas); helpers `private.is_staff()`, `private.is_customer()`, `private.customer_account_id()`; `tracking_links` (UNIQUE tenant_id+shipment_id, token = sha256 de 32 bytes aleatorios, raw nunca guardado); `notification_preferences` + `notification_queue` + trigger `enqueue_customer_notification`; RPC `get_tracking_shipment` SECURITY DEFINER accesible a anon; `portal_invitations` con token_hash UNIQUE
- Enum PostgreSQL: `ALTER TYPE ... ADD VALUE` debe ejecutarse en transacción separada antes de usar el nuevo valor (error 55P04); patrón: archivo `0022_portal_enum.sql` solo con ALTER TYPE, luego `0022_portal_role.sql` con el resto; hacer migraciones idempotentes con `IF NOT EXISTS` / `DROP IF EXISTS` para re-ejecución segura
- Routing sin subdominio (Vercel Hobby): `proxy.ts` (reconocido nativamente por Next.js 16 como middleware) detecta slug desde ruta `/t/{slug}/` e inyecta `x-tenant-slug` en los headers de cada request. NUNCA crear `middleware.ts` al lado de `proxy.ts` — Next.js 16 lanza error de build si detecta ambos
- tenantBase() en Server Actions: TODAS las actions de negocio deben llamar `const base = await tenantBase()` al inicio de cada función exportada y prefijar TODOS los redirect/revalidatePath/errUrl/okUrl con `${base}/ruta`. `tenantBase()` retorna `""` en modo subdominio y `"/t/boxtogo"` en modo path (Vercel Hobby). Las actions de `auth.ts`, `mfa.ts`, `admin.ts` y `portal.ts` tienen su propia lógica de base y NO siguen este patrón
- Primer usuario de un tenant: insertar invitación manualmente en `tenant_invites(tenant_id, email, role)` via SQL Editor; confirmar email via `UPDATE auth.users SET email_confirmed_at = now()`; resetear contraseña olvidada via `UPDATE auth.users SET encrypted_password = crypt('pass', gen_salt('bf'))`
- Prefijos configurables por empresa: tabla `tenant_prefix_config(tenant_id, entity_key, prefix)`; función `get_entity_prefix(_tenant, _key)` SECURITY DEFINER devuelve prefix o '' si no hay config; entity_keys: `'quotes'`, `'shipments_mar_export'`, `'shipments_mar_import'`, `'shipments_aire_export'`, `'shipments_aire_import'`, `'shipments_aduana'`, `'shipments_transporte'`; insertar prefijos manualmente post-deploy por tenant
- customs_broker RLS isolation: política `shipments_sel` restringe el rol a `customs_managed = true AND customs_user_id = auth.uid()`; roles staff (owner/admin/manager/finance/operator/sales/viewer) ven todo; es restricción DB, no filtro UI; test 16 lo verifica
- Almacenaje multi-unidad: `calcStay(inDate, outDate, freeDays, sellRate, billingUnit='day', qty=1)` → retorna `billablePeriods` (= billableDays para day/ft3; ceil(billableDays/30) para month/pallet/m2); `createChargeFromStay` usa billablePeriods como quantity; warehouses en tabla `public.warehouses(tenant_id, name, billing_unit, default_free_days, default_rate, currency)`; billing_unit y qty en `storage_stays`
- Número prefactura compuesto: `create_pre_invoice()` deriva el número internamente como `quote.number + '/' + shipment.number`; si solo hay embarque, usa solo ese número; fallback contador solo si ninguno existe; columna `number_legacy` preserva numeración PF- anterior; UNIQUE(tenant_id, number)
- charge_types catálogo global: sin tenant_id; columna `itbis_aplica` (renombrada de taxable_default); 7 categorías con ITBIS (aduana, verificacion, contenedor_adicional, cfs, dthc_lcl, fhc_lcl, tasas_aeroportuarias); ajustes/cargos es read-only (sin CRUD de usuario); cargo_form.tsx auto-setea tax_rate según itbis_aplica al seleccionar tipo
- Vistas de reportes: `security_invoker = true` → la RLS de las tablas subyacentes aplica al usuario que consulta; sin can_see_costs → `SUM(scc.unit_cost * sc.quantity) = NULL → COALESCE(NULL, 0) = 0`; GRANTs solo a `authenticated`; anon bloqueado; patrón idéntico a `shipment_margin` (0018)
- Exportación CSV segura: BOM UTF-8 (`﻿`) para Excel con acentos; neutralizar fórmulas (prefijo `'` si empieza con =,+,-,@,TAB,CR); `Content-Disposition: attachment`; `Cache-Control: no-store`; `X-Content-Type-Options: nosniff`; guard `can_see_costs` para rentabilidad; rate limit `reportsLimiter` (20 req/min fijo por usuario)
- log_report_export RPC: función pública SECURITY DEFINER wrapper de `private.log_security_event`; valida membresía antes de insertar; evita necesidad de admin client en export routes; REVOKE de public/anon
- Tokens de gráficos: `--color-chart-1..6` en globals.css; componentes `BarChart`, `StackedBar`, `MonthlyStackedChart` en `report-chart.tsx` usando divs con `width: X%` y `backgroundColor: color`; sin librerías de gráficos externas
- Seed idempotente: `ON CONFLICT DO NOTHING` en todos los inserts; UUIDs en rango `dddd…` identificables como demo; empresa ficticia, nunca datos reales de Box To Go; llamar `seed_stage_definitions(_tenant)` RPC para etapas
- Importador CSV (Fase J): `import_batches` + `import_rows` rastrean el lote; `external_source/external_id` con partial UNIQUE index en entidades destino para idempotencia de re-importación; parseo RFC 4180 en `src/lib/import/csv-parser.ts` (BOM, comas, saltos de línea, fechas dd/mm/yyyy); neutralización de fórmulas (prefijo `'`); validación Zod por entidad en `src/lib/import/validator.ts`; wizard 5 pasos en `/ajustes/importar`; `revert_import_batch` RPC SECURITY DEFINER borra solo los `created_record_id` del lote; datos reales de Box To Go en `fixtures/linbis/` (en .gitignore, NUNCA al repo); `docs/IMPORTADOR.md` documenta el mapeo de columnas
- Fuente única de tipos de servicio y monedas: `src/lib/domain/service-types.ts` exporta `SERVICE_TYPES`, `SERVICE_TYPE_LABELS` y `CURRENCIES`; lo importan `quote.schema.ts`, `field-packs.ts` y `quote-form.tsx`; nunca duplicar estas listas en el código
- Monedas: solo USD y DOP en toda la BD (CHECK constraints en 0039); pre_invoices.currency = NULL cuando hay mezcla de monedas; totals_by_currency jsonb acumula por moneda; nunca EUR en ningún form ni schema
- ITBIS server-side: actions/quotes.ts y actions/charges.ts leen `charge_types.itbis_aplica` de la BD y derivan `tax_rate = 0.18 | 0`; el valor enviado por el cliente se ignora por completo; nunca confiar en taxable/tax_rate del formulario
- Categoría de cargo obligatoria: quote_lines.charge_type_code FK → charge_types.code NOT NULL; item_description es descripción libre adicional; en QuoteForm el select de categoría auto-deriva `taxable` de `itbis_aplica` del catálogo
- pre_invoice multi-moneda: `create_pre_invoice()` rechaza cargos de distintos clientes (`clientes_mezclados`); acumula subtotal_map/tax_map en jsonb por moneda; construye `totals_by_currency` con jsonb_agg; currency=NULL si hay mezcla; página prefactura muestra bloque por moneda cuando totals_by_currency.length > 1
- tax_id_type en cuentas: columna opcional con CHECK IN ('RNC','RUT','Tax ID','ID','VAT'); validación de formato solo cuando tipo='RNC' (9 u 11 dígitos); otros tipos aceptados como texto libre; trigger `accounts_check_tax_id` refuerza en BD (0026); form muestra select tipo + field número; action valida según tipo antes de INSERT/UPDATE
- credit_days como columna real: `accounts.credit_days smallint NOT NULL DEFAULT 0 CHECK IN (0,15,21,30)`; renderizar como Select en account-form (Contado/15/21/30), nunca como campo JSONB genérico en pack.fields; DO pack ya no incluye credit_days en fields
- Tab Trámites en embarques: `updateShipmentDates` Server Action actualiza origin_agent_account_id, hbl_issued_by, customs_managed, customs_user_id, 9 campos de aduana import y 5 de exportación en un solo UPDATE; redirect a `?tab=tramites` para mantener el tab activo; secciones condicionales: import si direction='import'|null, export si direction='export'
- Seed de almacenes: `private.seed_default_warehouses_internal(_tenant)` SECURITY DEFINER con ON CONFLICT (tenant_id,name) DO NOTHING; `admin_create_tenant` llama ambos seeds (etapas + almacenes); backfill en migración 0042; Rodemsa y Global Storage billing_unit='month' rate=0, Antillean billing_unit='ft3' free_days=30 rate=0.50 USD
- Comisión por vendedor: `memberships.commission_rate numeric(5,2) DEFAULT 0 CHECK BETWEEN 0 AND 100`; se calcula en view `report_comisiones` como `venta_usd * commission_rate / 100`; vendor = `created_by` (auth.uid() al crear el documento); no hay tabla separada de comisiones
- Reportes financieros (CxC/CxP): aproximación con datos de ClicKargo; CxC = `pre_invoices WHERE status IN ('sent_to_erp','invoiced') AND sent_at IS NOT NULL` con aging `sent_at::date + account.credit_days`; CxP = `shipment_charge_costs` agrupado por `vendor_account_id` y mes; fuente real de CxP es ADM Cloud (externo)
- Exportación multi-formato: API route `/api/reportes/[report]?format=csv|xml|xlsx&slug=...`; `format` en `ReportFiltersSchema`; `COST_REPORTS` array en report.schema.ts para guard can_see_costs; buildXml() usa escaping XML manual; buildXlsx() usa exceljs (Uint8Array → ArrayBuffer para NextResponse); BOM UTF-8 solo en CSV
- Vistas de reporte — conversión de moneda: cada documento usa su propio `exchange_rate`; total_usd = SUM(CASE currency WHEN 'USD' THEN total WHEN 'DOP' THEN total/exchange_rate END); total_dop = SUM(CASE WHEN 'USD' THEN total*exchange_rate WHEN 'DOP' THEN total END); no hay tasa global en BD
- CxC bucket de aging: columna calculada en la vista SQL; 'vigente' si CURRENT_DATE <= fecha_vencimiento; '1-30'/'31-60'/'61-90'/'90+' según días vencido; fecha_vencimiento = sent_at::date + credit_days

## CONFIGURACIÓN DE LA EMPRESA BOX TO GO

> ⚠️ Esta sección contiene DATOS del tenant Box To Go (primer cliente), no valores por defecto
> ni constantes de la plataforma. Ningún valor aquí debe aparecer hardcodeado en código, migraciones
> ni seeds globales. Se cargan desde la BD o desde scripts/seed-tenant.ts (ejecución manual).

### CLIENTES
- Condición de pago por cliente: contado, 15, 21 o 30 días de crédito (campo `credit_days`).
- Listas de precios por tipo de cliente; los de buen volumen pueden tener tarifa especial. Fletes internacionales: nunca tarifa fija por cliente. Operaciones locales en RD (gestión aduanal, verificación) se clasifican por cliente.
- Cargas freehand: costos fijos para aéreo y marítimo (FCL y LCL). Otros cargos varían según volumen y peso (LCL y aéreo).
- Un solo contacto principal por empresa. Perfil de cliente completo (se usa para tener mejor registro).
- Identificación fiscal OPCIONAL (nunca obligatoria, ni en la base ni en los formularios ni en la importación). Se guarda con un tipo: RNC, RUT, Tax ID, ID o VAT number. Si se llena, se valida según el tipo (en RNC: 9 u 11 dígitos); si va vacía, se acepta. La prefactura hacia ADM Cloud solo exige el RNC cuando el cliente lo tiene y el comprobante lo requiere; si falta, avisa sin bloquear.

### COTIZACIONES Y EMBARQUES
- Se llama "cotización". Cuando el cliente la aprueba se convierte en embarque con los mismos datos y se le asigna número BXT según el tipo.
- Cotización y embarque usan SIEMPRE prefijos distintos (nunca comparten serie). Prefijos configurables por empresa (tabla, no código fijo): cotización BXCT; embarques BXTGME marítimo export, BXTGAE aéreo export, BXTGMI marítimo import, BXTGAI aéreo import, BXTA aduana, BXTT transporte. Contador por prefijo con `next_number`. Seis tipos de embarque: marítimo export/import, aéreo export/import, aduana y transporte.
- La prefactura usa el MISMO número de la cotización y se le agrega el número de embarque para relacionarlos (ej. `"BXCT-000001/BXTGME-000002"`). Sin contador propio.
- Parciales: un MBL/MAWB puede tener uno o más HBL/HAWB.
- Agente de origen obligatorio en el embarque (catálogo de agentes para trazabilidad con aliados).
- Descripción de la mercancía: texto libre, sin lista de categorías.

### MARÍTIMO
- Cualquier línea naviera (catálogo editable). El MBL lo emite solo la naviera.
- HBL: lo emitimos nosotros o lo recibimos de un agente de origen (se usa la numeración del agente). Campo de origen del HBL: propio (`'us'`) o agente (`'origin_agent'`).
- FCL y LCL. Hasta 15 contenedores por BL (típico 5); sin tope duro, se pueden agregar más.
- Peso siempre en kg. POL y POD libres (no siempre Santo Domingo; el embarque puede ni tocar RD).
- Aduana (importación): `declaracion_num`, `liquidacion_num`, `declaracion_date`, `arrival_manifest_date`, `verificacion_date`, `caja_request_date`, `igra_num`, `igra_date` (al registrarse → etapa "liberado para entrega"), `despacho_date`.
- Exportación (es su fuerte): `booking_date`, `container_cutoff_date`, `docs_cutoff_date` (instrucciones de embarque), `container_return_date`, `vgm_date`.

### AÉREO
- Todas las aerolíneas con su handler (catálogo); algunos consolidadores neutrales.
- Manejan MAWB y HAWB. En exportación la aerolínea asigna el número de guía MAWB y nosotros completamos los datos de la carga. En pantalla se ven ambos (MAWB y HAWB).

### CARGOS Y PREFACTURA
- Solo USD y DOP; las prefacturas pueden ser mixtas.
- Categorías de cargo FIJAS (catálogo `charge_types`, nunca texto libre) para poder reportar rentabilidad por categoría.
- ITBIS 18% solo en cargos locales de RD: gestión aduanal (`aduana`), verificación (`verificacion`), contenedor adicional (`contenedor_adicional`), CFS (`cfs`), DTHC LCL (`dthc_lcl`), FHC LCL (`fhc_lcl`) y tasas aeroportuarias (`tasas_aeroportuarias`). La columna se llama `itbis_aplica` (no `taxable_default`). Cálculo siempre en servidor.
- La prefactura se envía desde el sistema y también se descarga para adjuntarla al hilo de correo del embarque.

### ALMACENAJE CON TERCEROS
- Almacenes: Rodemsa y Global Storage (tarifas negociadas que hay que actualizar) y Antillean (Miami a RD).
- Cobro por mes, por pallet o por m2. En destino no hay días libres. Antillean en origen: 30 días libres y luego 0.50 USD por ft3 por día.
- Entrada con fecha, y salida con fecha de entrega parcial incluyendo cantidades y detalle de lo retirado.

### PORTAL Y TRACKING
- Hoy no existe portal propio: el cliente recibe un enlace único y exclusivo por embarque (`tracking_links`, UNIQUE por shipment). Muestra lo mismo que el BL (shipper, consignee, volumen, tipo de contenedor, peso, POL/ETD, POD/ETA). Puede mostrar documentos (factura de servicios y BL) solo si la empresa lo activa por embarque.
- Notificación al cliente de fecha de salida y aviso de llegada (automática y manual).
- Integrar tracking con navieras/aerolíneas donde se pueda; siempre debe haber actualización manual como respaldo.

### DOCUMENTOS
- Tipos: los de la Fase F más seguro de carga. Los sube el operador al embarque.
- PDFs que genera el sistema: BL, HBL, AWB, HAWB, prealerta, solicitud de booking, confirmación de booking, sales sheet, cotización e instrucciones de embarque.

### REPORTES (pantalla + exportación a XML y .xlsx/CSV compatible con Google Sheets)
- Prioridad: 1 ventas mensuales, 2 cuentas por pagar, 3 cuentas por cobrar por cliente, 4 ventas y comisiones por vendedor, 5 importaciones, 6 exportaciones, 7 aduanas, 8 transportes.

### USUARIOS Y ROLES
- 8 usuarios, todos empleados de Box To Go. El rol `customs_broker` (agente aduanal) solo ve los embarques que tiene asignados, marcados con `customs_managed = true` y `customs_user_id = auth.uid()`. La RLS lo garantiza; no es solo filtro de UI.

## Definición de terminado (cada tarea)
Compila sin errores · lint sin errores · RLS probada · T1 y T7 sin hallazgos críticos ni altos ·
sin secretos en el repo (git grep) · node scripts/check-bundle-secrets.mjs sin hallazgos ·
estados vacío/carga/error cubiertos · funciona en móvil · textos en español · sin colores sueltos ·
mensajes de error como códigos (no texto libre) · criterios de aceptación del prompt demostrados.
