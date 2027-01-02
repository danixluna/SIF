-- 0017 · Deudas, estados de cuenta de tarjeta e inversiones (Sprint 3: EP-4 y EP-3 HU-08 y HU-09)
-- Fuente: SIF_Historias_Usuario_MVP_v0.12.md (EP-4, RT-02), Domain_v0.23.md (Deuda, Estado de Cuenta de Tarjeta) y
-- ModeloRelacional_v0.15.md (EstadoCuentaTarjeta, AvisoEstadoCuenta, vw_EstadoCuentaTarjetaPago, vw_DeudaCosto).
-- No agrega tablas. Columna nueva: transaccion.capital_retirado. No cambia ningún saldo ya guardado.
-- Sin SQLSTATE nuevos: SIFP7 (nombre repetido) ahora también cuida inversiones y deudas.

-- ---------------------------------------------------------------------------
-- Categoría base "Intereses", subcategoría de Comisiones (P-03): de ahí salen los intereses de cada estado de cuenta
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION sif.copiar_categorias_base(p_perfil_id uuid) RETURNS void
LANGUAGE sql AS $$
  INSERT INTO categoria (perfil_id, nombre, aplica_ingreso, aplica_gasto, aplica_transferencia, es_base, clave_base)
  SELECT p_perfil_id, b.nombre, b.ing, b.gas, b.tra, true, sif.normalizar_nombre(b.nombre)
  FROM (VALUES
    ('Alimentación',               false, true,  false),
    ('Transporte',                 false, true,  false),
    ('Vivienda',                   false, true,  false),
    ('Servicios',                  false, true,  false),
    ('Salud',                      false, true,  false),
    ('Mascotas',                   false, true,  false),
    ('Educación',                  false, true,  false),
    ('Entretenimiento',            false, true,  false),
    ('Ahorro',                     false, true,  true),
    ('Inversión',                  false, true,  true),
    ('Deuda',                      false, true,  true),
    ('Impuestos',                  false, true,  false),
    ('Comisiones',                 false, true,  false),
    ('Rendimientos',               true,  false, false),
    ('Nómina',                     true,  false, false),
    ('Reembolsos',                 true,  false, false),
    ('Contracargos',               true,  false, false),
    ('Liquidación entre miembros', false, false, true),
    ('Otro',                       true,  true,  true)
  ) AS b(nombre, ing, gas, tra);
  INSERT INTO categoria (perfil_id, nombre, categoria_padre_id, aplica_gasto, es_base, clave_base)
  SELECT p_perfil_id, 'Intereses', c.id, true, true, 'intereses'
    FROM categoria c WHERE c.perfil_id = p_perfil_id AND c.clave_base = 'comisiones'
$$;

-- Perfiles que ya existen: se toma la suya si ya la habían creado; si no, se agrega.
ALTER TABLE categoria DISABLE TRIGGER trg_categoria_clave_fija;
UPDATE categoria h SET es_base = true, clave_base = 'intereses'
  FROM categoria c
 WHERE c.perfil_id = h.perfil_id AND c.id = h.categoria_padre_id AND c.clave_base = 'comisiones'
   AND h.nombre_normalizado = 'intereses' AND h.estado = 'Activo' AND h.aplica_gasto;
ALTER TABLE categoria ENABLE TRIGGER trg_categoria_clave_fija;
INSERT INTO categoria (perfil_id, nombre, categoria_padre_id, aplica_gasto, es_base, clave_base)
SELECT c.perfil_id, 'Intereses', c.id, true, true, 'intereses'
  FROM categoria c
 WHERE c.clave_base = 'comisiones'
   AND NOT EXISTS (SELECT 1 FROM categoria h WHERE h.perfil_id = c.perfil_id AND h.clave_base = 'intereses');

-- ---------------------------------------------------------------------------
-- Signo de un Ajuste en una deuda (RT-02): en destino sube lo que se debe; en origen lo baja
-- ---------------------------------------------------------------------------
-- Hasta 0016 era al revés. Cambiar la regla cambiaría el pasado de una deuda que ya tuviera ajustes.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM transaccion t JOIN deuda d ON d.perfil_id = t.perfil_id AND d.id IN (t.producto_origen_id, t.producto_destino_id)
              WHERE t.tipo = 'Ajuste') THEN
    RAISE EXCEPTION 'Ya hay ajustes en deudas, registrados con el signo anterior: hay que convertirlos antes de esta migración';
  END IF;
END
$$;

-- Igual que en 0009, salvo el Ajuste en una deuda.
CREATE OR REPLACE FUNCTION sif.deltas_transaccion(t transaccion)
RETURNS TABLE (tabla text, registro_id uuid, delta numeric)
LANGUAGE plpgsql STABLE AS $$
DECLARE
  sale numeric := t.monto_real;
  entra numeric := COALESCE(t.monto_destino, t.monto_real);
  lado record;
  pt tipo_producto;
  padre uuid;
  meta uuid := t.meta_financiera_id;
  sentido sentido_meta := t.sentido_meta;
