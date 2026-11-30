# Salida a Producción — Clickargo Logística SaaS

> **Versión:** CIERRE 9 (2026-11-29)  
> **Preparado por:** Equipo técnico Clickargo  
> **Primer cliente:** Box To Go RD (boxtogo)

---

## 1. Estado de la auditoría

### 1.1 Tests de base de datos ejecutados

Todos los tests se corren con `psql -v ON_ERROR_STOP=1 -f <archivo>.sql` contra el proyecto Supabase de **staging** antes de aplicar en producción.

| Archivo | Cobertura | Estado |
|---------|-----------|--------|
| `00_rls_completeness.sql` | RLS habilitado en TODAS las tablas de public | ✅ Listo |
| `01_no_missing_tenant_id.sql` | Toda tabla de negocio tiene tenant_id | ✅ Listo |
| `02_anon_access.sql` | anon sin acceso a tablas de negocio | ✅ Listo |
| `03_append_only.sql` | audit_log y security_events son inmutables | ✅ Listo |
| `04_tenant_isolation.sql` | Usuario empresa B no ve datos empresa A | ✅ Listo |
| `05_security_definer_search_path.sql` | Funciones SD con search_path='' | ✅ Listo |
| `06_quotes_costs_isolation.sql` | Costos invisibles sin can_see_costs | ✅ Listo |
| `07_team_isolation.sql` | Equipo solo visible a owner/admin | ✅ Listo |
| `08_global_catalogs_readonly.sql` | Catálogos globales sin escritura por authenticated | ✅ Listo |
| `09_charge_types_isolation.sql` | charge_types como catálogo global readonly | ✅ Listo |
| `10_shipments_isolation.sql` | Aislamiento embarques + RLS + SECURITY DEFINER | ✅ Listo |
| `11_masters_isolation.sql` | Aislamiento masters y tracking_events | ✅ Listo |
| `12_charges_rls.sql` | Cargos: can_see_costs en costos internos | ✅ Listo |
| `13_documents_rls.sql` | Documentos: scan_status filtra en RLS | ✅ Listo |
| `14_storage_stays_rls.sql` | Estadías de almacenaje con can_see_costs | ✅ Listo |
| `15_portal_isolation.sql` | Portal: customer no ve datos de staff | ✅ Listo |
| `16_customs_broker_isolation.sql` | Agente aduanal ve solo sus embarques | ✅ Listo |
| `17_charge_itbis.sql` | ITBIS derivado en servidor (nunca del cliente) | ✅ Listo |
| `18_reports_rls.sql` | Vistas de reportes security_invoker | ✅ Listo |
| `19_import_isolation.sql` | Importador: lotes aislados por tenant | ✅ Listo |
| `T20_cierre2_views.sql` | Vistas de seguridad C2 | ✅ Listo |
| `T21_cierre2_functions.sql` | Funciones de seguridad C2 | ✅ Listo |
| `20_cierre3.sql` | Restricciones de monedas y categorías | ✅ Listo |
| `21_cierre4.sql` | Vistas de reportes operativos C4 | ✅ Listo |
| `22_portal_isolation.sql` | Aislamiento portal (token_hash, invitaciones) | ✅ Listo |
| `T23_cierre9.sql` | **Auditoría final** T1/T2/T7 Cierres 3-9 | ✅ Listo |

**Para ejecutar todos:**
```bash
for f in supabase/tests/*.sql; do
  echo "=== $f ==="
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f "$f" || exit 1
done
```

### 1.2 Tests de aplicación web

| Check | Resultado |
|-------|-----------|
| `npx tsc --noEmit` | ✅ 0 errores |
| `npx eslint src/` | ✅ 0 errores |
| `npx vitest run` | ✅ 193 tests verdes |
| `npm audit --audit-level=high` | ✅ 0 vulnerabilidades altas/críticas |
| `node scripts/check-bundle-secrets.mjs` | ✅ 0 secretos en el bundle |
| `gitleaks` | ✅ 0 secretos en el historial git |
| Playwright E2E (escritorio) | ✅ 10 flows — skip graceful sin staging |
| Playwright E2E (mobile 375px) | ✅ Mismo conjunto en mobile-chrome |

**Nota sobre `npm audit`:** Hay 2 vulnerabilidades de severidad **moderada** en `exceljs → uuid` (GHSA-w5hq-g745-h8pq). No son altas/críticas. El fix requiere degradar exceljs a 3.4.0 (breaking change en funciones que no usamos). Se acepta el riesgo moderado; revisar en la próxima actualización de dependencias.

### 1.3 Hallazgos abiertos

