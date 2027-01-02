// Generado con `npm run db:pull` a partir de db/migrations. No se edita a mano.
import { bigint, boolean, char, date, integer, jsonb, numeric, pgEnum, pgTable, pgView, primaryKey, smallint, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm"

export const accionBitacora = pgEnum("accion_bitacora", ['Alta', 'Cambio', 'Anulacion', 'Reversion', 'Desactivacion', 'Reactivacion', 'Cierre', 'Reapertura'])
export const ambito = pgEnum("ambito", ['Individual', 'Compartido'])
export const baseCalculoRendimiento = pgEnum("base_calculo_rendimiento", ['SaldoActual', 'SaldoPromedio'])
export const conceptoNomina = pgEnum("concepto_nomina", ['Sueldo', 'Bonos', 'Comisiones', 'Prestaciones', 'ISR', 'IMSS', 'Infonavit', 'Fonacot', 'Pensiones', 'Otras'])
export const estadoCorte = pgEnum("estado_corte", ['Abierto', 'Cerrado', 'Liquidado'])
export const estadoCuentaPorCobrar = pgEnum("estado_cuenta_por_cobrar", ['Pendiente', 'Parcial', 'Cobrada', 'Condonada'])
export const estadoEstadoCuenta = pgEnum("estado_estado_cuenta", ['Estimado', 'Confirmado'])
export const estadoMeta = pgEnum("estado_meta", ['Planeada', 'Activa', 'Pausada', 'Cumplida', 'Cancelada'])
export const estadoPresupuesto = pgEnum("estado_presupuesto", ['Abierto', 'Cerrado'])
export const estadoProducto = pgEnum("estado_producto", ['Activo', 'Inactivo', 'Liquidada'])
export const estadoRegistro = pgEnum("estado_registro", ['Activo', 'Inactivo'])
export const estadoTransaccion = pgEnum("estado_transaccion", ['Planeada', 'Confirmada', 'Anulada'])
export const estrategiaAportacion = pgEnum("estrategia_aportacion", ['Programada', 'Libre'])
export const fuenteFinanciamiento = pgEnum("fuente_financiamiento", ['Nomina', 'Freelance', 'Rendimientos', 'Bono', 'IngresoExtraordinario', 'Cualquiera'])
export const fuenteTipoCambio = pgEnum("fuente_tipo_cambio", ['Manual', 'BanxicoFIX'])
export const modalidadDeuda = pgEnum("modalidad_deuda", ['PagoMinimo', 'PagoObjetivo', 'Liquidacion'])
export const modalidadTarjeta = pgEnum("modalidad_tarjeta", ['Fisica', 'Digital'])
export const modeloRendimiento = pgEnum("modelo_rendimiento", ['SaldoTotalCuenta', 'SaldoDisponible', 'ApartadosIndividuales', 'NoAplica'])
export const modoRepartoReversion = pgEnum("modo_reparto_reversion", ['Proporcional', 'PrimeroTerceros', 'SoloPagador', 'Manual'])
export const moneda = pgEnum("moneda", ['MXN', 'USD'])
export const motivo = pgEnum("motivo", ['NecesidadBasica', 'Trabajo', 'Salud', 'Educacion', 'CompromisoFinanciero', 'Mantenimiento', 'Emergencia', 'Entretenimiento', 'Impulso', 'Social', 'Inversion', 'Otro'])
export const naturalezaConcepto = pgEnum("naturaleza_concepto", ['Percepcion', 'Deduccion'])
export const necesidad = pgEnum("necesidad", ['Vital', 'Importante', 'Conveniente', 'Prescindible'])
export const origenOcurrencia = pgEnum("origen_ocurrencia", ['Servicio', 'ConceptoPresupuestal', 'Nomina'])
export const periodicidad = pgEnum("periodicidad", ['Semanal', 'Catorcenal', 'Quincenal', 'Mensual', 'Bimestral', 'Trimestral', 'Semestral', 'Anual'])
export const periodicidadRendimiento = pgEnum("periodicidad_rendimiento", ['Diaria', 'Semanal', 'Mensual', 'Otro'])
export const periodoLiquidacion = pgEnum("periodo_liquidacion", ['Semanal', 'Quincenal', 'Mensual'])
export const prioridad = pgEnum("prioridad", ['Alta', 'Media', 'Baja'])
export const resultadoEsperado = pgEnum("resultado_esperado", ['ResolverProblema', 'CumplirObligacion', 'GenerarIngreso', 'Ahorrar', 'Invertir', 'Disfrutar', 'Otro'])
export const rolMiembro = pgEnum("rol_miembro", ['Principal', 'Pareja', 'Otro'])
export const sentidoMeta = pgEnum("sentido_meta", ['Aportacion', 'Retiro'])
export const tipoAviso = pgEnum("tipo_aviso", ['PreventivoDiaMenos3', 'PreventivoDiaLimite', 'Vencido', 'Reaviso'])
export const tipoConceptoPresupuestal = pgEnum("tipo_concepto_presupuestal", ['IngresoEsperado', 'Servicio', 'Deuda', 'AhorroProgramado', 'GastoOperativo'])
export const tipoContraparte = pgEnum("tipo_contraparte", ['Persona', 'Negocio', 'Empresa', 'InstitucionFinanciera', 'Gobierno', 'Organizacion', 'Otro'])
export const tipoContrato = pgEnum("tipo_contrato", ['PlazoFijo', 'Indeterminado'])
export const tipoCuenta = pgEnum("tipo_cuenta", ['Bancaria', 'BilleteraDigital', 'Efectivo'])
export const tipoDecision = pgEnum("tipo_decision", ['Planeada', 'Reactiva', 'Impulsiva'])
export const tipoDependiente = pgEnum("tipo_dependiente", ['Persona', 'Animal'])
export const tipoDeuda = pgEnum("tipo_deuda", ['TarjetaCredito', 'CreditoPersonal', 'Hipotecario', 'Automotriz', 'Nomina', 'Departamental', 'Familiar', 'Amigo', 'Particular', 'MSI', 'Parcializaciones', 'ComprasDiferidas', 'AdelantoNomina', 'AdelantoEfectivo', 'DeudaInterna'])
export const tipoInstitucion = pgEnum("tipo_institucion", ['Banco', 'Fintech', 'CasaDeBolsa', 'Otro'])
export const tipoInversion = pgEnum("tipo_inversion", ['CETES', 'Pagare', 'FondoInversion', 'Acciones', 'ETF', 'Criptomonedas', 'Otro'])
export const tipoProducto = pgEnum("tipo_producto", ['Cuenta', 'Apartado', 'Inversion', 'Deuda'])
export const tipoServicio = pgEnum("tipo_servicio", ['Telecomunicaciones', 'Entretenimiento', 'Vivienda', 'Energia', 'Agua', 'Gas', 'Internet', 'Telefonia', 'Seguros', 'Educacion', 'Salud', 'Financiero', 'Otro'])
export const tipoTarjeta = pgEnum("tipo_tarjeta", ['Debito', 'Credito', 'Adicional'])
export const tipoTransaccion = pgEnum("tipo_transaccion", ['Ingreso', 'Gasto', 'Transferencia', 'Ajuste'])
export const titularidad = pgEnum("titularidad", ['Individual', 'Mancomunada'])

export const adjunto = pgTable("adjunto", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	perfilId: uuid("perfil_id").notNull(),
	transaccionId: uuid("transaccion_id").notNull(),
	nombreArchivo: text("nombre_archivo").notNull(),
	tipoContenido: text("tipo_contenido").notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	tamanoBytes: bigint("tamano_bytes", { mode: "number" }).notNull(),
	rutaAlmacenamiento: text("ruta_almacenamiento").notNull(),
	fechaCarga: timestamp("fecha_carga", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
});

export const apartado = pgTable("apartado", {
	id: uuid().primaryKey().notNull(),
	perfilId: uuid("perfil_id").notNull(),
	tipoProducto: tipoProducto("tipo_producto").default('Apartado').notNull(),
	cuentaPadreId: uuid("cuenta_padre_id").notNull(),
	nombre: text().notNull(),
	saldoActual: numeric("saldo_actual", { precision: 19, scale:  4 }).default('0').notNull(),
});

export const avisoEstadoCuenta = pgTable("aviso_estado_cuenta", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	perfilId: uuid("perfil_id").notNull(),
	estadoCuentaTarjetaId: uuid("estado_cuenta_tarjeta_id").notNull(),
	tipoAviso: tipoAviso("tipo_aviso").notNull(),
	faltaMinimo: numeric("falta_minimo", { precision: 19, scale:  4 }).notNull(),
	fechaEnvio: timestamp("fecha_envio", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
});

export const bitacoraCambio = pgTable("bitacora_cambio", {
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity({ name: "bitacora_cambio_id_seq", startWith: 1, increment: 1, minValue: 1, maxValue: 9223372036854775807, cache: 1 }),
	perfilId: uuid("perfil_id").notNull(),
	entidad: text().notNull(),
	registroId: text("registro_id").notNull(),
	accion: accionBitacora().notNull(),
	campo: text(),
	valorAnterior: jsonb("valor_anterior"),
	valorNuevo: jsonb("valor_nuevo"),
	fechaHora: timestamp("fecha_hora", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	usuarioId: uuid("usuario_id").notNull(),
});

export const categoria = pgTable("categoria", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	perfilId: uuid("perfil_id").notNull(),
	nombre: text().notNull(),
	categoriaPadreId: uuid("categoria_padre_id"),
	nombreNormalizado: text("nombre_normalizado").generatedAlwaysAs(sql`sif.normalizar_nombre(nombre)`),
	aplicaIngreso: boolean("aplica_ingreso").default(false).notNull(),
	aplicaGasto: boolean("aplica_gasto").default(false).notNull(),
	aplicaTransferencia: boolean("aplica_transferencia").default(false).notNull(),
	esBase: boolean("es_base").default(false).notNull(),
	estado: estadoRegistro().default('Activo').notNull(),
	claveBase: text("clave_base"),
});

export const compraMeses = pgTable("compra_meses", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	perfilId: uuid("perfil_id").notNull(),
	deudaId: uuid("deuda_id").notNull(),
	transaccionId: uuid("transaccion_id"),
	descripcion: text(),
	montoTotal: numeric("monto_total", { precision: 19, scale:  4 }).notNull(),
	meses: smallint().notNull(),
	mensualidadesPrevias: smallint("mensualidades_previas").default(0).notNull(),
	fecha: date().notNull(),
	fechaCancelacion: date("fecha_cancelacion"),
	fechaRegistro: timestamp("fecha_registro", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
});

export const compraMesesMensualidad = pgTable("compra_meses_mensualidad", {
	compraMesesId: uuid("compra_meses_id").notNull(),
	numero: smallint().notNull(),
	perfilId: uuid("perfil_id").notNull(),
	fechaCorte: date("fecha_corte").notNull(),
	monto: numeric({ precision: 19, scale:  4 }).notNull(),
});

export const conceptoPresupuestal = pgTable("concepto_presupuestal", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	perfilId: uuid("perfil_id").notNull(),
	presupuestoId: uuid("presupuesto_id").notNull(),
	nombre: text().notNull(),
	tipo: tipoConceptoPresupuestal().notNull(),
	categoriaId: uuid("categoria_id").notNull(),
	miembroId: uuid("miembro_id"),
	montoEsperado: numeric("monto_esperado", { precision: 19, scale:  4 }).notNull(),
	periodicidad: periodicidad().default('Mensual').notNull(),
	prioridad: text(),
	obligatorio: boolean().default(false).notNull(),
	estado: estadoRegistro().default('Activo').notNull(),
	metaFinancieraId: uuid("meta_financiera_id"),
	servicioId: uuid("servicio_id"),
	deudaId: uuid("deuda_id"),
	modalidadDeuda: modalidadDeuda("modalidad_deuda"),
	fechaInicio: date("fecha_inicio"),
	fechaFin: date("fecha_fin"),
	productoId: uuid("producto_id"),
	destinoProductoId: uuid("destino_producto_id"),
});

