-- 0001 · Base: extensiones, esquema de funciones y tipos enumerados
-- Fuente: ModeloRelacional_v0.14.md (Convenciones) y Domain_v0.22.md (catálogos).
-- Convención de nombres: el modelo usa PascalCase (PerfilId, TransaccionCorregidaId);
-- aquí se usa snake_case equivalente (perfil_id, transaccion_corregida_id).
-- Los valores de los enums van sin acentos ni espacios (InstitucionFinanciera, TarjetaCredito);
-- ver docs/adr/0002-orm-drizzle.md, sección "Nombres".

CREATE EXTENSION IF NOT EXISTS btree_gist;  -- EXCLUDE con uuid = y rangos de fechas
CREATE EXTENSION IF NOT EXISTS pgcrypto;    -- gen_random_uuid() (nativo desde PG13; se deja por compatibilidad)

-- Funciones auxiliares del dominio. No hay tablas en este esquema.
CREATE SCHEMA IF NOT EXISTS sif;

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
CREATE TYPE estado_registro           AS ENUM ('Activo', 'Inactivo');
CREATE TYPE rol_miembro               AS ENUM ('Principal', 'Pareja', 'Otro');
CREATE TYPE periodo_liquidacion       AS ENUM ('Semanal', 'Quincenal', 'Mensual');
CREATE TYPE tipo_contraparte          AS ENUM ('Persona', 'Empresa', 'InstitucionFinanciera', 'Gobierno', 'Organizacion', 'Otro');
CREATE TYPE tipo_institucion          AS ENUM ('Banco', 'Fintech', 'CasaDeBolsa', 'Otro');

CREATE TYPE tipo_producto             AS ENUM ('Cuenta', 'Apartado', 'Inversion', 'Deuda');
CREATE TYPE moneda                    AS ENUM ('MXN', 'USD');
CREATE TYPE titularidad               AS ENUM ('Individual', 'Mancomunada');
-- Producto.Estado: Activo/Inactivo para cuentas, apartados e inversiones;
-- una deuda es Activa (= 'Activo') o Liquidada y nunca se desactiva (P-04, P-09).
CREATE TYPE estado_producto           AS ENUM ('Activo', 'Inactivo', 'Liquidada');
CREATE TYPE tipo_cuenta               AS ENUM ('Bancaria', 'BilleteraDigital', 'Efectivo');
CREATE TYPE modelo_rendimiento        AS ENUM ('SaldoTotalCuenta', 'SaldoDisponible', 'ApartadosIndividuales', 'NoAplica');
CREATE TYPE periodicidad_rendimiento  AS ENUM ('Diaria', 'Semanal', 'Mensual', 'Otro');
CREATE TYPE base_calculo_rendimiento  AS ENUM ('SaldoActual', 'SaldoPromedio');
CREATE TYPE tipo_inversion            AS ENUM ('CETES', 'Pagare', 'FondoInversion', 'Acciones', 'ETF', 'Criptomonedas', 'Otro');
-- Deuda.Tipo: el modelo agrupa los valores (Crédito, PréstamoPersonal, CompraFinanciada, Adelanto,
-- DeudaInterna); se guarda la hoja. El grupo lo da sif.grupo_tipo_deuda().
CREATE TYPE tipo_deuda                AS ENUM (
  'TarjetaCredito', 'CreditoPersonal', 'Hipotecario', 'Automotriz', 'Nomina', 'Departamental',
  'Familiar', 'Amigo', 'Particular',
  'MSI', 'Parcializaciones', 'ComprasDiferidas',
  'AdelantoNomina', 'AdelantoEfectivo',
  'DeudaInterna');
CREATE TYPE periodicidad              AS ENUM ('Semanal', 'Catorcenal', 'Quincenal', 'Mensual', 'Bimestral', 'Trimestral', 'Semestral', 'Anual');
CREATE TYPE tipo_tarjeta              AS ENUM ('Debito', 'Credito', 'Adicional');
CREATE TYPE modalidad_tarjeta         AS ENUM ('Fisica', 'Digital');
CREATE TYPE estado_estado_cuenta      AS ENUM ('Estimado', 'Confirmado');
CREATE TYPE tipo_aviso                AS ENUM ('PreventivoDiaMenos3', 'PreventivoDiaLimite', 'Vencido', 'Reaviso');