BEGIN
  IF t.estado_transaccion <> 'Confirmada' OR t.solo_referencia THEN
    RETURN;
  END IF;

  FOR lado IN SELECT * FROM (VALUES (t.producto_origen_id, -1::numeric, sale),
                                    (t.producto_destino_id, 1::numeric, entra)) v(producto, signo, monto)
              WHERE v.producto IS NOT NULL LOOP
    SELECT p.tipo_producto INTO pt FROM producto p WHERE p.perfil_id = t.perfil_id AND p.id = lado.producto;
    IF pt = 'Cuenta' THEN
      tabla := 'cuenta'; registro_id := lado.producto; delta := lado.signo * lado.monto; RETURN NEXT;
    ELSIF pt = 'Apartado' THEN
      SELECT a.cuenta_padre_id INTO padre FROM apartado a WHERE a.perfil_id = t.perfil_id AND a.id = lado.producto;
      tabla := 'apartado'; registro_id := lado.producto; delta := lado.signo * lado.monto; RETURN NEXT;
      tabla := 'cuenta'; registro_id := padre; delta := lado.signo * lado.monto; RETURN NEXT;
    ELSIF pt = 'Inversion' THEN
      tabla := 'inversion'; registro_id := lado.producto; delta := lado.signo * lado.monto; RETURN NEXT;
    ELSIF pt = 'Deuda' THEN
      tabla := 'deuda'; registro_id := lado.producto;
      -- El Ajuste se lee sobre lo que se debe (RT-02): en destino lo sube. En lo demás entra o sale dinero.
      delta := CASE WHEN t.tipo = 'Ajuste' THEN lado.signo ELSE -lado.signo END * lado.monto; RETURN NEXT;
    END IF;
  END LOOP;

  IF t.transaccion_revertida_id IS NOT NULL THEN
    SELECT o.meta_financiera_id,
           CASE o.sentido_meta WHEN 'Aportacion' THEN 'Retiro'::sentido_meta
                               WHEN 'Retiro' THEN 'Aportacion'::sentido_meta END
      INTO meta, sentido
      FROM transaccion o WHERE o.perfil_id = t.perfil_id AND o.id = t.transaccion_revertida_id;
  END IF;
  IF meta IS NOT NULL THEN
    tabla := 'meta_financiera'; registro_id := meta;
    delta := CASE sentido WHEN 'Aportacion' THEN t.monto_real ELSE -t.monto_real END;
    RETURN NEXT;
  END IF;
END
$$;

-- Igual que en 0015, salvo el Ajuste que deshace un Gasto o un Ingreso de una deuda.
CREATE OR REPLACE FUNCTION sif.trg_transaccion_reversion() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  o transaccion%ROWTYPE;
  revertido_real numeric(19,4);
  revertido_destino numeric(19,4);
  nueva_moneda moneda;
  mismo_lado boolean;
BEGIN
  IF NEW.transaccion_revertida_id IS NULL THEN
    RETURN NEW;
  END IF;
  -- trg_transaccion_validar (que corre después) fija la moneda; aquí se lee del producto.
  SELECT COALESCE(
           (SELECT moneda FROM producto WHERE perfil_id = NEW.perfil_id AND id = NEW.producto_origen_id),
           (SELECT moneda FROM producto WHERE perfil_id = NEW.perfil_id AND id = NEW.producto_destino_id),
           NEW.moneda)
    INTO nueva_moneda;

  SELECT * INTO o FROM transaccion
   WHERE perfil_id = NEW.perfil_id AND id = NEW.transaccion_revertida_id
   FOR UPDATE;

  IF o.estado_transaccion <> 'Confirmada' THEN
    RAISE EXCEPTION 'Solo se revierte una transacción Confirmada'
      USING ERRCODE = 'SIFR1', DETAIL = format('transaccion_original=%s', o.id);
  END IF;
  IF o.transaccion_revertida_id IS NOT NULL THEN
    RAISE EXCEPTION 'Una reversión no se revierte'
      USING ERRCODE = 'SIFR2', DETAIL = format('transaccion_original=%s', o.id);
  END IF;

  -- Devuelve lo mismo por el camino contrario: los productos de la original, invertidos. Así una transferencia solo se
  -- revierte con otra transferencia (un Ajuste dejaría un lado sin devolver y la daría por revertida).
  -- En una deuda, un Ajuste que deshace un Gasto o un Ingreso va del mismo lado: la compra (origen) subió lo que se debe y un
  -- Ajuste en origen lo baja (RT-02). Un Ajuste deshace a otro Ajuste del lado contrario, como en los demás productos.
  -- Si la original no es del perfil, la rechaza la FK compuesta.
  mismo_lado := NEW.tipo = 'Ajuste' AND o.tipo IN ('Gasto', 'Ingreso')
                AND EXISTS (SELECT 1 FROM deuda WHERE perfil_id = o.perfil_id AND id = COALESCE(o.producto_origen_id, o.producto_destino_id));
  IF o.id IS NOT NULL
     AND ((NEW.producto_origen_id, NEW.producto_destino_id)
            IS DISTINCT FROM (CASE WHEN mismo_lado THEN o.producto_origen_id ELSE o.producto_destino_id END,
                              CASE WHEN mismo_lado THEN o.producto_destino_id ELSE o.producto_origen_id END)
          OR (o.tipo = 'Ajuste' AND NEW.tipo <> 'Ajuste')
          OR NEW.solo_referencia <> o.solo_referencia) THEN
    RAISE EXCEPTION 'La reversión debe mover el dinero de la original en sentido contrario'
      USING ERRCODE = 'SIFR4', DETAIL = format('transaccion_original=%s', o.id);
  END IF;

  SELECT COALESCE(sum(sif.importe_revertido(r.moneda, r.monto_real, r.monto_destino, o.moneda, 'real')), 0),
         COALESCE(sum(sif.importe_revertido(r.moneda, r.monto_real, r.monto_destino, o.moneda, 'destino')), 0)
    INTO revertido_real, revertido_destino
    FROM transaccion r
   WHERE r.perfil_id = o.perfil_id
     AND r.transaccion_revertida_id = o.id
     AND r.estado_transaccion = 'Confirmada'
     AND r.id <> NEW.id;
  revertido_real := revertido_real + sif.importe_revertido(nueva_moneda, NEW.monto_real, NEW.monto_destino, o.moneda, 'real');
  revertido_destino := revertido_destino + sif.importe_revertido(nueva_moneda, NEW.monto_real, NEW.monto_destino, o.moneda, 'destino');

  IF revertido_real > o.monto_real THEN
    RAISE EXCEPTION 'La reversión excede lo que queda por revertir (quedan %)',
      o.monto_real - (revertido_real - sif.importe_revertido(nueva_moneda, NEW.monto_real, NEW.monto_destino, o.moneda, 'real'))
      USING ERRCODE = 'SIFR3', DETAIL = format('transaccion_original=%s', o.id);
  END IF;
  IF o.monto_destino IS NOT NULL AND revertido_destino > o.monto_destino THEN
    RAISE EXCEPTION 'La reversión excede el monto destino que queda por revertir (quedan %)',
      o.monto_destino - (revertido_destino - sif.importe_revertido(nueva_moneda, NEW.monto_real, NEW.monto_destino, o.moneda, 'destino'))
      USING ERRCODE = 'SIFR3', DETAIL = format('transaccion_original=%s', o.id);
  END IF;
  RETURN NEW;