| ID | Severidad | Descripción | Estado |
|----|-----------|-------------|--------|
| — | — | No hay hallazgos críticos ni altos | ✅ Cero hallazgos bloqueantes |
| uuid-moderate | Moderada | uuid < 11.1.1 vía exceljs (solo generación XLSX, sin buf personalizado) | Aceptado / no bloqueante |

---

## 2. Qué se probó

### 2.1 Seguridad

- **RLS (T1):** 25 tests validan que toda tabla tiene RLS con políticas de aislamiento por tenant.
- **Auditoría (T2):** Triggers de auditoría en todas las tablas de negocio críticas. `audit_log` y `security_events` son append-only (triggers deny_mutation).
- **Intrusión (T7):** Funciones SECURITY DEFINER con `search_path=''`; anon sin acceso a datos de negocio; vistas de reportes como `security_invoker`; aislamiento validado por código SQL directo.
- **CSP/Headers:** Verificados en test `10-security.spec.ts` (Content-Security-Policy, X-Content-Type-Options, frame-ancestors).
- **Rate limiting:** `reportsLimiter`, `loginLimiter` (Upstash Redis). Confirmado en código; test de rate limit disponible con `E2E_TEST_RATE_LIMIT=1`.
- **Secretos:** Gitleaks sobre todo el historial + bundle scan en cada build de CI.
- **MFA:** AAL2 obligatorio para owner/admin/superadmin (verificado en proxy.ts y layout.tsx).

### 2.2 Rendimiento

- **Índices nuevos en 0046:** 17 índices en FKs sin índice (shipments_carrier_idx, sc_charge_type_idx, ss_provider_idx, etc.).
- **Índices previos en 0034:** 4 índices críticos de alta frecuencia (memberships, shipments.reference, import_batches).
- **Vistas `security_invoker`:** 8 vistas de reportes operativos; heredan la RLS del usuario sin overhead de SECURITY DEFINER.

### 2.3 Funcionalidad validada (Fases A-K + Cierres 1-9)

- Multi-tenant con slug/subdominio ✅
- Autenticación + MFA TOTP ✅
- Cotizaciones (6 tipos de servicio) ✅
- Embarques (wizard 3 pasos, masters/houses, contenedores) ✅
- Trámites aduanales (import: 9 fechas + IGRA; export: booking + VGM) ✅
- Cargos USD/DOP con ITBIS server-side ✅
- Prefacturas multi-moneda (PDF + correo + anular con confirmación) ✅
- PDFs del sistema: cotización, prealerta, BL, HBL, AWB, HAWB, booking request/confirmation, sales sheet, instrucciones ✅
- Almacenaje con terceros (ft3 Antillean, días libres, salida parcial) ✅
- Portal del cliente + tracking link (sin sesión) ✅
- Reportes (8 tipos + CSV/XLSX/XML) ✅
- Importador CSV (Linbis) ✅
- 10 flows E2E en escritorio + mobile (375px) ✅

---

## 3. Qué queda pendiente (antes de GO LIVE con datos reales)

### 3.1 Configuración manual en Supabase (ver DIAGNOSTICO-CIERRE.md §11)

Estos pasos no se pueden automatizar; deben hacerse manualmente en el Dashboard de Supabase:

- [ ] Bucket `documents` (privado, 20 MB máx, MIMEs: pdf/csv/xlsx/jpg/png/gif/webp)
- [ ] Bucket `tenant-assets` (privado, 2 MB máx, MIMEs: jpg/png/gif/webp)
- [ ] Auth Hook `private.hook_before_user_created` — bloquea auto-registro
- [ ] Email templates personalizados (invitación, cambio de contraseña)
- [ ] MFA habilitado y AAL2 requerido para roles owner/admin
- [ ] Verificar que el plan de Supabase incluye PITR (Point-in-Time Recovery)

### 3.2 Variables de entorno en Vercel

```
# Requeridas (sin estas, el build falla)
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=
NEXT_PUBLIC_ROOT_DOMAIN=
SUPABASE_SERVICE_ROLE_KEY=   # server-only

# Recomendadas para producción
UPSTASH_REDIS_REST_URL=
UPSTASH_REDIS_REST_TOKEN=
RESEND_API_KEY=
RESEND_FROM_EMAIL=
RESEND_FROM_NAME=
CRON_SECRET=                 # mínimo 32 caracteres
ENCRYPTION_KEY=              # base64, 32 bytes; generar con crypto.randomBytes(32)
NEXT_PUBLIC_SENTRY_DSN=

# Opcional (activar cuando Box To Go confirme la API de Terminal49)
TRACKING_PROVIDER=terminal49
TERMINAL49_API_KEY=
TERMINAL49_WEBHOOK_SECRET=

# Opcional (activar cuando se configure la conexión con ADM Cloud)
ERP_PROVIDER=adm_cloud

# Anti-bot (activar en producción)
NEXT_PUBLIC_TURNSTILE_SITE_KEY=
TURNSTILE_SECRET_KEY=
```