export const contraparte = pgTable("contraparte", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	perfilId: uuid("perfil_id").notNull(),
	nombre: text().notNull(),
	tipo: tipoContraparte().notNull(),
	alias: text(),
	estado: estadoRegistro().default('Activo').notNull(),
});

export const corteLiquidacion = pgTable("corte_liquidacion", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	perfilId: uuid("perfil_id").notNull(),
	fechaInicio: date("fecha_inicio").notNull(),
	fechaFin: date("fecha_fin").notNull(),
	estado: estadoCorte().default('Abierto').notNull(),
	fechaCierre: timestamp("fecha_cierre", { withTimezone: true, mode: 'string' }),
});

export const corteLiquidacionMiembro = pgTable("corte_liquidacion_miembro", {
	corteLiquidacionId: uuid("corte_liquidacion_id").notNull(),
	miembroId: uuid("miembro_id").notNull(),
	perfilId: uuid("perfil_id").notNull(),
	saldoNeto: numeric("saldo_neto", { precision: 19, scale:  4 }).notNull(),
});

export const corteObligacion = pgTable("corte_obligacion", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	perfilId: uuid("perfil_id").notNull(),
	corteLiquidacionId: uuid("corte_liquidacion_id").notNull(),
	deudorMiembroId: uuid("deudor_miembro_id").notNull(),
	acreedorMiembroId: uuid("acreedor_miembro_id").notNull(),
	monto: numeric({ precision: 19, scale:  4 }).notNull(),
	transaccionId: uuid("transaccion_id").notNull(),
});