END
$$;

-- ---------------------------------------------------------------------------
-- Capital de una inversión (P1-13)
-- ---------------------------------------------------------------------------
-- Cuánto capital se llevó una venta. Se guarda para poder deshacerla exacto aunque el valor haya cambiado después.
ALTER TABLE transaccion ADD COLUMN capital_retirado numeric(19,4);

CREATE FUNCTION sif.trg_transaccion_capital() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  inv inversion%ROWTYPE;
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.estado_transaccion = 'Confirmada' THEN
    RETURN NEW;  -- trg_transaccion_inmutable cuida que no cambie
  END IF;
  NEW.capital_retirado := NULL;
  IF NEW.estado_transaccion = 'Confirmada' AND NEW.tipo = 'Transferencia' AND NOT NEW.solo_referencia THEN
    SELECT * INTO inv FROM inversion WHERE perfil_id = NEW.perfil_id AND id = NEW.producto_origen_id FOR UPDATE;
    IF FOUND THEN
      NEW.capital_retirado := CASE
        -- Deshacer una compra quita justo lo que se había aportado.
        WHEN NEW.transaccion_revertida_id IS NOT NULL THEN least(NEW.monto_real, inv.capital_invertido)
        WHEN inv.valor_actual > 0 THEN round(inv.capital_invertido * least(NEW.monto_real / inv.valor_actual, 1), 4)
        ELSE 0 END;
    END IF;
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER trg_transaccion_capital
  BEFORE INSERT OR UPDATE ON transaccion
  FOR EACH ROW EXECUTE FUNCTION sif.trg_transaccion_capital();

-- Igual que en 0006, más capital_retirado.
CREATE OR REPLACE FUNCTION sif.trg_transaccion_inmutable() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.estado_transaccion = 'Anulada' THEN
    RAISE EXCEPTION 'Una transacción Anulada no se modifica' USING ERRCODE = 'SIFI1', DETAIL = format('transaccion=%s', OLD.id);
  END IF;
  IF OLD.estado_transaccion = 'Confirmada' THEN
    IF NEW.estado_transaccion <> 'Confirmada' THEN
      RAISE EXCEPTION 'Una transacción Confirmada no se anula: se revierte' USING ERRCODE = 'SIFI2', DETAIL = format('transaccion=%s', OLD.id);
    END IF;
    IF (NEW.tipo, NEW.producto_origen_id, NEW.producto_destino_id, NEW.monto_real, NEW.monto_destino,
        NEW.tipo_cambio_aplicado, NEW.moneda, NEW.fecha_real, NEW.ambito, NEW.responsable_miembro_id,
        NEW.transaccion_revertida_id, NEW.solo_referencia, NEW.capital_retirado)
       IS DISTINCT FROM
       (OLD.tipo, OLD.producto_origen_id, OLD.producto_destino_id, OLD.monto_real, OLD.monto_destino,
        OLD.tipo_cambio_aplicado, OLD.moneda, OLD.fecha_real, OLD.ambito, OLD.responsable_miembro_id,
        OLD.transaccion_revertida_id, OLD.solo_referencia, OLD.capital_retirado) THEN
      RAISE EXCEPTION 'Los datos de una transacción Confirmada no cambian: se revierte y se corrige'
        USING ERRCODE = 'SIFI3', DETAIL = format('transaccion=%s', OLD.id);
    END IF;
    IF NEW.ocurrencia_vigente AND NOT OLD.ocurrencia_vigente THEN
      RAISE EXCEPTION 'Una ocurrencia que dejó de estar vigente no vuelve a estarlo'
        USING ERRCODE = 'SIFI4', DETAIL = format('transaccion=%s', OLD.id);
    END IF;
  END IF;
  RETURN NEW;
END
$$;

-- HU-09: el valor se revisó y no cambió, así que no hay Ajuste, pero la fecha de valuación sí avanza.
CREATE FUNCTION sif.confirmar_valuacion(p_perfil_id uuid, p_inversion_id uuid, p_fecha date) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  previo text := COALESCE(current_setting('sif.aplicando_saldos', true), '');
BEGIN
  PERFORM set_config('sif.aplicando_saldos', 'si', true);
  UPDATE inversion SET fecha_valuacion = greatest(fecha_valuacion, p_fecha) WHERE perfil_id = p_perfil_id AND id = p_inversion_id;
  PERFORM set_config('sif.aplicando_saldos', previo, true);
END
$$;

