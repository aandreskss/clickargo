# Importador Linbis → Clickargo

Hay dos caminos. **El recomendado es el respaldo JSON**, porque trae las relaciones
(cliente, embarcador, consignatario, naviera, master, cotización de origen) que un CSV por
entidad no puede traer.

| Camino | Qué importa | Relaciones | Dónde |
|---|---|---|---|
| Respaldo JSON (`linbis_json`) | Cuentas, masters, cotizaciones, embarques | Sí | Ajustes → Importar → "Respaldo completo de Linbis" |
| CSV por entidad (`linbis_csv`) | Una entidad por archivo | No (ver limitaciones) | Ajustes → Importar → "Importar desde Linbis (CSV)" |

Ambos usan `external_source = 'linbis_csv'` y `external_id = id interno de Linbis`, así que
re-importar nunca duplica: lo que ya existe se salta.

---

## 1. Generar el respaldo (solo lectura en Linbis)

1. Inicia sesión en `cargo.linbis.com`.
2. Consola del navegador (F12) → pega `scripts/linbis/extraer-linbis.js` → Enter.
3. Se descarga `linbis-respaldo-AAAA-MM-DD.json`.

El extractor solo usa los procedimientos de lectura `account.list`, `quote.list`,
`shipment.list` y `port.search` (los mismos GET que hace la pantalla de Linbis). No crea,
edita ni borra nada allá.

El respaldo es **ligero**: de los ~400 campos por embarque que devuelve Linbis solo guarda los
que usa el importador (~200 KB para Box To Go en vez de 1,2 MB). El límite de subida es 4 MB
(`serverActions.bodySizeLimit` en `next.config.ts`; por defecto Next.js corta en 1 MB).

Linbis envía los decimales (peso, volumen, venta, peso cobrable) como texto (`"1200.50"`). El
extractor los convierte a número y el esquema del importador también acepta ambos formatos.

El archivo trae datos reales de clientes: guárdalo en `fixtures/linbis/` (en `.gitignore`) o
bórralo después de importar.

## 2. Importar

1. Ajustes → Importar → "Respaldo completo de Linbis" → sube el JSON.
2. Vista previa (`/ajustes/importar/linbis/<grupo>`): cantidades por entidad, avisos y
   errores. **Nada se guarda todavía.**
3. "Confirmar importación": inserta en orden **cuentas → masters → cotizaciones → embarques**
   y resuelve las referencias con los uuid recién creados (o con los ya importados antes).
4. "Deshacer todo" (`revert_import_group`): borra en orden inverso. Si una cuenta importada ya
   se usa en algo creado a mano en Clickargo, el FK aborta y no se borra nada.

Requiere la migración `0062_linbis_json_import.sql`.

---

## 3. Mapeo de campos (respaldo JSON)

Código: `web/src/lib/import/linbis-json.ts` (función pura, pruebas en `linbis-json.test.ts`).

### Cuentas (`account.list` → `accounts`)

| Linbis | Clickargo | Regla |
|---|---|---|
| `id` | `external_id` | |
| `type` CUSTOMER/CARRIER/VENDOR/AGENT/OTHER | `kind` | minúsculas; cualquier otro → `other` |
| `name` | `name` | |
| `taxId` + `taxIdType` RNC | `tax_id`, `tax_id_type='RNC'` | solo dígitos; si no tiene 9 u 11, se guarda sin tipo (aviso) para no chocar con el trigger `check_tax_id_format` |
| `taxIdType` TAX_ID / VAT | `'Tax ID'` / `'VAT'` | |
| `email` | `email` | Linbis permite varios separados por coma: el primero válido va a `email`, el resto a `data.linbis.other_emails` |
| `phone` | `phone` | |
| `addresses[0]` | `address` | línea, ciudad, estado, código postal, país |
| `paymentTerm.name` | `credit_days` | CONTADO→0, 15/21/30 días → igual; otro plazo → 0 con aviso |
| `accountNumber`, `legalName`, `roles`, `notes` | `data.linbis.*` | |

### Masters (`shipment.list` con `shipmentClass=MASTER` y `shipmentType=CONSOLIDATION` → `masters`)

| Linbis | Clickargo |
|---|---|
| `shipmentNumber` | `number` |
| `mblNumber` (marítimo) / `mawbNumber` (aéreo) | `master_number` (si falta: el número de expediente, con aviso) |
| `oceanCarrierId` / `airlineId` | `carrier_account_id` |
| `vesselName` / `flightNumber`, `voyageNumber` | `vessel_or_flight`, `voyage` |
| `originPortId`, `destinationPortId` | `origin_port_id`, `destination_port_id` (ver puertos) |
| `etd`, `eta`, `atd`, `ata` | igual (fecha ISO, sin reinterpretar dd/mm) |
| `flowStageCode` | `stage_key` |

Un `MASTER` de tipo `DIRECT` (BL directo, sin houses) se importa como **embarque**, no como master.

### Cotizaciones (`quote.list` → `quotes`)

