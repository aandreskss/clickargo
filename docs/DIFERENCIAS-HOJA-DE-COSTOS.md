# Diferencias entre la hoja de costos en Excel y el sistema ClicKargo

Este documento registra las discrepancias encontradas al comparar las hojas de costos
reales (Excel) con la lógica implementada en `cost-sheet-math.ts`.

## Discrepancia #1 — Redondeo intermedio del costo total

**Efecto:** El sistema redondea `cost_usd` a 2 decimales antes de calcular el profit,
mientras que Excel mantiene todas las decimales hasta la última operación.

**Fórmula Excel:**
```
profit_excel = sale - SUM(costos)
```

**Fórmula sistema:**
```
cost_usd = round2(SUM(costos))   ← se redondea aquí
profit_usd = round2(sale - cost_usd)
```

**Casos afectados:**

| Caso | Excel profit | Sistema profit | Diferencia |
|------|-------------|----------------|------------|
| CLI-ALFA / Nicaragua export  | 1,300.1656 | 1,300.17 | +0.004  |
| CLI-IOTA / Venezuela (×3)    | 2,740.6685 | 2,740.67 | +0.001  |
| CLI-IOTA / Nicaragua (×2)    | 2,113.931  | 2,113.93 | -0.001  |

**Decisión:** El sistema es correcto para contabilidad (redondeo a 2 decimales es la
práctica estándar). El Excel no redondeaba; esto es consistente con el impacto en las
comisiones (ver #1b a continuación).

### Discrepancia #1b — Comisión calculada sobre profit sin redondear

**Caso validado:** CLI-ALFA / Nicaragua export

| Dato | Excel | Sistema |
|------|-------|---------|
| profit | 1,300.1656 | 1,300.17 |
| comisión (40%) | 520.0662 | 520.07 |
| celda de referencia | R47 | — |

**Decisión:** El sistema calcula la comisión sobre el `profit_usd` ya redondeado.
La diferencia es de centavos; se acepta como el comportamiento correcto.

---

## Discrepancia #2 — Typo en línea AWB de la hoja de aéreo (CLI-BETA)

**Caso:** CLI-BETA / Aéreo (hoja "BETA-AEREO-COURIER")

**Descripción:** La celda de precio unitario dice 75, pero la fórmula `= qty * unit_price`
totaliza 50 en el Excel. Se concluyó que hubo un error tipográfico: el valor correcto
es 75 (confirmado por la descripción "AWB" a tarifa estándar).

| Dato | Excel (erróneo) | Sistema (correcto) |
|------|----------------|-------------------|
| Venta total | 725 USD | 750 USD |
| Profit | 350 USD | 375 USD |

**Acción:** El sistema usa el `unit_price` correcto (75). El Excel tendrá que ser
corregido por el equipo de operaciones.

---

## Discrepancia #3 — Línea R23 sin descripción excluida (CLI-THETA)

**Caso:** CLI-THETA / Libros (hoja "THETA-LIBROS")

**Descripción:** La fila R23 tiene un monto (50 USD) pero no tiene descripción.
El sistema requiere `description NOT NULL CHECK (char_length(description) > 0)`, por lo
que esa línea no puede ingresarse.

| Dato | Excel | Sistema |
|------|-------|---------|
| Venta total | 690 USD | 640 USD |
| Línea excluida | R23 (sin descripción, 50 USD) | — |
| Profit | 203.34 USD (si se usa 640) | 203.34 USD |

**Decisión:** El sistema excluye la línea y la venta queda en 640. Si la línea tiene
un significado operativo, el equipo debe agregarle una descripción antes de ingresarla.

---

## Discrepancia #4 — Typo "32O" en DTHC de CLI-IOTA Nicaragua

**Caso:** CLI-IOTA / Nicaragua (segunda hoja)

**Descripción:** La celda de DTHC en el Excel muestra "32O" (letra O en lugar de cero).
Excel trata este valor como texto y lo excluye del cálculo, lo que resulta en un costo
menor y un profit mayor que el correcto.

| Dato | Excel | Sistema |
|------|-------|---------|
| DTHC | "32O" (texto) | 320 USD (correcto) |
| Profit (aproximado) | 2,113.931+ | 2,113.93 |

**Acción:** El equipo debe verificar el DTHC correcto en la cotización original y usar
320 USD al ingresar la línea en el sistema.

---

## Resumen ejecutivo

| # | Tipo | Impacto | Acción |
|---|------|---------|--------|
| 1 | Redondeo intermedio | Centavos | Aceptado — sistema es estándar contable |
| 1b | Comisión sobre profit redondeado | Centavos | Aceptado — diferencia mínima |
| 2 | Typo en precio AWB | 25 USD diferencia en venta | Corregir en el Excel original |
| 3 | Línea sin descripción excluida | Requiere completar datos | Agregar descripción antes de ingresar |
| 4 | Typo "32O" en celda de costo | Costo subestimado | Verificar y corregir al ingresar |