-- ---------------------------------------------------------------------------
-- Nombres sin repetir, también en inversiones y deudas (RT-06)
-- ---------------------------------------------------------------------------
-- Una tarjeta de crédito en ceros queda Liquidada pero se sigue usando, así que su nombre también cuenta.
CREATE OR REPLACE FUNCTION sif.validar_nombre_producto(p_perfil_id uuid, p_id uuid, p_tipo tipo_producto, p_nombre text) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  otro uuid;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('producto_nombre:' || p_perfil_id || ':' || p_tipo, 0));
  SELECT p.id INTO otro
    FROM producto p
    LEFT JOIN cuenta c   ON c.perfil_id = p.perfil_id AND c.id = p.id
    LEFT JOIN apartado a ON a.perfil_id = p.perfil_id AND a.id = p.id
    LEFT JOIN inversion i ON i.perfil_id = p.perfil_id AND i.id = p.id
    LEFT JOIN deuda d    ON d.perfil_id = p.perfil_id AND d.id = p.id
   WHERE p.perfil_id = p_perfil_id AND p.tipo_producto = p_tipo AND (p.estado = 'Activo' OR d.tipo = 'TarjetaCredito') AND p.id <> p_id
     AND sif.normalizar_nombre(COALESCE(c.nombre, a.nombre, i.nombre, d.nombre)) = sif.normalizar_nombre(p_nombre)
   LIMIT 1;
  IF otro IS NOT NULL THEN
    RAISE EXCEPTION 'Ya hay un producto activo de tipo % con el nombre "%"', p_tipo, p_nombre
      USING ERRCODE = 'SIFP7', DETAIL = format('producto=%s', otro);
  END IF;
END
$$;

CREATE OR REPLACE FUNCTION sif.trg_producto_nombre() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF (SELECT estado FROM producto WHERE perfil_id = NEW.perfil_id AND id = NEW.id) <> 'Inactivo' THEN
    PERFORM sif.validar_nombre_producto(NEW.perfil_id, NEW.id, NEW.tipo_producto, NEW.nombre);
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER trg_producto_nombre BEFORE INSERT OR UPDATE OF nombre ON inversion
  FOR EACH ROW EXECUTE FUNCTION sif.trg_producto_nombre();
CREATE TRIGGER trg_producto_nombre BEFORE INSERT OR UPDATE OF nombre ON deuda
  FOR EACH ROW EXECUTE FUNCTION sif.trg_producto_nombre();

-- Igual que en 0013, con el nombre de una inversión.
CREATE OR REPLACE FUNCTION sif.trg_producto_ciclo() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  saldo numeric;
  lista text;
  nombre_propio text;
  padre uuid;
BEGIN
  SELECT COALESCE(c.saldo_actual, a.saldo_actual, i.valor_actual), COALESCE(c.nombre, a.nombre, i.nombre), a.cuenta_padre_id
    INTO saldo, nombre_propio, padre
    FROM (SELECT NEW.perfil_id AS perfil_id, NEW.id AS id) p
    LEFT JOIN cuenta c    ON c.perfil_id = p.perfil_id AND c.id = p.id
    LEFT JOIN apartado a  ON a.perfil_id = p.perfil_id AND a.id = p.id
    LEFT JOIN inversion i ON i.perfil_id = p.perfil_id AND i.id = p.id;

  IF NEW.estado = 'Inactivo' THEN
    SELECT string_agg(a.nombre, ', ' ORDER BY a.nombre) INTO lista
      FROM apartado a JOIN producto p ON p.perfil_id = a.perfil_id AND p.id = a.id AND p.estado = 'Activo'
     WHERE a.perfil_id = NEW.perfil_id AND a.cuenta_padre_id = NEW.id;
    IF lista IS NOT NULL THEN
      RAISE EXCEPTION 'La cuenta tiene apartados activos' USING ERRCODE = 'SIFP9', DETAIL = lista;
    END IF;
    IF saldo <> 0 THEN
      RAISE EXCEPTION 'El producto tiene saldo (%) y debe quedar en 0 antes de desactivarse (P-09)', saldo
        USING ERRCODE = 'SIFP8', DETAIL = saldo::text;
    END IF;
  ELSE
    IF padre IS NOT NULL THEN
      PERFORM sif.exigir_cuenta_activa(NEW.perfil_id, padre);
    END IF;
    IF nombre_propio IS NOT NULL THEN
      PERFORM sif.validar_nombre_producto(NEW.perfil_id, NEW.id, NEW.tipo_producto, nombre_propio);
    END IF;
  END IF;
  RETURN NEW;
END
$$;

-- ---------------------------------------------------------------------------
-- Cálculos de una deuda
-- ---------------------------------------------------------------------------
-- Pago fijo con el sistema francés (P-13a, S-1, CP-50, CP-83). La tasa es anual y en porcentaje (24 = 24 %); la del periodo no se
-- redondea, solo el pago. Sin intereses, el saldo entre los pagos.
CREATE FUNCTION sif.pago_sugerido(p_saldo numeric, p_tasa numeric, p_periodicidad periodicidad, p_pagos integer) RETURNS numeric
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN COALESCE(p_tasa, 0) = 0 THEN round(p_saldo / p_pagos, 2)
              ELSE round(p_saldo * x.i * power(1 + x.i, p_pagos) / (power(1 + x.i, p_pagos) - 1), 2) END
    FROM (SELECT (p_tasa::numeric(40,30) / 100 / sif.periodos_por_anio(p_periodicidad))::numeric(40,30) AS i) x
$$;

-- Un día del mes; si el mes no lo tiene, el último (P2-04).
CREATE FUNCTION sif.dia_en_mes(p_mes date, p_dia integer) RETURNS date
LANGUAGE sql IMMUTABLE STRICT AS $$
  SELECT date_trunc('month', p_mes::timestamp)::date - 1
         + least(p_dia, extract(day FROM date_trunc('month', p_mes::timestamp) + interval '1 month - 1 day')::integer)
$$;
-- La primera fecha con ese día después de p_fecha, y la última hasta p_fecha (incluida).
CREATE FUNCTION sif.dia_siguiente(p_fecha date, p_dia integer) RETURNS date
LANGUAGE sql IMMUTABLE STRICT AS $$
  SELECT CASE WHEN sif.dia_en_mes(p_fecha, p_dia) > p_fecha THEN sif.dia_en_mes(p_fecha, p_dia)
              ELSE sif.dia_en_mes((date_trunc('month', p_fecha::timestamp) + interval '1 month')::date, p_dia) END