export const cuenta = pgTable("cuenta", {
	id: uuid().primaryKey().notNull(),
	perfilId: uuid("perfil_id").notNull(),
	tipoProducto: tipoProducto("tipo_producto").default('Cuenta').notNull(),
	nombre: text().notNull(),
	tipoCuenta: tipoCuenta("tipo_cuenta").notNull(),
	institucionFinancieraId: uuid("institucion_financiera_id"),
	saldoActual: numeric("saldo_actual", { precision: 19, scale:  4 }).default('0').notNull(),
	generaRendimiento: boolean("genera_rendimiento").default(false).notNull(),
	tasa: numeric({ precision: 9, scale:  6 }),
	modeloGeneracionRendimiento: modeloRendimiento("modelo_generacion_rendimiento").default('NoAplica').notNull(),
	periodicidadPagoRendimiento: periodicidadRendimiento("periodicidad_pago_rendimiento"),
	baseCalculoRendimiento: baseCalculoRendimiento("base_calculo_rendimiento"),
});

export const cuentaPorCobrar = pgTable("cuenta_por_cobrar", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	perfilId: uuid("perfil_id").notNull(),
	transaccionId: uuid("transaccion_id").notNull(),
	contraparteId: uuid("contraparte_id").notNull(),
	monto: numeric({ precision: 19, scale:  4 }).notNull(),
	fechaCompromiso: date("fecha_compromiso"),
	estado: estadoCuentaPorCobrar().default('Pendiente').notNull(),
	montoCondonado: numeric("monto_condonado", { precision: 19, scale:  4 }),
	fechaCondonacion: date("fecha_condonacion"),
	notas: text(),
});