| Linbis | Clickargo | Regla |
|---|---|---|
| `quoteNumber` | `number` | |
| `customerId` | `account_id` | si el cliente no está en el respaldo → error |
| `mode` + `operationType` | `service_type` | ver tabla de servicios |
| `status` | `status` | DRAFT/SENT/ACCEPTED/EXPIRED/REJECTED/CONVERTED → minúsculas |
| `currencyId` | `currency` | USD/DOP; otra → USD con aviso |
| puertos | `origin`, `destination` | código UN/LOCODE o, si no hay, el nombre |
| `validTo` | `valid_until` | |
| `remarks` | `notes` | |
| piezas, peso, CBM, días de tránsito, `totalSell`, alcance | `data.linbis.*` | |

**No se importan** `totalCost`, `profitMargin` ni `internalNotes`: `data` es visible fuera del
equipo y los costos solo pueden vivir en tablas con `can_see_costs`. Las líneas de cargo
(`chargeLinks`) quedan para una fase 2.

### Embarques (`shipment.list` → `shipments`: houses, masters DIRECT y houses sueltos)

| Linbis | Clickargo | Regla |
|---|---|---|
| `shipmentNumber` | `number` | |
| `billToId` → consignatario (import) / embarcador (export) | `account_id` | primero que exista en el respaldo |
| `shipperId`, `consigneeId`, `notifyPartyId` | `shipper_/consignee_/notify_party_account_id` | |
| `oceanCarrierId` / `airlineId` | `carrier_account_id` | |
| `forwardingAgentId` (solo importación) | `origin_agent_account_id` | |
| `masterId` | `master_id` | |
| `sourceQuoteId` | `quote_id` | |
| `mode` | `mode` | OCEAN→ocean, AIR→air, otro → vacío |
| `operationType` | `direction`, `service_type` | |
| `flowStageCode` | `stage_key` | mismas claves que Clickargo |
| `hblNumber`/`hawbNumber` (house), `mblNumber`/`mawbNumber` (directo) | `bl_number` | |
| `bookingNumber`, `vesselName`/`flightNumber`, `voyageNumber` | igual | |
| `incotermId` | `incoterm` | solo si existe en `incoterms` |
| `freightTerms` PREPAID/COLLECT | `freight_terms` | |
| `pieces`, `grossWeightKg`, `volumeCbm` | `packages` (>0), `weight_kg`, `volume_cbm` | |
| `etd`, `eta`, `atd`, `ata` | igual | |
| expediente, clase, tipo, nivel de servicio, peso cobrable | `data.linbis.*` | sin costos ni utilidad |

### Servicios

| `mode` / `operationType` | `service_type` |
|---|---|
| OCEAN + IMPORT | `mar_import` |
| OCEAN + EXPORT | `mar_export` |
| AIR + IMPORT | `aire_import` |
| AIR + EXPORT | `aire_export` |
| GROUND o DOMESTIC | `transporte` |
| CROSS_TRADE | `mar_export` / `aire_export` (con aviso) |

### Etapas

`flowStageCode` de Linbis usa las mismas claves que `stage_definitions`: BOOKED→`booked`,
PICKED_UP→`picked_up`, AT_ORIGIN→`at_origin`, IN_TRANSIT→`in_transit`, AT_DESTINATION→
`at_destination`, OUT_FOR_DELIVERY→`out_for_delivery`, DELIVERED→`delivered`,
COMPLETED→`completed`, CANCELLED→`cancelled`. Cualquier otra → `booked`.

### Puertos

Linbis usa UN/LOCODE como id, salvo puertos creados a mano (id interno). La migración 0062
siembra en `ports` los 49 códigos que usa Box To Go y faltaban. Los puertos manuales se
traducen con `CUSTOM_PORT_ALIASES` (RIO HAINA→DOHAI, PUERTO PLATA→DOPOP, GENOVA→ITGOA, …); si no
hay alias, el puerto queda vacío, el nombre se guarda en `data.linbis` y sale un aviso
(hoy solo DAJABON).

---

## 4. Primera importación real (30-nov-2026)

Importado en producción (`logistica-saas`) desde la app, lote `linbis_json`:

- 213 cuentas, 14 masters, 92 cotizaciones, 45 embarques → **0 errores**
- 14 houses enlazados a su master, 30 embarques enlazados a su cotización, 31 con naviera
- Sin notificaciones a clientes
- Avisos: 2 masters sin MBL, 3 cotizaciones cross-trade, 1 puerto "MIA" sin código,
  1 naviera fuera del respaldo, 1 plazo "10 DIAS" (queda en contado)
- Problemas encontrados y corregidos: el respaldo completo (1,2 MB) superaba el límite de 1 MB de
  Server Actions, y los decimales venían como texto

---

## 5. Limitaciones conocidas del importador CSV

Detectadas al revisar `actions/import.ts` y `lib/import/validator.ts`. Por eso se recomienda el
respaldo JSON:

1. **Cotizaciones y embarques nunca se crean**: `account_id` es obligatorio y el CSV no lo
   resuelve. El insert falla y se cuenta como "duplicado".
2. Cualquier error de insert se reporta como "Duplicado — ya existe".
3. El validador no acepta `kind` vendor/other (la BD sí), y acepta `mode: land` y
   `currency: EUR` (la BD no).
4. `parseDate` asume dd/mm/aaaa siempre; una fecha mm/dd (formato EE. UU. de Linbis) se invierte
   en silencio.
5. Los estados en mayúsculas de Linbis (DRAFT, CONVERTED) no pasan el enum.