$$;
CREATE FUNCTION sif.dia_anterior(p_fecha date, p_dia integer) RETURNS date
LANGUAGE sql IMMUTABLE STRICT AS $$
  SELECT CASE WHEN sif.dia_en_mes(p_fecha, p_dia) <= p_fecha THEN sif.dia_en_mes(p_fecha, p_dia)
              ELSE sif.dia_en_mes((date_trunc('month', p_fecha::timestamp) - interval '1 month')::date, p_dia) END
$$;
-- EP-4 HU-01, CP-48: el primer día límite después del último corte. Si ya pasó, el del corte que sigue.
CREATE FUNCTION sif.proxima_fecha_pago(p_dia_corte integer, p_dia_limite integer, p_hoy date) RETURNS date
LANGUAGE sql IMMUTABLE STRICT AS $$
  SELECT CASE WHEN x.limite >= p_hoy THEN x.limite
              ELSE sif.dia_siguiente(sif.dia_siguiente(p_hoy, p_dia_corte), p_dia_limite) END
    FROM (SELECT sif.dia_siguiente(sif.dia_anterior(p_hoy, p_dia_corte), p_dia_limite) AS limite) x
$$;

-- vw_DeudaCosto (P1-07): lo pagado de más sobre lo que se recibió. Una disposición posterior (Transferencia que sale de la deuda)
-- también es dinero recibido, y restar lo que sale descuenta las reversiones de los pagos.
CREATE VIEW vw_deuda_costo WITH (security_invoker = true) AS
SELECT d.perfil_id,
       d.id AS deuda_id,
       x.pagos::numeric(19,4) AS pagos_netos,
       (x.pagos + d.saldo_pendiente - d.monto_original)::numeric(19,4) AS costo
  FROM deuda d
 CROSS JOIN LATERAL (
       SELECT COALESCE(sum(CASE WHEN t.producto_destino_id = d.id THEN COALESCE(t.monto_destino, t.monto_real) ELSE -t.monto_real END), 0) AS pagos
         FROM transaccion t
        WHERE t.perfil_id = d.perfil_id AND d.id IN (t.producto_origen_id, t.producto_destino_id)
          AND t.tipo = 'Transferencia' AND t.estado_transaccion = 'Confirmada' AND NOT t.solo_referencia) x;

-- ---------------------------------------------------------------------------
-- Estado de cuenta de una tarjeta de crédito (EP-4 HU-09, PM-01 a PM-08)
-- ---------------------------------------------------------------------------
-- Regla de Banco de México (Circular 13/2011, 2.1), con tope en el saldo.
CREATE FUNCTION sif.pago_minimo_sugerido(p_saldo numeric, p_intereses numeric, p_limite numeric) RETURNS numeric
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN p_saldo <= 0 THEN 0
              ELSE round(least(p_saldo, greatest(0.015 * (p_saldo - p_intereses) + p_intereses, 0.0125 * COALESCE(p_limite, 0))), 2) END
$$;

-- El saldo al corte, los intereses del periodo (menos los que se deshicieron) y si hubo movimientos.
CREATE FUNCTION sif.calcular_estado_cuenta(p_perfil_id uuid, p_deuda_id uuid, p_inicio date, p_corte date)
RETURNS TABLE (saldo numeric, intereses numeric, movimientos boolean)
LANGUAGE sql STABLE AS $$
  SELECT sif.saldo_producto_al(p_perfil_id, p_deuda_id, p_corte),
         greatest(COALESCE(sum(CASE WHEN c.clave_base = 'intereses' AND t.tipo = 'Gasto' THEN t.monto_real
                                    WHEN co.clave_base = 'intereses' AND o.tipo = 'Gasto' THEN -t.monto_real END), 0), 0),
         count(*) > 0
    FROM transaccion t
    LEFT JOIN categoria c   ON c.perfil_id = t.perfil_id AND c.id = t.categoria_id AND t.transaccion_revertida_id IS NULL
    LEFT JOIN transaccion o ON o.perfil_id = t.perfil_id AND o.id = t.transaccion_revertida_id
    LEFT JOIN categoria co  ON co.perfil_id = o.perfil_id AND co.id = o.categoria_id
   WHERE t.perfil_id = p_perfil_id AND p_deuda_id IN (t.producto_origen_id, t.producto_destino_id)
     AND t.estado_transaccion = 'Confirmada' AND NOT t.solo_referencia AND t.fecha_real BETWEEN p_inicio AND p_corte
$$;

-- generarEstadoCuentaTarjeta: los estados de cuenta que faltan hasta p_hoy. Se puede llamar cuantas veces haga falta (CP-72).
CREATE FUNCTION sif.generar_estados_cuenta(p_perfil_id uuid, p_hoy date) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  d deuda%ROWTYPE;
  primera date;
  v_inicio date;
  v_corte date;
  e record;