export const cuentaPorCobrarAjuste = pgTable("cuenta_por_cobrar_ajuste", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	perfilId: uuid("perfil_id").notNull(),
	cuentaPorCobrarId: uuid("cuenta_por_cobrar_id").notNull(),
	transaccionReversionId: uuid("transaccion_reversion_id").notNull(),
	monto: numeric({ precision: 19, scale:  4 }).notNull(),
	fecha: date().notNull(),
});

export const dependiente = pgTable("dependiente", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	perfilId: uuid("perfil_id").notNull(),
	nombre: text().notNull(),
	tipo: tipoDependiente().notNull(),
	estado: estadoRegistro().default('Activo').notNull(),
	notas: text(),
});

export const deuda = pgTable("deuda", {
	id: uuid().primaryKey().notNull(),
	perfilId: uuid("perfil_id").notNull(),
	tipoProducto: tipoProducto("tipo_producto").default('Deuda').notNull(),
	contraparteId: uuid("contraparte_id").notNull(),
	nombre: text().notNull(),
	tipo: tipoDeuda().notNull(),
	montoOriginal: numeric("monto_original", { precision: 19, scale:  4 }).notNull(),
	saldoPendiente: numeric("saldo_pendiente", { precision: 19, scale:  4 }).default('0').notNull(),
	cantidadPagos: integer("cantidad_pagos"),
	fechaOrigen: date("fecha_origen"),
	fechaVencimiento: date("fecha_vencimiento"),
	pagoEsperado: numeric("pago_esperado", { precision: 19, scale:  4 }),
	periodicidad: periodicidad(),
	generaIntereses: boolean("genera_intereses").default(false).notNull(),
	tasa: numeric({ precision: 9, scale:  6 }),
	diaCorte: smallint("dia_corte"),
	diaLimitePago: smallint("dia_limite_pago"),
	limiteCredito: numeric("limite_credito", { precision: 19, scale:  4 }),
	cicloDias: smallint("ciclo_dias"),
	corteReferencia: date("corte_referencia"),
	diasParaPagar: smallint("dias_para_pagar"),
	pagadoAntes: numeric("pagado_antes", { precision: 19, scale:  4 }).default('0').notNull(),
});

export const estadoCuentaTarjeta = pgTable("estado_cuenta_tarjeta", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	perfilId: uuid("perfil_id").notNull(),
	deudaId: uuid("deuda_id").notNull(),
	fechaInicioPeriodo: date("fecha_inicio_periodo").notNull(),
	fechaCorte: date("fecha_corte").notNull(),
	fechaLimitePago: date("fecha_limite_pago").notNull(),
	saldoAlCorte: numeric("saldo_al_corte", { precision: 19, scale:  4 }).notNull(),
	interesesPeriodo: numeric("intereses_periodo", { precision: 19, scale:  4 }).default('0').notNull(),
	limiteCreditoAlCorte: numeric("limite_credito_al_corte", { precision: 19, scale:  4 }),
	pagoMinimoSugerido: numeric("pago_minimo_sugerido", { precision: 19, scale:  4 }).notNull(),
	pagoMinimo: numeric("pago_minimo", { precision: 19, scale:  4 }).notNull(),
	pagoNoGenerarIntereses: numeric("pago_no_generar_intereses", { precision: 19, scale:  4 }),
	saldoBancoAlCorte: numeric("saldo_banco_al_corte", { precision: 19, scale:  4 }),
	estado: estadoEstadoCuenta().default('Estimado').notNull(),
	fechaConfirmacion: timestamp("fecha_confirmacion", { withTimezone: true, mode: 'string' }),
	mensualidadesPeriodo: numeric("mensualidades_periodo", { precision: 19, scale:  4 }).default('0').notNull(),
	mesesPorVencer: numeric("meses_por_vencer", { precision: 19, scale:  4 }).default('0').notNull(),
});

export const etiqueta = pgTable("etiqueta", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	perfilId: uuid("perfil_id").notNull(),
	nombre: text().notNull(),
});

export const gastoEstimadoDependiente = pgTable("gasto_estimado_dependiente", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	perfilId: uuid("perfil_id").notNull(),
	dependienteId: uuid("dependiente_id").notNull(),
	nombre: text().notNull(),
	importeEsperado: numeric("importe_esperado", { precision: 19, scale:  4 }).notNull(),
	periodicidad: periodicidad().notNull(),
	categoriaId: uuid("categoria_id").notNull(),
	esencial: boolean().default(false).notNull(),
	estado: estadoRegistro().default('Activo').notNull(),
});

export const institucionFinanciera = pgTable("institucion_financiera", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	nombre: text().notNull(),
	tipo: tipoInstitucion().notNull(),
	estado: estadoRegistro().default('Activo').notNull(),
});