CREATE TYPE tipo_servicio             AS ENUM ('Telecomunicaciones', 'Entretenimiento', 'Vivienda', 'Energia', 'Agua', 'Gas',
                                               'Internet', 'Telefonia', 'Seguros', 'Educacion', 'Salud', 'Financiero', 'Otro');
CREATE TYPE ambito                    AS ENUM ('Individual', 'Compartido');
CREATE TYPE necesidad                 AS ENUM ('Vital', 'Importante', 'Conveniente', 'Prescindible');
CREATE TYPE tipo_contrato             AS ENUM ('PlazoFijo', 'Indeterminado');
CREATE TYPE tipo_dependiente          AS ENUM ('Persona', 'Animal');

CREATE TYPE naturaleza_concepto       AS ENUM ('Percepcion', 'Deduccion');
CREATE TYPE concepto_nomina           AS ENUM ('Sueldo', 'Bonos', 'Comisiones', 'Prestaciones',
                                               'ISR', 'IMSS', 'Infonavit', 'Fonacot', 'Pensiones', 'Otras');

CREATE TYPE estado_meta               AS ENUM ('Planeada', 'Activa', 'Pausada', 'Cumplida', 'Cancelada');
CREATE TYPE prioridad                 AS ENUM ('Alta', 'Media', 'Baja');
CREATE TYPE fuente_financiamiento     AS ENUM ('Nomina', 'Freelance', 'Rendimientos', 'Bono', 'IngresoExtraordinario', 'Cualquiera');
CREATE TYPE estrategia_aportacion     AS ENUM ('Programada', 'Libre');
CREATE TYPE estado_presupuesto        AS ENUM ('Abierto', 'Cerrado');
CREATE TYPE tipo_concepto_presupuestal AS ENUM ('IngresoEsperado', 'Servicio', 'Deuda', 'AhorroProgramado', 'GastoOperativo');
CREATE TYPE modalidad_deuda           AS ENUM ('PagoMinimo', 'PagoObjetivo', 'Liquidacion');

CREATE TYPE estado_transaccion        AS ENUM ('Planeada', 'Confirmada', 'Anulada');
CREATE TYPE tipo_transaccion          AS ENUM ('Ingreso', 'Gasto', 'Transferencia', 'Ajuste');
CREATE TYPE modo_reparto_reversion    AS ENUM ('Proporcional', 'PrimeroTerceros', 'SoloPagador', 'Manual');
CREATE TYPE sentido_meta              AS ENUM ('Aportacion', 'Retiro');
CREATE TYPE origen_ocurrencia         AS ENUM ('Servicio', 'ConceptoPresupuestal', 'Nomina');
CREATE TYPE motivo                    AS ENUM ('NecesidadBasica', 'Trabajo', 'Salud', 'Educacion', 'CompromisoFinanciero',
                                               'Mantenimiento', 'Emergencia', 'Entretenimiento', 'Impulso', 'Social',
                                               'Inversion', 'Otro');
CREATE TYPE tipo_decision             AS ENUM ('Planeada', 'Reactiva', 'Impulsiva');
CREATE TYPE resultado_esperado        AS ENUM ('ResolverProblema', 'CumplirObligacion', 'GenerarIngreso', 'Ahorrar',
                                               'Invertir', 'Disfrutar', 'Otro');

CREATE TYPE estado_cuenta_por_cobrar  AS ENUM ('Pendiente', 'Parcial', 'Cobrada', 'Condonada');
CREATE TYPE estado_corte              AS ENUM ('Abierto', 'Cerrado', 'Liquidado');
CREATE TYPE fuente_tipo_cambio        AS ENUM ('Manual', 'BanxicoFIX');
CREATE TYPE accion_bitacora           AS ENUM ('Alta', 'Cambio', 'Anulacion', 'Reversion', 'Desactivacion',
                                               'Reactivacion', 'Cierre', 'Reapertura');