BEGIN
  FOR d IN SELECT * FROM deuda WHERE perfil_id = p_perfil_id AND tipo = 'TarjetaCredito'
                                 AND dia_corte IS NOT NULL AND dia_limite_pago IS NOT NULL ORDER BY id LOOP
    PERFORM pg_advisory_xact_lock(hashtextextended('estado_cuenta:' || d.id, 0));
    SELECT max(fecha_corte) INTO v_corte FROM estado_cuenta_tarjeta WHERE perfil_id = p_perfil_id AND deuda_id = d.id;
    IF v_corte IS NOT NULL THEN
      v_inicio := v_corte + 1;
      v_corte := sif.dia_siguiente(v_corte, d.dia_corte);
    ELSE
      -- D8, CP-68: el primero es el del corte que sigue al primer movimiento, y empieza después del corte anterior.
      SELECT min(t.fecha_real) INTO primera FROM transaccion t
       WHERE t.perfil_id = p_perfil_id AND d.id IN (t.producto_origen_id, t.producto_destino_id)
         AND t.estado_transaccion = 'Confirmada' AND NOT t.solo_referencia;
      CONTINUE WHEN primera IS NULL;
      v_corte := sif.dia_siguiente(primera - 1, d.dia_corte);
      v_inicio := sif.dia_anterior(v_corte - 1, d.dia_corte) + 1;
    END IF;
    WHILE v_corte <= p_hoy LOOP
      SELECT * INTO e FROM sif.calcular_estado_cuenta(p_perfil_id, d.id, v_inicio, v_corte);
      -- Sin movimientos ni saldo por pagar no hay estado de cuenta.
      IF e.movimientos OR e.saldo > 0 THEN
        INSERT INTO estado_cuenta_tarjeta (perfil_id, deuda_id, fecha_inicio_periodo, fecha_corte, fecha_limite_pago, saldo_al_corte,
                                           intereses_periodo, limite_credito_al_corte, pago_minimo_sugerido, pago_minimo)
        SELECT p_perfil_id, d.id, v_inicio, v_corte, sif.dia_siguiente(v_corte, d.dia_limite_pago), e.saldo, e.intereses, d.limite_credito, m, m
          FROM sif.pago_minimo_sugerido(e.saldo, e.intereses, d.limite_credito) m
        ON CONFLICT DO NOTHING;
      END IF;
      v_inicio := v_corte + 1;
      v_corte := sif.dia_siguiente(v_corte, d.dia_corte);
    END LOOP;
  END LOOP;
END
$$;

-- PM-08: un movimiento tardío cambia los que siguen Estimados, desde su fecha. Un Confirmado es una foto y no cambia.
CREATE FUNCTION sif.recalcular_estados_cuenta(p_perfil_id uuid, p_deuda_id uuid, p_desde date) RETURNS void
LANGUAGE sql AS $$
  UPDATE estado_cuenta_tarjeta x
     SET saldo_al_corte = n.saldo, intereses_periodo = n.intereses, pago_minimo_sugerido = n.minimo, pago_minimo = n.minimo
    FROM (SELECT e.id, c.saldo, c.intereses, sif.pago_minimo_sugerido(c.saldo, c.intereses, e.limite_credito_al_corte) AS minimo
            FROM estado_cuenta_tarjeta e
           CROSS JOIN LATERAL sif.calcular_estado_cuenta(e.perfil_id, e.deuda_id, e.fecha_inicio_periodo, e.fecha_corte) c
           WHERE e.perfil_id = p_perfil_id AND e.deuda_id = p_deuda_id AND e.estado = 'Estimado' AND e.fecha_corte >= p_desde) n
   WHERE x.perfil_id = p_perfil_id AND x.id = n.id
     AND (x.saldo_al_corte, x.intereses_periodo, x.pago_minimo_sugerido) IS DISTINCT FROM (n.saldo, n.intereses, n.minimo)
$$;

-- Igual que en 0009, con el capital exacto al deshacer y los estados de cuenta.
CREATE OR REPLACE FUNCTION sif.aplicar_transaccion(t transaccion) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  d record;
  o transaccion%ROWTYPE;
  saldo_padre numeric;
  revertido numeric;
  previo text := COALESCE(current_setting('sif.aplicando_saldos', true), '');
  cxc uuid;