export const inversion = pgTable("inversion", {
	id: uuid().primaryKey().notNull(),
	perfilId: uuid("perfil_id").notNull(),
	tipoProducto: tipoProducto("tipo_producto").default('Inversion').notNull(),
	nombre: text().notNull(),
	institucionFinancieraId: uuid("institucion_financiera_id"),
	tipo: tipoInversion().notNull(),
	capitalInvertido: numeric("capital_invertido", { precision: 19, scale:  4 }).default('0').notNull(),
	valorActual: numeric("valor_actual", { precision: 19, scale:  4 }).default('0').notNull(),
	fechaValuacion: date("fecha_valuacion"),
	liquidez: text(),
	nivelRiesgo: text("nivel_riesgo"),
});

export const metaFinanciera = pgTable("meta_financiera", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	perfilId: uuid("perfil_id").notNull(),
	miembroId: uuid("miembro_id"),
	nombre: text().notNull(),
	descripcion: text(),
	estado: estadoMeta().default('Planeada').notNull(),
	fechaCreacion: date("fecha_creacion").default(sql`((now() AT TIME ZONE 'America/Mexico_City'`).notNull(),
	fechaObjetivo: date("fecha_objetivo"),
	prioridad: prioridad().default('Media').notNull(),
	montoObjetivo: numeric("monto_objetivo", { precision: 19, scale:  4 }).notNull(),
	montoAcumulado: numeric("monto_acumulado", { precision: 19, scale:  4 }).default('0').notNull(),
	montoFaltante: numeric("monto_faltante", { precision: 19, scale:  4 }).generatedAlwaysAs(sql`GREATEST((monto_objetivo - monto_acumulado), (0)::numeric)`),
	montoExcedente: numeric("monto_excedente", { precision: 19, scale:  4 }).generatedAlwaysAs(sql`GREATEST((monto_acumulado - monto_objetivo), (0)::numeric)`),
	porcentajeAvance: numeric("porcentaje_avance", { precision: 9, scale:  2 }).generatedAlwaysAs(sql`round(((monto_acumulado / NULLIF(monto_objetivo, (0)::numeric)) * (100)::numeric), 2)`),
	fuenteFinanciamiento: fuenteFinanciamiento("fuente_financiamiento").default('Cualquiera').notNull(),
	destinoProductoId: uuid("destino_producto_id"),
	estrategiaAportacion: estrategiaAportacion("estrategia_aportacion").notNull(),
	montoPorAportacion: numeric("monto_por_aportacion", { precision: 19, scale:  4 }),
	periodicidadAportacion: periodicidad("periodicidad_aportacion"),
	fechaInicioAportacion: date("fecha_inicio_aportacion"),
	fechaFinAportacion: date("fecha_fin_aportacion"),
	montoSugerido: numeric("monto_sugerido", { precision: 19, scale:  4 }),
	moneda: moneda().default('MXN').notNull(),
	origenProductoId: uuid("origen_producto_id"),
});

export const miembro = pgTable("miembro", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	perfilId: uuid("perfil_id").notNull(),
	nombre: text().notNull(),
	rol: rolMiembro().notNull(),
	rfc: text(),
	regimenFiscal: text("regimen_fiscal"),
	ocupacion: text(),
	estado: estadoRegistro().default('Activo').notNull(),
});

export const nomina = pgTable("nomina", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	perfilId: uuid("perfil_id").notNull(),
	miembroId: uuid("miembro_id").notNull(),
	empleadorId: uuid("empleador_id").notNull(),
	periodicidad: periodicidad().notNull(),
	metodoPago: text("metodo_pago"),
	cuentaDepositoId: uuid("cuenta_deposito_id"),
});

export const perfilFinanciero = pgTable("perfil_financiero", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	usuarioId: uuid("usuario_id").notNull(),
	nombre: text().notNull(),
	liquidacionActiva: boolean("liquidacion_activa").default(false).notNull(),
	periodoLiquidacion: periodoLiquidacion("periodo_liquidacion"),
	fechaInicioLiquidacion: date("fecha_inicio_liquidacion"),
	estado: estadoRegistro().default('Activo').notNull(),
});

export const presupuesto = pgTable("presupuesto", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	perfilId: uuid("perfil_id").notNull(),
	periodo: char({ length: 7 }).notNull(),
	estado: estadoPresupuesto().default('Abierto').notNull(),
	fechaCreacion: timestamp("fecha_creacion", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
});

export const producto = pgTable("producto", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	perfilId: uuid("perfil_id").notNull(),
	tipoProducto: tipoProducto("tipo_producto").notNull(),
	moneda: moneda().notNull(),
	titularidad: titularidad().notNull(),
	estado: estadoProducto().default('Activo').notNull(),
});

export const productoTitular = pgTable("producto_titular", {
	productoId: uuid("producto_id").notNull(),
	miembroId: uuid("miembro_id").notNull(),
	perfilId: uuid("perfil_id").notNull(),
	porcentaje: numeric({ precision: 5, scale:  2 }).notNull(),
});