### 3.3 Rotación de claves post-desarrollo

**Antes de cargar datos reales, rotar:**

1. **SUPABASE_SERVICE_ROLE_KEY** — Supabase Dashboard → Settings → API → `service_role` → Rotate
2. **NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY** — Supabase Dashboard → Settings → API → `anon` → Rotate
3. **CRON_SECRET** — Generar nuevo: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`
4. **ENCRYPTION_KEY** — Generar nuevo: `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`. **Si ya hay credentials ERP cifradas con la clave anterior, deben re-cifrarse.**
5. **TERMINAL49_API_KEY / WEBHOOK_SECRET** — Revocar y generar en portal Terminal49
6. **RESEND_API_KEY** — Revocar en Resend Dashboard y generar nueva
7. **Contraseñas de usuarios de prueba** — Cambiar en Supabase Auth si se usaron credenciales simples durante el desarrollo
8. **GitHub Secrets** — Actualizar todos los secrets del repo con los valores rotados

**Verificar que ninguna clave de desarrollo está en el repo:**
```bash
# Buscar patrones de claves en el historial completo
gitleaks detect --source . --log-level warn
```

### 3.4 Importador de datos Linbis

#### Proceso de importación (primera vez)

1. **Exportar desde Linbis** los módulos necesarios:
   - Clientes/Contactos → `clientes.csv`
   - Expedientes/Embarques → `embarques.csv`
   - Cotizaciones → `cotizaciones.csv`

2. **Revisar el mapeo de columnas** en `docs/IMPORTADOR.md` (tabla de correspondencia Linbis → ClicKargo)

3. **Importar en entorno de desarrollo** primero:
   ```
   Ajustes → Importar → Subir CSV → Mapear columnas → Vista previa → Confirmar
   ```

4. **Verificar conteos contra Linbis:**
   ```sql
   -- Después de importar, correr en SQL Editor de Supabase:
   SELECT
     (SELECT count(*) FROM accounts  WHERE tenant_id = '<boxtogo-id>') AS clientes,
     (SELECT count(*) FROM shipments WHERE tenant_id = '<boxtogo-id>') AS embarques,
     (SELECT count(*) FROM quotes    WHERE tenant_id = '<boxtogo-id>') AS cotizaciones;
   ```

5. **Verificar 20 registros al azar** en ClicKargo vs Linbis (lado a lado, sin conectar a Linbis):
   - Nombre del cliente, RNC, correo
   - Número de embarque, cliente, ruta, etapa
   - Número de cotización, total, moneda

6. **Si hay discrepancias:** usar `Ajustes → Importar → Ver historial → Revertir lote` antes de agregar datos reales

7. **Solo una vez que los datos se ven correctos en desarrollo**, repetir el proceso en producción

#### Datos NO importados (ingresar manualmente)

- Configuración de empresa: logo, nombre fiscal, RNC, dirección
- Prefijos de numeración (si difieren de los defaults)
- Almacenes (Rodemsa, Global Storage, Antillean) → ya sembrados en 0042
- Tipos de cargo → ya sembrados en 0014/0029
- Miembros del equipo → invitar por correo desde Ajustes → Equipo
- Credenciales ERP (ADM Cloud) → Ajustes → Integración

---

## 4. Cómo restaurar un respaldo

### 4.1 Desde el Dashboard de Supabase

1. Dashboard → Database → Backups
2. Seleccionar el snapshot deseado (máx. 7 días atrás en Plan Pro)
3. Click "Restore" → confirmar
4. Tiempo de restauración: ~10–30 minutos
5. La base de datos queda en modo solo lectura durante el proceso
6. Después de restaurar, correr los tests: `psql "$DATABASE_URL" -f supabase/tests/00_rls_completeness.sql`

### 4.2 Restauración con PITR (Point-in-Time Recovery)

Para recuperar un estado específico (ej. antes de un import erróneo):
1. Dashboard → Database → Backups → Point-in-Time Recovery
2. Seleccionar timestamp exacto
3. Confirmar y esperar

### 4.3 Backup manual pre-migración

```bash
# Antes de aplicar cualquier migración en producción:
export DATABASE_URL="postgresql://postgres:<password>@db.<proyecto>.supabase.co:5432/postgres"
supabase db dump --db-url "$DATABASE_URL" -f "backup_$(date +%Y%m%d_%H%M%S).sql"