BEGIN
  PERFORM set_config('sif.aplicando_saldos', 'si', true);

  -- Inversión (P1-13): una compra (Transferencia que entra) suma capital y una venta o retiro (Transferencia que sale) resta
  -- lo que calculó trg_transaccion_capital. Deshacer una venta devuelve el capital que quitó, no el monto.
  -- Ajustes, comisiones y rendimientos no lo tocan.
  IF NOT t.solo_referencia AND t.tipo = 'Transferencia' THEN
    SELECT * INTO o FROM transaccion WHERE perfil_id = t.perfil_id AND id = t.transaccion_revertida_id;
    UPDATE inversion
       SET capital_invertido = capital_invertido
             + CASE WHEN o.capital_retirado IS NULL THEN COALESCE(t.monto_destino, t.monto_real)
                    ELSE round(o.capital_retirado * COALESCE(t.monto_destino, t.monto_real) / o.monto_real, 4) END
     WHERE perfil_id = t.perfil_id AND id = t.producto_destino_id;
    UPDATE inversion SET capital_invertido = capital_invertido - COALESCE(t.capital_retirado, 0)
     WHERE perfil_id = t.perfil_id AND id = t.producto_origen_id;
    o := NULL;
  END IF;
  -- Valuación (I-2): un Ajuste sobre una inversión que no es reversión fija la fecha de valuación en su FechaReal.
  IF t.tipo = 'Ajuste' AND t.transaccion_revertida_id IS NULL THEN
    UPDATE inversion SET fecha_valuacion = t.fecha_real
     WHERE perfil_id = t.perfil_id AND id = COALESCE(t.producto_destino_id, t.producto_origen_id);
  END IF;

  -- Saldos.
  FOR d IN SELECT * FROM sif.deltas_transaccion(t) LOOP
    CASE d.tabla
      WHEN 'cuenta' THEN
        UPDATE cuenta SET saldo_actual = saldo_actual + d.delta WHERE perfil_id = t.perfil_id AND id = d.registro_id;
      WHEN 'apartado' THEN
        UPDATE apartado SET saldo_actual = saldo_actual + d.delta WHERE perfil_id = t.perfil_id AND id = d.registro_id;
      WHEN 'inversion' THEN
        UPDATE inversion SET valor_actual = valor_actual + d.delta WHERE perfil_id = t.perfil_id AND id = d.registro_id;
      WHEN 'deuda' THEN
        UPDATE deuda SET saldo_pendiente = saldo_pendiente + d.delta WHERE perfil_id = t.perfil_id AND id = d.registro_id;
        -- P-04: Liquidada si el saldo pendiente es ≤ 0, Activa si es > 0.
        UPDATE producto p
           SET estado = CASE WHEN dd.saldo_pendiente <= 0 THEN 'Liquidada'::estado_producto ELSE 'Activo'::estado_producto END
          FROM deuda dd
         WHERE dd.perfil_id = t.perfil_id AND dd.id = d.registro_id AND p.perfil_id = dd.perfil_id AND p.id = dd.id
           AND p.estado IS DISTINCT FROM CASE WHEN dd.saldo_pendiente <= 0 THEN 'Liquidada'::estado_producto ELSE 'Activo'::estado_producto END;
      WHEN 'meta_financiera' THEN
        IF (SELECT monto_acumulado + d.delta FROM meta_financiera WHERE perfil_id = t.perfil_id AND id = d.registro_id) < 0 THEN
          RAISE EXCEPTION 'El retiro deja la meta con acumulado negativo' USING ERRCODE = 'SIFA2',
            DETAIL = format('meta_financiera=%s', d.registro_id);
        END IF;
        UPDATE meta_financiera SET monto_acumulado = monto_acumulado + d.delta WHERE perfil_id = t.perfil_id AND id = d.registro_id;
    END CASE;
  END LOOP;

  -- P-10: una transferencia a un apartado no deja negativo el disponible de su cuenta padre.
  IF t.tipo = 'Transferencia' AND EXISTS (SELECT 1 FROM apartado WHERE perfil_id = t.perfil_id AND id = t.producto_destino_id) THEN
    SELECT v.saldo_disponible INTO saldo_padre
      FROM vw_cuenta_saldo_disponible v
      JOIN apartado a ON a.perfil_id = v.perfil_id AND a.cuenta_padre_id = v.cuenta_id
     WHERE a.perfil_id = t.perfil_id AND a.id = t.producto_destino_id;
    IF saldo_padre < 0 THEN
      RAISE EXCEPTION 'La transferencia deja el disponible de la cuenta en % (P-10)', saldo_padre USING ERRCODE = 'SIFA1';
    END IF;
  END IF;

  -- X-01: al completar la reversión total de una ocurrencia, deja de ser la vigente.
  IF t.transaccion_revertida_id IS NOT NULL THEN
    SELECT * INTO o FROM transaccion WHERE perfil_id = t.perfil_id AND id = t.transaccion_revertida_id;
    IF o.origen_ocurrencia IS NOT NULL AND o.ocurrencia_vigente THEN
      SELECT COALESCE(sum(sif.importe_revertido(r.moneda, r.monto_real, r.monto_destino, o.moneda, 'real')), 0)
        INTO revertido
        FROM transaccion r
       WHERE r.perfil_id = o.perfil_id AND r.transaccion_revertida_id = o.id AND r.estado_transaccion = 'Confirmada';
      IF revertido = o.monto_real THEN
        UPDATE transaccion SET ocurrencia_vigente = false WHERE perfil_id = o.perfil_id AND id = o.id;
      END IF;
    END IF;
  END IF;

  -- Cuentas por cobrar (D2, A-2): un cobro o su reversión actualiza el estado.
  cxc := COALESCE(t.cuenta_por_cobrar_id, o.cuenta_por_cobrar_id);
  IF cxc IS NOT NULL THEN
    PERFORM sif.recalcular_estado_cuenta_por_cobrar(t.perfil_id, cxc);
  END IF;

  PERFORM set_config('sif.aplicando_saldos', previo, true);

  -- PM-08: los estados de cuenta que siguen Estimados desde esa fecha se calculan otra vez.
  IF NOT t.solo_referencia THEN
    PERFORM sif.recalcular_estados_cuenta(t.perfil_id, d2.id, t.fecha_real)
       FROM deuda d2
      WHERE d2.perfil_id = t.perfil_id AND d2.id IN (t.producto_origen_id, t.producto_destino_id) AND d2.tipo = 'TarjetaCredito';
  END IF;
END
$$;

-- La categoría de un cargo se puede cambiar después (P2-05), y de ella salen los intereses del periodo.
CREATE FUNCTION sif.trg_transaccion_categoria_estado() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM sif.recalcular_estados_cuenta(NEW.perfil_id, d.id, NEW.fecha_real)
     FROM deuda d WHERE d.perfil_id = NEW.perfil_id AND d.id = NEW.producto_origen_id AND d.tipo = 'TarjetaCredito';
  RETURN NULL;
END
$$;
CREATE TRIGGER trg_transaccion_categoria_estado
  AFTER UPDATE OF categoria_id ON transaccion
  FOR EACH ROW WHEN (NEW.estado_transaccion = 'Confirmada' AND OLD.categoria_id IS DISTINCT FROM NEW.categoria_id)
  EXECUTE FUNCTION sif.trg_transaccion_categoria_estado();

-- ---------------------------------------------------------------------------
-- Pago del estado de cuenta y avisos (EP-4 HU-11, PM-07, CP-70, CP-71)
-- ---------------------------------------------------------------------------
-- Transferencias hacia la deuda después del corte y hasta la fecha límite, menos sus reversiones, aunque estas lleguen después.
-- Reembolsos y contracargos son Ingresos y no cuentan.
CREATE FUNCTION sif.pagado_en_periodo(p_perfil_id uuid, p_deuda_id uuid, p_corte date, p_limite date) RETURNS numeric
LANGUAGE sql STABLE AS $$
  SELECT COALESCE(sum(COALESCE(t.monto_destino, t.monto_real)
                      - COALESCE((SELECT sum(r.monto_real) FROM transaccion r
                                   WHERE r.perfil_id = t.perfil_id AND r.transaccion_revertida_id = t.id AND r.estado_transaccion = 'Confirmada'), 0)), 0)
    FROM transaccion t
   WHERE t.perfil_id = p_perfil_id AND t.producto_destino_id = p_deuda_id AND t.tipo = 'Transferencia'
     AND t.estado_transaccion = 'Confirmada' AND t.transaccion_revertida_id IS NULL AND NOT t.solo_referencia
     AND t.fecha_real > p_corte AND t.fecha_real <= p_limite