export const reciboNomina = pgTable("recibo_nomina", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	perfilId: uuid("perfil_id").notNull(),
	nominaId: uuid("nomina_id").notNull(),
	fecha: date().notNull(),
	netoCalculado: numeric("neto_calculado", { precision: 19, scale:  4 }).default('0').notNull(),
	netoPagado: numeric("neto_pagado", { precision: 19, scale:  4 }).notNull(),
	diferencia: numeric({ precision: 19, scale:  4 }).generatedAlwaysAs(sql`(neto_pagado - neto_calculado)`),
	notaDiferencia: text("nota_diferencia"),
});

export const reciboNominaConcepto = pgTable("recibo_nomina_concepto", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	perfilId: uuid("perfil_id").notNull(),
	reciboNominaId: uuid("recibo_nomina_id").notNull(),
	naturaleza: naturalezaConcepto().notNull(),
	concepto: conceptoNomina().notNull(),
	descripcion: text(),
	monto: numeric({ precision: 19, scale:  4 }).notNull(),
});

export const reglaReparto = pgTable("regla_reparto", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	perfilId: uuid("perfil_id").notNull(),
	vigenteDesde: date("vigente_desde").notNull(),
	predeterminada: boolean().default(false).notNull(),
});

export const reglaRepartoMiembro = pgTable("regla_reparto_miembro", {
	reglaRepartoId: uuid("regla_reparto_id").notNull(),
	miembroId: uuid("miembro_id").notNull(),
	perfilId: uuid("perfil_id").notNull(),
	porcentaje: numeric({ precision: 5, scale:  2 }).notNull(),
});

export const servicio = pgTable("servicio", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	perfilId: uuid("perfil_id").notNull(),
	proveedorId: uuid("proveedor_id").notNull(),
	nombre: text().notNull(),
	tipo: tipoServicio().notNull(),
	fechaContratacion: date("fecha_contratacion"),
	fechaPago: date("fecha_pago").notNull(),
	periodicidad: periodicidad().notNull(),
	metodoPago: text("metodo_pago"),
	importeActual: numeric("importe_actual", { precision: 19, scale:  4 }).notNull(),
	ambitoPredeterminado: ambito("ambito_predeterminado").default('Compartido').notNull(),
	miembroPredeterminadoId: uuid("miembro_predeterminado_id"),
	necesidad: necesidad().notNull(),
	tipoContrato: tipoContrato("tipo_contrato").default('Indeterminado').notNull(),
	fechaFinContrato: date("fecha_fin_contrato"),
	plazoMinimo: text("plazo_minimo"),
	renovacionAutomatica: boolean("renovacion_automatica").default(false).notNull(),
	penalizable: boolean().default(false).notNull(),
	condicionesCancelacion: text("condiciones_cancelacion"),
	metodoCalculoPenalizacion: text("metodo_calculo_penalizacion"),
	estado: estadoRegistro().default('Activo').notNull(),
	productoId: uuid("producto_id"),
	categoriaId: uuid("categoria_id"),
	moneda: moneda().default('MXN').notNull(),
	fechaPagoHecha: boolean("fecha_pago_hecha").default(false).notNull(),
});

export const snapshotApartadoDetalle = pgTable("snapshot_apartado_detalle", {
	snapshotId: uuid("snapshot_id").notNull(),
	apartadoId: uuid("apartado_id").notNull(),
	perfilId: uuid("perfil_id").notNull(),
	saldo: numeric({ precision: 19, scale:  4 }).notNull(),
});

export const snapshotCuentaDetalle = pgTable("snapshot_cuenta_detalle", {
	snapshotId: uuid("snapshot_id").notNull(),
	cuentaId: uuid("cuenta_id").notNull(),
	perfilId: uuid("perfil_id").notNull(),
	saldo: numeric({ precision: 19, scale:  4 }).notNull(),
});

export const snapshotDeudaDetalle = pgTable("snapshot_deuda_detalle", {
	snapshotId: uuid("snapshot_id").notNull(),
	deudaId: uuid("deuda_id").notNull(),
	perfilId: uuid("perfil_id").notNull(),
	saldoPendiente: numeric("saldo_pendiente", { precision: 19, scale:  4 }).notNull(),
});

export const snapshotFinanciero = pgTable("snapshot_financiero", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	perfilId: uuid("perfil_id").notNull(),
	fechaSnapshot: date("fecha_snapshot").notNull(),
	saldoTotalCuentas: numeric("saldo_total_cuentas", { precision: 19, scale:  4 }).notNull(),
	saldoDisponible: numeric("saldo_disponible", { precision: 19, scale:  4 }).notNull(),
	saldoTotalApartados: numeric("saldo_total_apartados", { precision: 19, scale:  4 }).notNull(),
	valorTotalInversiones: numeric("valor_total_inversiones", { precision: 19, scale:  4 }).notNull(),
	saldoTotalDeudas: numeric("saldo_total_deudas", { precision: 19, scale:  4 }).notNull(),
	totalIngresosDia: numeric("total_ingresos_dia", { precision: 19, scale:  4 }).notNull(),
	totalGastosDia: numeric("total_gastos_dia", { precision: 19, scale:  4 }).notNull(),
	totalTransferenciasDia: numeric("total_transferencias_dia", { precision: 19, scale:  4 }).notNull(),
	patrimonioFinanciero: numeric("patrimonio_financiero", { precision: 19, scale:  4 }).notNull(),
	saldoPorCobrarTerceros: numeric("saldo_por_cobrar_terceros", { precision: 19, scale:  4 }).default('0').notNull(),
	saldoPorCobrarMiembros: numeric("saldo_por_cobrar_miembros", { precision: 19, scale:  4 }),
	tipoCambioUsdMxnAplicado: numeric("tipo_cambio_usd_mxn_aplicado", { precision: 18, scale:  6 }),
	tipoCambioEsDeFechaAnterior: boolean("tipo_cambio_es_de_fecha_anterior").default(false).notNull(),
	estadoEmocional: text("estado_emocional"),
	comentarioEmocional: text("comentario_emocional"),
});

