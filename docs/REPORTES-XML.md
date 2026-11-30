# Esquema XML — Exportaciones de Reportes ClicKargo

Todos los reportes pueden exportarse en formato XML añadiendo `?format=xml` a la URL del endpoint de exportación.

## Formato general

```xml
<?xml version="1.0" encoding="UTF-8"?>
<reporte nombre="{slug-del-reporte}" generado="{ISO 8601 timestamp UTC}">
  <fila>
    <{campo1}>{valor}</{campo1}>
    <{campo2}>{valor}</{campo2}>
  </fila>
</reporte>
```

**Notas:**
- Encoding: UTF-8
- Valores nulos se exportan como cadena vacía `""`
- Los nombres de tag derivan del header de columna en minúsculas con espacios/símbolos reemplazados por `_`
- Caracteres especiales XML (`&`, `<`, `>`, `"`) se escapan correctamente
- El atributo `generado` está en UTC ISO 8601

---

## Schemas por reporte

### ventas-mensuales
```xml
<reporte nombre="ventas-mensuales" generado="...">
  <fila>
    <mes>2026-11-01</mes>
    <vendedor>Juan Pérez</vendedor>
    <total_usd>12500.00</total_usd>
    <total_dop>735000.00</total_dop>
    <num__facturas>8</num__facturas>
  </fila>
</reporte>
```

### comisiones
```xml
<reporte nombre="comisiones" generado="...">
  <fila>
    <mes>2026-11-01</mes>
    <vendedor>Juan Pérez</vendedor>
    <comisi_n__>3.50</comisi_n__>
    <venta_usd>12500.00</venta_usd>
    <comisi_n_usd>437.50</comisi_n_usd>
  </fila>
</reporte>
```

### cxc (Cuentas por Cobrar)
```xml
<reporte nombre="cxc" generado="...">
  <fila>
    <n_m__prefactura>PF-000045</n_m__prefactura>
    <cliente>Importaciones ABC</cliente>
    <moneda>USD</moneda>
    <total>3500.00</total>
    <fecha_env_o>2026-10-15</fecha_env_o>
    <d_as_cr_dito>30</d_as_cr_dito>
    <fecha_vencimiento>2026-11-14</fecha_vencimiento>
    <d_as_vencido>15</d_as_vencido>
    <bucket>1-30</bucket>
  </fila>
</reporte>
```

### cxp (Cuentas por Pagar)
```xml
<reporte nombre="cxp" generado="...">
  <fila>
    <proveedor>Freight Lines SA</proveedor>
    <mes>2026-11-01</mes>
    <moneda>USD</moneda>
    <costo_total>8750.00</costo_total>
    <num__embarques>5</num__embarques>
  </fila>
</reporte>
```

### embarques-por-cliente
```xml
<reporte nombre="embarques-por-cliente" generado="...">
  <fila>
    <mes>2026-11-01</mes>
    <cliente>Importaciones ABC</cliente>
    <modo>ocean</modo>
    <direcci_n>import</direcci_n>
    <tipo_serv_>mar_import</tipo_serv_>
    <conteo>12</conteo>
    <entregados>10</entregados>
  </fila>
</reporte>
```

### tramites-aduaneros
```xml
<reporte nombre="tramites-aduaneros" generado="...">
  <fila>
    <embarque>SH-2026-001</embarque>
    <mes>2026-11-01</mes>
    <dir_>import</dir_>
    <hbl_emitido_por>us</hbl_emitido_por>
    <declaraci_n_n_m_>DGA-123456</declaraci_n_n_m_>
    <liquidaci_n_n_m_>LIQ-789</liquidaci_n_n_m_>
    <campos_completos>4</campos_completos>
    <campos_total>5</campos_total>
  </fila>
</reporte>
```

### comparativa-servicios
```xml
<reporte nombre="comparativa-servicios" generado="...">
  <fila>
    <mes>2026-11-01</mes>
    <modo>ocean</modo>
    <dir_>import</dir_>
    <tipo_serv_>mar_import</tipo_serv_>
    <total>25</total>
    <completados>22</completados>
    <entregados_tarde>3</entregados_tarde>
    <avg_d_as_retraso>2.5</avg_d_as_retraso>
  </fila>
</reporte>
```

### prefacturas-por-estado
```xml
<reporte nombre="prefacturas-por-estado" generado="...">
  <fila>
    <mes>2026-11-01</mes>
    <estado>invoiced</estado>
    <moneda>USD</moneda>
    <cantidad>18</cantidad>
    <total_moneda>127500.00</total_moneda>
  </fila>
</reporte>
```

---

## Importar en ADM Cloud

1. Descargar el XML desde ClicKargo (botón **XML** en la página del reporte)
2. En ADM Cloud: **Importar → Desde XML → ClicKargo Schema v1**
3. Mapear los campos según el nombre del tag

## Compatibilidad de versiones

| Versión | Cambio |
|---------|--------|
| v1.0 (Cierre 4) | Schema inicial, 8 reportes nuevos + 4 existentes en CSV |