$$;

CREATE FUNCTION sif.situacion_estado_cuenta(p_minimo numeric, p_sin_intereses numeric, p_pagado numeric, p_limite date, p_hoy date) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN p_hoy > p_limite AND p_pagado < p_minimo THEN 'MinimoNoCubierto'
              WHEN p_pagado >= p_sin_intereses THEN 'SinIntereses'
              WHEN p_pagado >= p_minimo THEN 'MinimoCubierto'
              ELSE 'Pendiente' END
$$;

CREATE VIEW vw_estado_cuenta_tarjeta_pago WITH (security_invoker = true) AS
SELECT e.perfil_id,
       e.id AS estado_cuenta_tarjeta_id,
       e.deuda_id,
       x.pagado::numeric(19,4) AS pagado,
       greatest(e.pago_minimo - x.pagado, 0)::numeric(19,4) AS falta_minimo,
       sif.situacion_estado_cuenta(e.pago_minimo, e.pago_no_generar_intereses, x.pagado, e.fecha_limite_pago,
                                   (now() AT TIME ZONE 'America/Mexico_City')::date) AS situacion
  FROM estado_cuenta_tarjeta e
 CROSS JOIN LATERAL (SELECT sif.pagado_en_periodo(e.perfil_id, e.deuda_id, e.fecha_corte, e.fecha_limite_pago) AS pagado) x;

-- Los avisos que tocan en p_hoy, cada uno una sola vez. Solo del último estado de cuenta de cada tarjeta. Sin un proceso diario,
-- el de 3 días antes sale la primera vez que se abre la app entre ese día y la víspera.
CREATE FUNCTION sif.generar_avisos_estado_cuenta(p_perfil_id uuid, p_hoy date) RETURNS void
LANGUAGE sql AS $$
  INSERT INTO aviso_estado_cuenta (perfil_id, estado_cuenta_tarjeta_id, tipo_aviso, falta_minimo)
  SELECT e.perfil_id, e.id,
         (CASE WHEN p_hoy > e.fecha_limite_pago THEN 'Vencido' WHEN p_hoy = e.fecha_limite_pago THEN 'PreventivoDiaLimite'
               ELSE 'PreventivoDiaMenos3' END)::tipo_aviso,
         v.falta_minimo
    FROM estado_cuenta_tarjeta e
    JOIN vw_estado_cuenta_tarjeta_pago v ON v.perfil_id = e.perfil_id AND v.estado_cuenta_tarjeta_id = e.id
   WHERE e.perfil_id = p_perfil_id AND p_hoy >= e.fecha_limite_pago - 3 AND v.falta_minimo > 0
     AND NOT EXISTS (SELECT 1 FROM estado_cuenta_tarjeta z WHERE z.perfil_id = e.perfil_id AND z.deuda_id = e.deuda_id AND z.fecha_corte > e.fecha_corte)
  ON CONFLICT (estado_cuenta_tarjeta_id, tipo_aviso) DO NOTHING
$$;

-- Reaviso: una reversión deja sin cubrir un mínimo que ya estaba cubierto. Se revisa al final de la transacción de base de datos,
-- para no avisar si en el mismo paso se registró el pago correcto.
CREATE FUNCTION sif.trg_reversion_reaviso() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO aviso_estado_cuenta (perfil_id, estado_cuenta_tarjeta_id, tipo_aviso, falta_minimo)
  SELECT e.perfil_id, e.id, 'Reaviso', v.falta_minimo
    FROM transaccion o
    JOIN estado_cuenta_tarjeta e ON e.perfil_id = o.perfil_id AND e.deuda_id = o.producto_destino_id
                                AND o.fecha_real > e.fecha_corte AND o.fecha_real <= e.fecha_limite_pago
    JOIN vw_estado_cuenta_tarjeta_pago v ON v.perfil_id = e.perfil_id AND v.estado_cuenta_tarjeta_id = e.id
   WHERE o.perfil_id = NEW.perfil_id AND o.id = NEW.transaccion_revertida_id
     AND v.falta_minimo > 0 AND v.pagado + NEW.monto_real >= e.pago_minimo
  ON CONFLICT (estado_cuenta_tarjeta_id, tipo_aviso) DO NOTHING;
  RETURN NULL;
END
$$;
CREATE CONSTRAINT TRIGGER trg_reversion_reaviso
  AFTER INSERT ON transaccion
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW WHEN (NEW.estado_transaccion = 'Confirmada' AND NEW.tipo = 'Transferencia' AND NEW.transaccion_revertida_id IS NOT NULL)
  EXECUTE FUNCTION sif.trg_reversion_reaviso();

GRANT SELECT ON vw_deuda_costo, vw_estado_cuenta_tarjeta_pago TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION
  sif.confirmar_valuacion(uuid, uuid, date),
  sif.pago_sugerido(numeric, numeric, periodicidad, integer),
  sif.dia_en_mes(date, integer), sif.dia_siguiente(date, integer), sif.dia_anterior(date, integer),
  sif.proxima_fecha_pago(integer, integer, date),
  sif.pago_minimo_sugerido(numeric, numeric, numeric),
  sif.calcular_estado_cuenta(uuid, uuid, date, date),
  sif.generar_estados_cuenta(uuid, date),
  sif.recalcular_estados_cuenta(uuid, uuid, date),
  sif.pagado_en_periodo(uuid, uuid, date, date),
  sif.situacion_estado_cuenta(numeric, numeric, numeric, date, date),
  sif.generar_avisos_estado_cuenta(uuid, date)
  TO authenticated, service_role;