export const snapshotInversionDetalle = pgTable("snapshot_inversion_detalle", {
	snapshotId: uuid("snapshot_id").notNull(),
	inversionId: uuid("inversion_id").notNull(),
	perfilId: uuid("perfil_id").notNull(),
	valorActual: numeric("valor_actual", { precision: 19, scale:  4 }).notNull(),
});

export const snapshotMetaFinancieraDetalle = pgTable("snapshot_meta_financiera_detalle", {
	snapshotId: uuid("snapshot_id").notNull(),
	metaFinancieraId: uuid("meta_financiera_id").notNull(),
	perfilId: uuid("perfil_id").notNull(),
	montoAcumulado: numeric("monto_acumulado", { precision: 19, scale:  4 }).notNull(),
	porcentajeAvance: numeric("porcentaje_avance", { precision: 9, scale:  2 }).notNull(),
});

export const snapshotMiembroDetalle = pgTable("snapshot_miembro_detalle", {
	snapshotId: uuid("snapshot_id").notNull(),
	miembroId: uuid("miembro_id").notNull(),
	perfilId: uuid("perfil_id").notNull(),
	patrimonioFinanciero: numeric("patrimonio_financiero", { precision: 19, scale:  4 }).notNull(),
	totalIngresosDia: numeric("total_ingresos_dia", { precision: 19, scale:  4 }).notNull(),
	totalGastosDia: numeric("total_gastos_dia", { precision: 19, scale:  4 }).notNull(),
	saldoPorCobrar: numeric("saldo_por_cobrar", { precision: 19, scale:  4 }).notNull(),
});

export const tarjeta = pgTable("tarjeta", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	perfilId: uuid("perfil_id").notNull(),
	productoId: uuid("producto_id").notNull(),
	titularMiembroId: uuid("titular_miembro_id").notNull(),
	tipoTarjeta: tipoTarjeta("tipo_tarjeta").notNull(),
	modalidad: modalidadTarjeta().notNull(),
	terminacion: char({ length: 4 }).notNull(),
	alias: text(),
	estado: estadoRegistro().default('Activo').notNull(),
});

export const tipoCambio = pgTable("tipo_cambio", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	perfilId: uuid("perfil_id").notNull(),
	fecha: date().notNull(),
	mxnPorUsd: numeric("mxn_por_usd", { precision: 18, scale:  6 }).notNull(),
	fuente: fuenteTipoCambio().default('Manual').notNull(),
});

export const transaccion = pgTable("transaccion", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	perfilId: uuid("perfil_id").notNull(),
	folio: text(),
	fechaRegistro: timestamp("fecha_registro", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	estadoTransaccion: estadoTransaccion("estado_transaccion").notNull(),
	fechaEsperada: date("fecha_esperada"),
	fechaReal: date("fecha_real"),
	montoEsperado: numeric("monto_esperado", { precision: 19, scale:  4 }),
	montoReal: numeric("monto_real", { precision: 19, scale:  4 }),
	montoDestino: numeric("monto_destino", { precision: 19, scale:  4 }),
	fechaConfirmacion: timestamp("fecha_confirmacion", { withTimezone: true, mode: 'string' }),
	fuePlaneada: boolean("fue_planeada").generatedAlwaysAs(sql`((fecha_esperada IS NOT NULL) AND (monto_esperado IS NOT NULL))`),
	moneda: moneda().notNull(),
	tipoCambioAplicado: numeric("tipo_cambio_aplicado", { precision: 18, scale:  6 }),
	tipo: tipoTransaccion().notNull(),
	categoriaId: uuid("categoria_id"),
	productoOrigenId: uuid("producto_origen_id"),
	productoDestinoId: uuid("producto_destino_id"),
	tarjetaId: uuid("tarjeta_id"),
	contraparteId: uuid("contraparte_id"),
	ambito: ambito(),
	responsableMiembroId: uuid("responsable_miembro_id"),
	conceptoPresupuestalId: uuid("concepto_presupuestal_id"),
	metaFinancieraId: uuid("meta_financiera_id"),
	servicioId: uuid("servicio_id"),
	dependienteId: uuid("dependiente_id"),
	nominaId: uuid("nomina_id"),
	reciboNominaId: uuid("recibo_nomina_id"),
	cuentaPorCobrarId: uuid("cuenta_por_cobrar_id"),
	corteLiquidacionId: uuid("corte_liquidacion_id"),
	corteAsignadoId: uuid("corte_asignado_id"),
	transaccionRevertidaId: uuid("transaccion_revertida_id"),
	modoRepartoReversion: modoRepartoReversion("modo_reparto_reversion"),
	transaccionCorregidaId: uuid("transaccion_corregida_id"),
	sentidoMeta: sentidoMeta("sentido_meta"),
	origenOcurrencia: origenOcurrencia("origen_ocurrencia"),
	fechaOcurrencia: date("fecha_ocurrencia"),
	ocurrenciaVigente: boolean("ocurrencia_vigente").default(true).notNull(),
	soloReferencia: boolean("solo_referencia").default(false).notNull(),
	motivo: motivo(),
	motivoLibre: text("motivo_libre"),
	tipoDecision: tipoDecision("tipo_decision"),
	necesidadPercibida: necesidad("necesidad_percibida"),
	resultadoEsperado: resultadoEsperado("resultado_esperado"),
	notas: text(),
	capitalRetirado: numeric("capital_retirado", { precision: 19, scale:  4 }),
});