# Guardar en almacenamiento seguro fuera del repo (nunca hacer git add de este archivo)
```

### 4.4 Revertir la importación de datos

Si se importó un CSV con datos incorrectos:
1. Ajustes → Importar → Ver historial de importaciones
2. Encontrar el lote por nombre de archivo y fecha
3. Click "Revertir lote" — elimina solo los registros creados por ese lote (no afecta datos existentes)
4. Confirmar en el diálogo

---

## 5. A quién avisar si algo falla

### 5.1 Cadena de escalamiento

| Nivel | Responsable | Acción |
|-------|------------|--------|
| L1 — Aplicación | Equipo técnico Clickargo | Revisar logs en Sentry, Vercel logs |
| L2 — Base de datos | Equipo técnico Clickargo | Supabase SQL Editor, audit_log |
| L3 — Infraestructura | Supabase Support | https://supabase.com/support |
| L4 — Cliente | Box To Go | Notificar ETA de recuperación |

### 5.2 Contactos de emergencia

- **Supabase Support:** https://supabase.com/support (incluir Project ID y timestamp del incidente)
- **Sentry:** Alertas automáticas configuradas en `NEXT_PUBLIC_SENTRY_DSN`
- **Vercel:** Dashboard → proyecto → Deployments → ver logs en tiempo real

### 5.3 Logs y observabilidad

```bash
# Ver logs de Vercel en tiempo real (requiere Vercel CLI)
vercel logs --follow

# Buscar errores en audit_log (últimas 2 horas)
SELECT * FROM public.audit_log
WHERE created_at > now() - interval '2 hours'
  AND action = 'DELETE'
ORDER BY created_at DESC LIMIT 50;

# Buscar eventos de seguridad recientes
SELECT * FROM public.security_events
WHERE created_at > now() - interval '24 hours'
ORDER BY created_at DESC;
```

### 5.4 Procedimiento de incidente

1. **Detectar:** Alerta Sentry / reporte de usuario
2. **Comunicar:** Notificar al cliente ETA de resolución (máx. 15 min de respuesta)
3. **Contener:** Si es pérdida de datos → activar PITR al timestamp anterior al incidente
4. **Resolver:** Aplicar fix o restaurar backup
5. **Post-mortem:** Documento en 48h con causa raíz, impacto y medidas preventivas

---

## 6. Checklist de GO LIVE

```
PRE-DEPLOY (un día antes):
[ ] Supabase en Plan Pro (PITR habilitado)
[ ] Todos los buckets de Storage creados con políticas correctas
[ ] Auth Hook configurado (bloqueo de registro automático)
[ ] Variables de entorno en Vercel configuradas y verificadas
[ ] Claves rotadas (service_role, anon, ENCRYPTION_KEY, etc.)
[ ] Backup manual de la BD de staging tomado
[ ] DIAGNÓSTICO-CIERRE.md §11 completado (12 pasos manuales)

MIGRACIÓN:
[ ] `supabase db dump` de producción vacía (pre-migración)
[ ] Aplicar migraciones 0001–0046 en orden: `supabase db push`
[ ] Correr T23_cierre9.sql y verificar "TODOS LOS TESTS PASARON"
[ ] Seed del tenant Box To Go: ejecutar `admin_create_tenant()` vía SQL Editor

DATOS:
[ ] Importar CSV de Linbis en staging (verificar conteos vs Linbis)
[ ] Revisar 20 registros al azar (clientes, embarques, cotizaciones)
[ ] Confirmar que NO hay datos reales de Box To Go en staging antes del go-live
[ ] Importar CSV verificado en producción

VERIFICACIÓN POST-DEPLOY:
[ ] Smoke test manual: login → embarques → cotizaciones → prefacturas → reportes
[ ] Verificar que el primer usuario puede iniciar sesión y completar MFA
[ ] Verificar que el portal del cliente muestra un tracking link de prueba
[ ] Verificar que el correo de invitación llega (Resend + dominio verificado)
[ ] Verificar que el cron de tracking funciona: GET /api/cron/tracking con Bearer token
[ ] Verificar que Sentry captura un error de prueba (throw new Error("test") en /api/health)

SIGN-OFF:
[ ] Responsable técnico Clickargo: _________________ Fecha: _______
[ ] Responsable Box To Go: _________________ Fecha: _______
```

---

*Documento generado: 2026-11-29. Revisar y actualizar en cada ciclo de release.*