-- ---------------------------------------------------------------------------
-- Funciones puras
-- ---------------------------------------------------------------------------

-- Nombre normalizado de una categoría (P1-14): minúsculas, sin acentos, sin espacios al inicio ni al final.
-- translate() es IMMUTABLE, así que sirve en una columna generada (unaccent no lo es).
CREATE FUNCTION sif.normalizar_nombre(t text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT lower(btrim(translate(t, 'ÁÉÍÓÚÜáéíóúüÀÈÌÒÙàèìòù', 'AEIOUUaeiouuAEIOUaeiou')))
$$;

-- Periodos por año de cada periodicidad (X-2).
CREATE FUNCTION sif.periodos_por_anio(p periodicidad) RETURNS integer
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE p
    WHEN 'Semanal'    THEN 52
    WHEN 'Catorcenal' THEN 26
    WHEN 'Quincenal'  THEN 24
    WHEN 'Mensual'    THEN 12
    WHEN 'Bimestral'  THEN 6
    WHEN 'Trimestral' THEN 4
    WHEN 'Semestral'  THEN 2
    WHEN 'Anual'      THEN 1
  END
$$;

-- n-ésima fecha de una ocurrencia desde la fecha original (S-3, X-2). n = 0 es la primera.
-- Se calcula siempre desde la fecha original, nunca desde la ocurrencia anterior.
-- Sumar meses en PostgreSQL ya usa el último día del mes cuando el día no existe (31-ene + 1 mes = 28/29-feb).
-- Quincenal: el día 15 y el último día de cada mes; la primera es la primera de esas fechas >= la original.
CREATE FUNCTION sif.fecha_ocurrencia(fecha_original date, p periodicidad, n integer) RETURNS date
LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE AS $$
DECLARE
  inicio_mes date := date_trunc('month', fecha_original)::date;
  s integer;      -- 0 si la primera es el día 15; 1 si es el último día del mes
  k integer;
  mes date;
BEGIN
  IF n < 0 THEN
    RAISE EXCEPTION 'n debe ser >= 0';
  END IF;
  CASE p
    WHEN 'Semanal'    THEN RETURN fecha_original + 7 * n;
    WHEN 'Catorcenal' THEN RETURN fecha_original + 14 * n;
    WHEN 'Mensual'    THEN RETURN (fecha_original + make_interval(months => n))::date;
    WHEN 'Bimestral'  THEN RETURN (fecha_original + make_interval(months => 2 * n))::date;
    WHEN 'Trimestral' THEN RETURN (fecha_original + make_interval(months => 3 * n))::date;
    WHEN 'Semestral'  THEN RETURN (fecha_original + make_interval(months => 6 * n))::date;
    WHEN 'Anual'      THEN RETURN (fecha_original + make_interval(months => 12 * n))::date;
    WHEN 'Quincenal'  THEN
      s := CASE WHEN extract(day FROM fecha_original) <= 15 THEN 0 ELSE 1 END;
      k := n + s;
      mes := (inicio_mes + make_interval(months => k / 2))::date;
      IF k % 2 = 0 THEN
        RETURN mes + 14;                                              -- día 15
      ELSE
        RETURN (mes + interval '1 month' - interval '1 day')::date;   -- último día del mes
      END IF;
  END CASE;
END
$$;

-- Grupo de un tipo de deuda (el modelo los presenta agrupados).
CREATE FUNCTION sif.grupo_tipo_deuda(t tipo_deuda) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE
    WHEN t IN ('TarjetaCredito','CreditoPersonal','Hipotecario','Automotriz','Nomina','Departamental') THEN 'Credito'
    WHEN t IN ('Familiar','Amigo','Particular') THEN 'PrestamoPersonal'
    WHEN t IN ('MSI','Parcializaciones','ComprasDiferidas') THEN 'CompraFinanciada'
    WHEN t IN ('AdelantoNomina','AdelantoEfectivo') THEN 'Adelanto'
    ELSE 'DeudaInterna'
  END
$$;