export const transaccionEtiqueta = pgTable("transaccion_etiqueta", {
	transaccionId: uuid("transaccion_id").notNull(),
	etiquetaId: uuid("etiqueta_id").notNull(),
	perfilId: uuid("perfil_id").notNull(),
});

export const transaccionReparto = pgTable("transaccion_reparto", {
	transaccionId: uuid("transaccion_id").notNull(),
	miembroId: uuid("miembro_id").notNull(),
	perfilId: uuid("perfil_id").notNull(),
	porcentaje: numeric({ precision: 5, scale:  2 }),
	monto: numeric({ precision: 19, scale:  4 }),
});

export const usuario = pgTable("usuario", {
	id: uuid().primaryKey().notNull(),
	nombreUsuario: text("nombre_usuario").notNull(),
	nombreParaMostrar: text("nombre_para_mostrar"),
});

export const vwCuentaSaldoDisponible = pgView("vw_cuenta_saldo_disponible", {	perfilId: uuid("perfil_id"),
	cuentaId: uuid("cuenta_id"),
	saldoActual: numeric("saldo_actual", { precision: 19, scale:  4 }),
	saldoApartados: numeric("saldo_apartados"),
	saldoDisponible: numeric("saldo_disponible"),
}).existing();

export const vwDeudaCosto = pgView("vw_deuda_costo", {	perfilId: uuid("perfil_id"),
	deudaId: uuid("deuda_id"),
	pagosNetos: numeric("pagos_netos", { precision: 19, scale:  4 }),
	costo: numeric({ precision: 19, scale:  4 }),
}).existing();

export const vwEstadoCuentaTarjetaPago = pgView("vw_estado_cuenta_tarjeta_pago", {	perfilId: uuid("perfil_id"),
	estadoCuentaTarjetaId: uuid("estado_cuenta_tarjeta_id"),
	deudaId: uuid("deuda_id"),
	pagado: numeric({ precision: 19, scale:  4 }),
	faltaMinimo: numeric("falta_minimo", { precision: 19, scale:  4 }),
	situacion: text(),
}).existing();

export const vwProductoParte = pgView("vw_producto_parte", {	perfilId: uuid("perfil_id"),
	productoId: uuid("producto_id"),
	miembroId: uuid("miembro_id"),
	porcentaje: numeric({ precision: 5, scale:  2 }),
	parte: numeric({ precision: 19, scale:  4 }),
}).existing();

export const vwProductoSaldo = pgView("vw_producto_saldo", {	perfilId: uuid("perfil_id"),
	productoId: uuid("producto_id"),
	tipoProducto: tipoProducto("tipo_producto"),
	nombre: text(),
	moneda: moneda(),
	titularidad: titularidad(),
	estado: estadoProducto(),
	saldo: numeric({ precision: 19, scale:  4 }),
	cuentaPadreId: uuid("cuenta_padre_id"),
}).existing();

export const vwSaldoPorCobrar = pgView("vw_saldo_por_cobrar", {	perfilId: uuid("perfil_id"),
	cuentaPorCobrarId: uuid("cuenta_por_cobrar_id"),
	contraparteId: uuid("contraparte_id"),
	moneda: moneda(),
	saldoPorCobrar: numeric("saldo_por_cobrar", { precision: 19, scale:  4 }),
	aDevolver: numeric("a_devolver", { precision: 19, scale:  4 }),
}).existing();

export const vwTransaccionParteMiembro = pgView("vw_transaccion_parte_miembro", {	perfilId: uuid("perfil_id"),
	transaccionId: uuid("transaccion_id"),
	miembroId: uuid("miembro_id"),
	parte: numeric({ precision: 19, scale:  4 }),
	esCobroTerceros: boolean("es_cobro_terceros"),
}).existing();
