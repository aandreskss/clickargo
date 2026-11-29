# Procedimiento de Respaldos — Clickargo

## Estrategia

| Tipo | Frecuencia | Retención | Responsable |
|------|-----------|-----------|-------------|
| Backup automático Supabase | Diario | 7 días (Plan Pro) | Supabase |
| PITR (Point-in-Time Recovery) | Continuo | 7 días | Supabase |
| Backup manual pre-migración | Antes de cada migración | Indefinido | Equipo técnico |
| Verificación de restauración | Mensual | — | Responsable técnico |

## Backup automático (Supabase)

Supabase realiza snapshots diarios automáticamente en proyectos con plan Pro o superior.

**Ver backups disponibles:**  
Dashboard de Supabase → Database → Backups

**Restaurar desde snapshot:**  
1. Ir a Dashboard → Database → Backups  
2. Seleccionar el punto de restauración deseado  
3. Hacer clic en "Restore"  
4. Confirmar: el proceso dura ~10–30 minutos; la base de datos queda en modo de solo lectura  
5. Verificar la restauración con `supabase db test` en staging

## Backup manual pre-migración

Antes de aplicar cualquier migración en producción:

```bash
# Obtener la cadena de conexión desde Supabase Dashboard → Settings → Database
supabase db dump --db-url "$DATABASE_URL" -f backup_$(date +%Y%m%d_%H%M%S).sql
```

Guardar el archivo en un almacenamiento seguro fuera del repositorio.

## PITR (Point-in-Time Recovery)

Disponible en planes Pro+. Permite restaurar a cualquier momento en los últimos 7 días.

**Usar cuando:** se necesita recuperar un estado intermedio no cubierto por los snapshots diarios.

**Pasos:**  
Dashboard de Supabase → Database → Backups → Point-in-Time Recovery → seleccionar timestamp.

## Verificación mensual

**Checklist mensual (primer lunes del mes):**

- [ ] Confirmar que los backups diarios se están generando (ver lista en Dashboard)
- [ ] Restaurar el backup más reciente en el proyecto de **staging** (nunca en producción)
- [ ] Correr el test suite de DB: `supabase db test`
- [ ] Verificar que los datos de demo estén presentes: buscar tenant "Demo Cargo SRL"
- [ ] Documentar resultado en el canal del equipo con fecha y confirmación

## Contacto de emergencia

En caso de pérdida de datos en producción:  
1. Abrir incidencia en Supabase Support (https://supabase.com/support)  
2. Activar PITR al timestamp anterior al incidente  
3. Notificar a Box To Go del tiempo estimado de recuperación  
4. Post-mortem en 48h con causa raíz y mejoras preventivas
