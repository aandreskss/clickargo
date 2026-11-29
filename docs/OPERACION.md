# Guía de Operación — Clickargo

## Variables de entorno

### Web (Next.js / Vercel)

| Variable | Descripción | Requerida |
|----------|-------------|-----------|
| `NEXT_PUBLIC_SUPABASE_URL` | URL del proyecto Supabase | Sí |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Clave anon/publishable de Supabase | Sí |
| `SUPABASE_SERVICE_ROLE_KEY` | Clave service_role (solo en Server Actions/Routes) | Sí |
| `NEXT_PUBLIC_ROOT_DOMAIN` | Dominio raíz para subdominios de tenant (ej. `clickargo.app`) | Sí |
| `NEXT_PUBLIC_SENTRY_DSN` | DSN de Sentry para monitoreo de errores | Recomendado |
| `SENTRY_AUTH_TOKEN` | Token de Sentry para source maps en CI/CD | Recomendado |
| `RESEND_API_KEY` | API key de Resend para envío de emails | Para emails |
| `RESEND_FROM_EMAIL` | Dirección de remitente (ej. `noreply@clickargo.app`) | Para emails |
| `RESEND_FROM_NAME` | Nombre del remitente (ej. `Clickargo`) | Para emails |
| `UPSTASH_REDIS_REST_URL` | URL de Upstash Redis para rate limiting | Para rate limit |
| `UPSTASH_REDIS_REST_TOKEN` | Token de Upstash Redis | Para rate limit |
| `NEXT_PUBLIC_TERMINAL49_WEBHOOK_SECRET` | Secret del webhook de Terminal49 | Para tracking |

### Supabase

Configurar en el dashboard de Supabase (Auth → Settings):

- **Leaked passwords protection:** Activar
- **Email confirmation:** Activar (Require email confirmation)
- **Password policy:** Mínimo 8 caracteres, una mayúscula, un número
- **MFA:** Activar TOTP (configurado en Fase S)

---

## Despliegue inicial

### 1. Supabase (producción)

```bash
# Clonar y vincular al proyecto de producción
supabase link --project-ref <TU_REF_DE_PROD>

# Aplicar todas las migraciones
supabase db push

# Verificar con tests
supabase db test

# Cargar datos demo (empresa ficticia)
supabase db seed
```

### 2. Vercel

1. Conectar repositorio en vercel.com/new
2. Framework: Next.js — Root Directory: `web/`
3. Configurar variables de entorno para el entorno `production`
4. Configurar dominio wildcard: `*.clickargo.app` → apunta al deployment
5. En DNS del dominio: `A` record para `clickargo.app` + `CNAME *.clickargo.app` → `cname.vercel-dns.com`

### 3. Post-despliegue: Checklist

- [ ] Verificar que `https://clickargo.app` retorna 200
- [ ] Verificar que `https://demo.clickargo.app/login` retorna la página de login del tenant demo
- [ ] Supabase Security Advisor: revisar y resolver todos los WARN+
- [ ] Configurar alertas en Sentry: error rate >1% → notificación inmediata
- [ ] Configurar alertas en Vercel: función timeout >10s → notificación inmediata

---

## Actualización (despliegue de nuevas versiones)

```bash
# 1. Crear backup de producción antes de migrar
supabase db dump --db-url "$PROD_DB_URL" -f backup_$(date +%Y%m%d).sql

# 2. Aplicar nuevas migraciones
supabase db push --linked

# 3. Desplegar a Vercel (auto en push a main, o manual):
vercel --prod
```

---

## Configuración del primer cliente (Box To Go)

Tras el despliegue inicial, ejecutar en la DB de producción:

### Crear tenant
```sql
INSERT INTO public.tenants (id, name, slug, country, status)
VALUES (gen_random_uuid(), 'Box To Go', 'boxtogo', 'DO', 'active');
```

### Insertar prefijos de numeración
```sql
INSERT INTO public.tenant_prefix_config (tenant_id, entity, prefix, next_number)
SELECT id, 'quotes',    'COT', 1 FROM public.tenants WHERE slug = 'boxtogo'
UNION ALL
SELECT id, 'shipments', 'EMB', 1 FROM public.tenants WHERE slug = 'boxtogo';
```

### Crear almacenes
```sql
INSERT INTO public.warehouses (tenant_id, name, country)
SELECT id, 'Rodemsa',         'DO' FROM public.tenants WHERE slug = 'boxtogo'
UNION ALL
SELECT id, 'Global Storage',  'DO' FROM public.tenants WHERE slug = 'boxtogo'
UNION ALL
SELECT id, 'Antillean',       'DO' FROM public.tenants WHERE slug = 'boxtogo';
```

---

## Rotación de secretos

**Cuando rotar:**
- Siempre al pasar de desarrollo a producción
- Si se sospecha de exposición de cualquier clave
- Mínimo cada 12 meses (planificado)

**Proceso:**
1. Generar nueva clave en el proveedor correspondiente
2. Actualizar en Vercel → Environment Variables → Production
3. Re-desplegar (`vercel --prod`)
4. Revocar la clave antigua
5. Verificar que el sistema funciona correctamente

---

## Monitoreo

| Sistema | Qué vigilar | Umbral de alerta |
|---------|------------|-----------------|
| Sentry | Error rate | >1% de requests |
| Sentry | Error nuevo sin handler | Inmediato |
| Vercel | Duración de función | >10s |
| Vercel | Edge errors | >5/min |
| Supabase | Conexiones activas | >80% del límite |
| Supabase | Latencia de queries | >500ms p99 |

---

## Acceso de emergencia (break-glass)

En caso de necesitar acceso de emergencia a la base de datos de producción:

1. Ir a Supabase Dashboard → Database → SQL Editor
2. Usar `SECURITY DEFINER` functions solo si es estrictamente necesario
3. Registrar todo acceso directo en el canal del equipo con motivo y timestamp
4. Post-mortem obligatorio si se modifica datos directamente en producción

---

## Prueba de penetración

Antes del primer cliente real, realizar una auditoría de seguridad externa:

1. Correr los tests de aislamiento de DB: `supabase db test` (T00–T19)
2. Revisar Supabase Security Advisor (cero WARN+ sin documentar)
3. Contratar auditoría externa o usar OWASP ZAP contra el staging
4. Verificar que `fixtures/linbis/` no está en el repositorio: `git ls-files fixtures/linbis/` → vacío
5. Verificar que `service_role` no aparece en código cliente: `grep -r SUPABASE_SERVICE_ROLE_KEY web/src --include="*.tsx"` → sin resultados

---

## Lighthouse — Umbrales de rendimiento

Verificar manualmente con Chrome DevTools (modo mobile, red 4G simulada):

| Página | Performance | Accessibility |
|--------|------------|---------------|
| `/embarques` (lista) | ≥85 | ≥95 |
| `/embarques/[id]` (detalle) | ≥85 | ≥95 |

Referencia: [`docs/RESPALDOS.md`](./RESPALDOS.md) para procedimientos de backup.
