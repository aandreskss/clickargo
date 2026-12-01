export const MSG = {
  // éxitos
  cuenta_guardada:    "Cuenta guardada.",
  cuenta_actualizada: "Cuenta actualizada.",
  cuenta_eliminada:   "Cuenta eliminada.",
  empresa_creada:     "Empresa creada. El dueño recibirá acceso al registrarse.",
  // errores de cuentas
  nombre_obligatorio:   "El nombre es obligatorio.",
  tipo_invalido:        "Tipo de cuenta inválido.",
  id_fiscal_invalido:   "ID fiscal inválido.",
  correo_invalido:      "El correo no parece válido.",
  sin_permiso_crear:    "Tu rol no puede crear cuentas.",
  sin_permiso_editar:   "No tienes permiso para editar.",
  sin_permiso_eliminar: "Solo dueño, administrador o gerente pueden eliminar.",
  empresa_suspendida:   "La empresa está suspendida. Contacta a soporte.",
  id_invalido:          "Identificador inválido.",
  // errores de auth
  credenciales_invalidas: "Correo o contraseña incorrectos.",
  correo_existente:       "Ese correo ya tiene cuenta. Inicia sesión.",
  password_corta:         "La contraseña debe tener al menos 12 caracteres.",
  sin_confirmacion:       "Confirma tu correo antes de entrar.",
  revisa_correo:          "Revisa tu correo para confirmar la cuenta y luego inicia sesión.",
  sin_invitacion:         "El registro requiere una invitación válida.",
  invitacion_vencida:     "La invitación ha vencido. Solicita una nueva al administrador.",
  mfa_requerido:          "Esta sección requiere verificación en dos pasos.",
  // errores de slug/empresa
  slug_invalido:    "Subdominio inválido: usa 3–32 letras minúsculas, números o guiones.",
  slug_reservado:   "Ese subdominio está reservado. Elige otro.",
  subdominio_en_uso: "Ese subdominio ya está en uso.",
  // cotizaciones — éxitos
  cotizacion_guardada:    "Cotización guardada.",
  cotizacion_actualizada: "Cotización actualizada.",
  cotizacion_eliminada:   "Cotización eliminada.",
  cotizacion_duplicada:   "Cotización duplicada.",
  cotizacion_enviada:     "Cotización marcada como enviada.",
  cotizacion_aceptada:    "Cotización marcada como aceptada.",
  cotizacion_rechazada:   "Cotización marcada como rechazada.",
  // cotizaciones — errores
  cliente_obligatorio:    "Debes seleccionar un cliente.",
  servicio_obligatorio:   "El tipo de servicio es obligatorio.",
  lineas_obligatorias:    "Debe haber al menos una línea de servicio.",
  precio_invalido:        "El precio no puede ser negativo.",
  cantidad_invalida:      "La cantidad debe ser mayor que cero.",
  estado_invalido:        "Cambio de estado no permitido.",
  cotizacion_no_editable: "Solo se pueden editar cotizaciones en borrador.",
  // equipo
  invitacion_enviada:         "Invitación enviada.",
  invitacion_ya_pendiente:    "Ya hay una invitación pendiente para ese correo.",
  invitacion_limite:          "Límite de invitaciones alcanzado. Intenta en una hora.",
  rol_cambiado:               "Rol actualizado.",
  miembro_desactivado:        "Miembro desactivado.",
  miembro_reactivado:         "Miembro reactivado.",
  miembro_eliminado:          "Miembro eliminado.",
  costos_actualizados:        "Acceso a costos actualizado.",
  ultimo_owner:               "No puedes dejar la empresa sin dueño.",
  no_auto_degradar:           "No puedes cambiar tu propio rol.",
  // ajustes de empresa
  ajustes_guardados:          "Ajustes guardados.",
  logo_subido:                "Logo actualizado.",
  logo_muy_grande:            "El logo no puede superar 2 MB.",
  logo_tipo_invalido:         "Solo se permiten imágenes PNG, JPG o WebP.",
  logo_firma_invalida:        "El archivo no es una imagen válida.",
  // numeración
  contador_actualizado:       "Numeración actualizada.",
  // tipos de cargo
  cargo_guardado:             "Tipo de cargo guardado.",
  cargo_desactivado:          "Tipo de cargo desactivado.",
  cargos_sembrados:           "Cargos por defecto agregados.",
  // embarques — éxitos
  embarque_guardado:         "Embarque guardado.",
  embarque_actualizado:      "Embarque actualizado.",
  embarque_avanzado:         "Etapa actualizada.",
  embarque_cancelado:        "Embarque cancelado.",
  cotizacion_convertida:     "Cotización convertida en embarque.",
  // embarques — errores
  cliente_embarque_obligatorio: "Debes seleccionar un cliente.",
  modo_obligatorio:             "El modo de transporte es obligatorio.",
  etapa_invalida:               "Cambio de etapa no permitido.",
  campos_faltantes_etapa:       "Faltan campos obligatorios para avanzar.",
  embarque_no_editable:         "Este embarque no puede modificarse.",
  razon_obligatoria:            "El motivo es obligatorio para esta acción.",
  sin_permiso_avanzar:          "Tu rol no puede realizar este cambio.",
  cotizacion_no_convertible:    "Solo se puede convertir una cotización aceptada.",
  // masters — éxitos
  master_guardado:            "Master guardado.",
  master_actualizado:         "Master actualizado.",
  master_eliminado:           "Master eliminado.",
  house_vinculado:            "Embarque vinculado al master.",
  house_desvinculado:         "Embarque desvinculado del master.",
  tracking_habilitado:        "Tracking activado.",
  tracking_evento_registrado: "Evento de tracking registrado.",
  sugerencia_aceptada:        "Etapa actualizada en los embarques.",
  sugerencia_descartada:      "Sugerencia descartada.",
  // masters — errores
  master_no_encontrado:       "Master no encontrado.",
  master_no_editable:         "Este master no puede modificarse.",
  campos_faltantes_master:    "Faltan campos obligatorios del master.",
  mode_incompatible:          "El embarque no tiene el mismo modo que el master.",
  tracking_no_configurado:    "El tracking está en modo manual. Configura un proveedor para activar el tracking automático.",
  firma_webhook_invalida:     "Firma del webhook inválida.",
  timestamp_webhook_invalido: "El webhook fue rechazado por marca de tiempo fuera de rango.",
  // cargos de embarque — éxitos
  cargo_de_embarque_guardado:    "Cargo registrado.",
  cargo_de_embarque_actualizado: "Cargo actualizado.",
  cargo_de_embarque_eliminado:   "Cargo eliminado.",
  cargos_importados_cotizacion:  "Cargos importados desde la cotización.",
  costo_guardado:                "Costo registrado.",
  costo_actualizado:             "Costo actualizado.",
  costo_eliminado:               "Costo eliminado.",
  tasa_guardada:                 "Tasa de cambio guardada.",
  // cargos de embarque — errores
  cargo_bloqueado_prefactura:    "El cargo ya fue prefacturado y no puede editarse.",
  cargos_obligatorios:           "Debe haber al menos un cargo para prefacturar.",
  sin_permiso_ver_costos:        "Tu rol no tiene acceso a costos internos.",
  cargo_sin_precio:              "El precio unitario debe ser mayor que cero.",
  // prefacturas — éxitos
  prefactura_creada:             "Prefactura generada.",
  prefactura_anulada:            "Prefactura anulada. Los cargos quedaron disponibles.",
  prefactura_enviada:            "Prefactura enviada al sistema ERP.",
  factura_registrada:            "Número de factura registrado.",
  credenciales_erp_guardadas:    "Credenciales ERP guardadas.",
  // prefacturas — errores
  prefactura_no_editable:        "Una prefactura confirmada no puede modificarse.",
  prefactura_ya_anulada:         "La prefactura ya fue anulada.",
  prefactura_ya_facturada:       "Una prefactura ya facturada no puede anularse.",
  prefactura_no_encontrada:      "Prefactura no encontrada.",
  clientes_mezclados:            "Todos los cargos deben ser del mismo cliente para prefacturar.",
  error_erp:                     "No se pudo conectar con el sistema ERP. Intenta de nuevo.",
  erp_no_configurado:            "No hay credenciales ERP configuradas para esta empresa.",
  // documentos adjuntos
  documento_subido:          "Documento subido correctamente.",
  documento_eliminado:        "Documento eliminado.",
  documento_tipo_invalido:    "Solo se permiten PDF, JPEG, PNG o WebP.",
  documento_muy_grande:       "El archivo no puede superar 20 MB.",
  documento_firma_invalida:   "El archivo no es del tipo declarado.",
  // correos
  correo_enviado:             "Correo enviado correctamente.",
  correo_no_configurado:      "Configura el correo de envío en Ajustes → Integración.",
  correo_limite:              "Límite de correos alcanzado. Espera un momento e intenta de nuevo.",
  correo_error:               "No se pudo enviar el correo. Intenta de nuevo.",
  // PDF
  pdf_error:                  "No se pudo generar el PDF.",
  pdf_generado:               "Documento generado y guardado en la pestaña Documentos.",
  // plantillas de documentos
  plantilla_guardada:         "Plantilla de documento actualizada.",
  visibilidad_actualizada:    "Visibilidad del documento actualizada.",
  // almacenaje con terceros
  entrada_registrada:        "Entrada de almacenaje registrada.",
  salida_registrada:         "Salida de almacenaje registrada.",
  cargo_ya_creado:           "El cargo de esta estadía ya fue creado.",
  cargo_almacenaje_creado:   "Cargo de almacenaje creado.",
  almacenaje_eliminado:      "Estadía de almacenaje eliminada.",
  almacenaje_bloqueado:      "No se puede eliminar una estadía que ya tiene cargo creado.",
  fecha_salida_invalida:     "La fecha de salida no puede ser anterior a la fecha de entrada.",
  // portal del cliente
  invitacion_invalida:      "El enlace no es válido o ya venció.",
  portal_sin_acceso:        "No tienes acceso a este recurso.",
  portal_acceso_revocado:   "Acceso al portal revocado.",
  enlace_generado:          "Enlace de seguimiento generado.",
  enlace_revocado:          "Enlace de seguimiento revocado.",
  prefs_guardadas:          "Preferencias de notificación guardadas.",
  notificacion_encolada:    "Notificación enviada. Se procesará en breve.",
  prefs_cliente_guardadas:  "Preferencias actualizadas.",
  notificacion_sin_prefs:   "El cliente no tiene notificaciones habilitadas.",
  // importación CSV
  import_lote_importado:         "Importación completada correctamente.",
  import_lote_revertido:         "Importación deshecha. Los registros fueron eliminados.",
  import_mapeo_guardado:         "Mapeo de columnas guardado.",
  import_sin_permiso:            "Solo dueño o administrador puede importar datos.",
  import_archivo_muy_grande:     "El archivo supera el límite de 10 MB.",
  import_demasiadas_filas:       "El CSV supera el límite de 50 000 filas.",
  import_tipo_invalido:          "Solo se permiten archivos CSV (.csv).",
  import_lote_no_encontrado:     "Lote de importación no encontrado.",
  import_lote_no_importado:      "Este lote no puede deshacerse (no está en estado 'importado').",
  import_sin_datos:              "El CSV no contiene filas de datos.",
  import_error_generico:         "No se pudo completar la importación. Inténtalo de nuevo.",
  // importación de respaldo Linbis (JSON)
  import_json_tipo_invalido:     "Solo se permiten respaldos de Linbis (.json) generados con el extractor.",
  import_json_formato_invalido:  "El archivo no es un respaldo válido de Linbis. Vuelve a generarlo con el extractor.",
  import_json_importado:         "Respaldo de Linbis importado. Revisa los avisos antes de continuar.",
  import_json_revertido:         "Importación del respaldo deshecha. Se eliminaron los registros creados.",
  import_json_no_revertible:     "No se pudo deshacer: hay registros importados que ya se usan en Clickargo.",
  // hoja de costos (M2)
  hoja_creada:               "Hoja de costos creada.",
  hoja_linea_guardada:       "Línea de gasto registrada.",
  hoja_linea_actualizada:    "Línea de gasto actualizada.",
  hoja_linea_eliminada:      "Línea eliminada.",
  hoja_cerrada:              "Hoja de costos cerrada.",
  hoja_reabierta:            "Hoja de costos reabierta.",
  hoja_costos_financieros:   "Costos financieros aplicados.",
  reembolsable_guardado:     "Reembolsable registrado.",
  reembolsable_eliminado:    "Reembolsable eliminado.",
  hoja_cerrada_bloqueada:    "La hoja está cerrada. Reábrela para editar.",
  hoja_no_encontrada:        "Hoja de costos no encontrada.",
  sin_permiso_hoja:          "Tu rol no puede modificar la hoja de costos.",
  // configuración financiera (M2)
  config_financiera_guardada: "Configuración financiera guardada.",
  comision_guardada:          "Comisión de vendedor guardada.",
  // genérico
  sin_permiso_ajustes:           "Solo dueño o administrador puede acceder a los ajustes.",
  error_generico:                "No se pudo completar la acción. Inténtalo de nuevo.",
  // M3 — handlers de aerolínea
  handler_guardado:              "Handler registrado.",
  handler_actualizado:           "Handler actualizado.",
  handler_eliminado:             "Handler eliminado.",
  // M3 — plantillas de naviera
  plantilla_naviera_guardada:    "Plantilla de naviera guardada.",
  plantilla_naviera_eliminada:   "Plantilla de naviera eliminada.",
  linea_plantilla_guardada:      "Línea de plantilla guardada.",
  linea_plantilla_eliminada:     "Línea de plantilla eliminada.",
  plantilla_aplicada:            "Líneas aplicadas a la hoja de costos.",
  // M3 — almacenes V2
  almacen_guardado:              "Almacén guardado.",
  req_doc_guardado:              "Requisito documental registrado.",
  req_doc_eliminado:             "Requisito documental eliminado.",
  autorizacion_guardada:         "Autorización de cliente registrada.",
  autorizacion_revocada:         "Autorización revocada.",
  // M3 — plantillas de documento V2
  version_creada:                "Nueva versión creada.",
  version_activada:              "Versión activada como actual.",
  docx_subido:                   "Plantilla .docx procesada y guardada.",
  docx_muy_grande:               "El archivo .docx no puede superar 5 MB.",
  docx_tipo_invalido:            "Solo se permiten archivos .docx (no .docm ni otros).",
  docx_macros_detectadas:        "El archivo .docx contiene macros u objetos no permitidos.",
  // M3 — catálogo propio y propuestas
  entrada_catalogo_guardada:     "Entrada del catálogo guardada.",
  entrada_catalogo_eliminada:    "Entrada del catálogo eliminada.",
  propuesta_enviada:             "Propuesta enviada al catálogo global.",
  propuesta_aprobada:            "Propuesta aprobada y agregada al catálogo.",
  propuesta_rechazada:           "Propuesta rechazada.",
  // N3 — catálogo propio (validación y propuesta desde entrada propia)
  codigo_formato_invalido:       "Código con formato inválido para este tipo de entrada.",
  entrada_guardada_aviso_global: "Entrada guardada. El código ya existe en el catálogo global; puedes usarlo directamente.",
  propuesta_desde_entrada:       "Propuesta enviada al catálogo global desde tu entrada.",
  propuesta_ya_existe:           "Ya hay una propuesta pendiente para esta entrada.",
  propuesta_fusionada:           "Propuesta fusionada con otra existente.",
  entrada_migrada:               "Entrada migrada al catálogo global correctamente.",
  // M3 — superadmin catálogo global
  aerolinea_guardada:            "Aerolínea guardada.",
  aeropuerto_guardado:           "Aeropuerto guardado.",
  ruta_guardada:                 "Ruta aerolínea-aeropuerto guardada.",
  // N1 — vendedores
  vendedor_guardado:             "Vendedor guardado.",
  vendedor_desactivado:          "Vendedor desactivado.",
  // N1 — referidos
  referido_guardado:             "Referido guardado.",
  referido_desactivado:          "Referido desactivado.",
  referido_cliente_vinculado:    "Cliente vinculado al referido.",
  referido_cliente_desvinculado: "Cliente desvinculado.",
  pago_referido_guardado:        "Pago a referido registrado.",
  pago_referido_pagado:          "Pago marcado como pagado.",
  referido_tiene_pagos:          "No se puede desactivar un referido con pagos registrados.",
  // N1 — config comercial
  config_comercial_guardada:     "Configuración comercial guardada.",
  // N1 — aprobación de hoja de costos
  hoja_enviada_aprobacion:       "Hoja enviada a aprobación.",
  hoja_aprobada:                 "Hoja de costos aprobada y cerrada.",
  hoja_devuelta:                 "Hoja devuelta para corrección.",
  hoja_cargo_admin_eliminado:    "Cargo administrativo eliminado.",
  sin_permiso_aprobar:           "Tu rol no puede aprobar hojas de costos.",
  hoja_no_aprobable:             "Esta hoja no está en estado de aprobación.",
  hoja_autoaprobacion_bloqueada: "El preparador no puede aprobar su propia hoja.",
  referidos_actualizados:        "Acceso a referidos actualizado.",
  aprobador_actualizado:         "Permiso de aprobación actualizado.",
} as const;

export type MsgKey = keyof typeof MSG;

/** Valida que `key` sea un código conocido y devuelve el texto. Si no, devuelve undefined. */
export function decode(key: string | undefined): string | undefined {
  if (!key || !(key in MSG)) return undefined;
  return MSG[key as MsgKey];
}

/** Genera una URL con ?ok=CODE para mensajes de éxito/información. */
export function okUrl(base: string, key: MsgKey): string {
  return `${base}?ok=${key}`;
}

/** Genera una URL con ?error=CODE para mensajes de error. */
export function errUrl(base: string, key: MsgKey): string {
  return `${base}?error=${key}`;
}
