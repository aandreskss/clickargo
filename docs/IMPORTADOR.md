# Mapeo de columnas Linbis → Clickargo

> **Pendiente:** Completar este documento al inicio de la implementación cuando los CSVs de Linbis estén disponibles en `fixtures/linbis/`.
>
> Los archivos en `fixtures/linbis/` contienen datos reales de Box To Go y están en `.gitignore` — nunca se suben al repositorio.

---

## Cuentas (`accounts`)

| Columna Linbis | Campo interno | Tipo | Notas |
|----------------|---------------|------|-------|
| (a completar)  | name          | text | Requerido |
| (a completar)  | kind          | enum: customer\|carrier\|agent | Requerido |
| (a completar)  | tax_id        | text | Opcional |
| (a completar)  | phone         | text | Opcional |
| (a completar)  | email         | text | Opcional |
| (a completar)  | address       | text | Opcional |
| (a completar)  | external_id   | text | ID en Linbis — para evitar duplicados |

---

## Cotizaciones (`quotes`)

| Columna Linbis | Campo interno | Tipo | Notas |
|----------------|---------------|------|-------|
| (a completar)  | number        | text | Número de cotización |
| (a completar)  | account_id    | uuid | Se busca por external_id del cliente |
| (a completar)  | service_type  | enum | Ver tabla de equivalencias abajo |
| (a completar)  | status        | enum | Ver tabla de equivalencias abajo |
| (a completar)  | currency      | text | USD o DOP |
| (a completar)  | created_at    | date | Fecha de creación |
| (a completar)  | external_id   | text | ID en Linbis |

---

## Embarques (`shipments`)

| Columna Linbis | Campo interno | Tipo | Notas |
|----------------|---------------|------|-------|
| (a completar)  | number        | text | Número de expediente |
| (a completar)  | account_id    | uuid | Se busca por external_id del cliente |
| (a completar)  | service_type  | enum | Ver tabla de equivalencias abajo |
| (a completar)  | stage_key     | text | Ver tabla de equivalencias abajo |
| (a completar)  | mode          | enum: ocean\|air\|land | Modo de transporte |
| (a completar)  | eta           | date | Fecha estimada de arribo |
| (a completar)  | ata           | date | Fecha real de arribo |
| (a completar)  | bl_number     | text | Número de BL/AWB |
| (a completar)  | external_id   | text | ID en Linbis |

---

## Tabla de equivalencias de etapas

| Estado en Linbis | stage_key en Clickargo |
|-----------------|------------------------|
| (a completar)   | booked                 |
| (a completar)   | in_transit             |
| (a completar)   | arrived                |
| (a completar)   | customs                |
| (a completar)   | released               |
| (a completar)   | delivered              |

---

## Tabla de equivalencias de tipos de servicio

| Tipo en Linbis   | service_type en Clickargo |
|-----------------|---------------------------|
| (a completar)   | mar_import                |
| (a completar)   | mar_export                |
| (a completar)   | aire_import               |
| (a completar)   | aire_export               |
| (a completar)   | aduana                    |
| (a completar)   | transporte                |

---

## Instrucciones de uso

1. Colocar los CSV de Linbis en `fixtures/linbis/` (esta carpeta está en `.gitignore`)
2. Ir a **Ajustes → Importar** en la aplicación
3. Seleccionar entidad (Cuentas → Cotizaciones → Embarques, en ese orden)
4. Subir el CSV y mapear las columnas
5. Revisar el preview en modo dry-run
6. Confirmar la importación
7. Si hay errores, descargar el CSV de errores y corregir
