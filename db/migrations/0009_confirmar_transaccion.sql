-- 0009 · confirmarTransaccion: el único lugar que mueve saldos (D2), y el recálculo que los audita
-- Fuente: ModeloRelacional_v0.14.md, "Reglas de implementación (D2)"; Domain_v0.22.md, "Reversión".
--
-- Diseño (docs/adr/0008-confirmar-transaccion.md):
--   * Cuando una transacción queda Confirmada (alta directa o Planeada → Confirmada), el trigger
--     trg_transaccion_aplicar llama a sif.aplicar_transaccion() en la misma transacción de base de datos.
--   * sif.deltas_transaccion() dice cuánto cambia cada saldo con una transacción. La usan tanto la
--     aplicación de saldos como sif.recalcular_saldos(), así las dos siguen la misma regla.
--   * Los saldos solo cambian dentro de sif.aplicar_transaccion(): un trigger rechaza cualquier otra escritura.
--     Un producto nace con saldo 0; el saldo inicial es un Ajuste (D2).
--
-- Convención de signo de un Ajuste: en producto_destino suma valor al producto; en producto_origen lo resta.
-- En una deuda el "valor" es lo que se debe al revés: entrar dinero a la deuda la baja, salir la sube.
-- Por eso el saldo inicial de una deuda es un Ajuste con la deuda como origen.

-- ---------------------------------------------------------------------------
-- Guardia: los saldos solo los escribe sif.aplicar_transaccion()
-- ---------------------------------------------------------------------------
CREATE FUNCTION sif.aplicando_saldos() RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT COALESCE(current_setting('sif.aplicando_saldos', true), '') = 'si'
$$;

CREATE FUNCTION sif.trg_saldo_protegido() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  campos text[] := TG_ARGV;
  c text;
  nuevo jsonb := to_jsonb(NEW);
  viejo jsonb;
BEGIN
  IF sif.aplicando_saldos() THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    FOREACH c IN ARRAY campos LOOP
      IF (nuevo ->> c)::numeric <> 0 THEN
        RAISE EXCEPTION 'Al dar de alta en %, % empieza en 0; el saldo inicial se registra con un Ajuste (D2)', TG_TABLE_NAME, c
          USING ERRCODE = 'SIFA0';
      END IF;
    END LOOP;
  ELSE
    viejo := to_jsonb(OLD);
    FOREACH c IN ARRAY campos LOOP
      IF nuevo -> c IS DISTINCT FROM viejo -> c THEN
        RAISE EXCEPTION 'El campo %.% solo lo cambia confirmarTransaccion (D2)', TG_TABLE_NAME, c
          USING ERRCODE = 'SIFA0';
      END IF;
    END LOOP;
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER trg_saldo_protegido BEFORE INSERT OR UPDATE ON cuenta
  FOR EACH ROW EXECUTE FUNCTION sif.trg_saldo_protegido('saldo_actual');
CREATE TRIGGER trg_saldo_protegido BEFORE INSERT OR UPDATE ON apartado
  FOR EACH ROW EXECUTE FUNCTION sif.trg_saldo_protegido('saldo_actual');
-- capital_invertido se captura al dar de alta (P1-13); después solo lo cambia confirmarTransaccion.
CREATE TRIGGER trg_saldo_protegido BEFORE INSERT OR UPDATE ON inversion
  FOR EACH ROW EXECUTE FUNCTION sif.trg_saldo_protegido('valor_actual');
CREATE FUNCTION sif.trg_capital_protegido() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT sif.aplicando_saldos() AND (NEW.capital_invertido IS DISTINCT FROM OLD.capital_invertido
                                     OR NEW.fecha_valuacion IS DISTINCT FROM OLD.fecha_valuacion) THEN
    RAISE EXCEPTION 'El capital invertido y la fecha de valuación solo los cambia confirmarTransaccion (P1-13, I-2)'
      USING ERRCODE = 'SIFA0';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER trg_capital_protegido BEFORE UPDATE ON inversion
  FOR EACH ROW EXECUTE FUNCTION sif.trg_capital_protegido();
CREATE TRIGGER trg_saldo_protegido BEFORE INSERT OR UPDATE ON deuda
  FOR EACH ROW EXECUTE FUNCTION sif.trg_saldo_protegido('saldo_pendiente');
CREATE TRIGGER trg_saldo_protegido BEFORE INSERT OR UPDATE ON meta_financiera
  FOR EACH ROW EXECUTE FUNCTION sif.trg_saldo_protegido('monto_acumulado');
-- Producto.Estado de una deuda (Activa/Liquidada) lo pone confirmarTransaccion (P-04).
CREATE FUNCTION sif.trg_estado_deuda_protegido() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.tipo_producto = 'Deuda' AND NOT sif.aplicando_saldos()
     AND NEW.estado IS DISTINCT FROM OLD.estado THEN
    RAISE EXCEPTION 'El estado de una deuda (Activa o Liquidada) lo pone confirmarTransaccion (P-04)' USING ERRCODE = 'SIFA0';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER trg_estado_deuda_protegido BEFORE UPDATE OF estado ON producto
  FOR EACH ROW EXECUTE FUNCTION sif.trg_estado_deuda_protegido();

-- ---------------------------------------------------------------------------
-- Cuánto cambia cada saldo con una transacción Confirmada
-- ---------------------------------------------------------------------------
-- Una fila por saldo afectado: tabla, id y delta (en la moneda del producto).
--   cuenta.saldo_actual, apartado.saldo_actual, inversion.valor_actual: + entra, − sale.
--   deuda.saldo_pendiente: + sale (cargo), − entra (pago, reembolso).
--   Un apartado mueve también su cuenta padre (D3). Así una transferencia entre una cuenta y sus propios
--   apartados deja la cuenta igual (sale y entra en ella) y solo cambia el apartado.
--   meta_financiera.monto_acumulado: + Aportacion, − Retiro (A-4). Una reversión invierte el sentido
--   de la original y toma la meta de la original.
--   SoloReferencia (P-03): no mueve nada.
CREATE FUNCTION sif.deltas_transaccion(t transaccion)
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
      tabla := 'deuda'; registro_id := lado.producto; delta := -lado.signo * lado.monto; RETURN NEXT;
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

-- ---------------------------------------------------------------------------
-- Antes de guardar una Confirmada: fecha de confirmación y corte asignado (P-13e, P-13h)
-- ---------------------------------------------------------------------------
CREATE FUNCTION sif.trg_transaccion_confirmar() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  activa boolean;
BEGIN
  IF NEW.estado_transaccion <> 'Confirmada'
     OR (TG_OP = 'UPDATE' AND OLD.estado_transaccion = 'Confirmada') THEN
    RETURN NEW;
  END IF;
  NEW.fecha_confirmacion := COALESCE(NEW.fecha_confirmacion, now());
  SELECT liquidacion_activa INTO activa FROM perfil_financiero WHERE id = NEW.perfil_id;
  IF activa AND NEW.corte_asignado_id IS NULL AND NEW.tipo IN ('Ingreso', 'Gasto') THEN
    -- El corte de su FechaReal si está Abierto; si no, el corte Abierto.
    SELECT c.id INTO NEW.corte_asignado_id
      FROM corte_liquidacion c
     WHERE c.perfil_id = NEW.perfil_id AND c.estado = 'Abierto'
     ORDER BY (NEW.fecha_real BETWEEN c.fecha_inicio AND c.fecha_fin) DESC
     LIMIT 1;
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER trg_transaccion_confirmar
  BEFORE INSERT OR UPDATE ON transaccion
  FOR EACH ROW EXECUTE FUNCTION sif.trg_transaccion_confirmar();

-- ---------------------------------------------------------------------------
-- Estado de una cuenta por cobrar (A-2, D6): exigible = monto − ajustes; saldo = exigible − cobros netos.
-- ---------------------------------------------------------------------------
CREATE FUNCTION sif.recalcular_estado_cuenta_por_cobrar(p_perfil_id uuid, p_id uuid) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  c cuenta_por_cobrar%ROWTYPE;
  exigible numeric;
  cobrado numeric;
  nuevo estado_cuenta_por_cobrar;
BEGIN
  SELECT * INTO c FROM cuenta_por_cobrar WHERE perfil_id = p_perfil_id AND id = p_id;
  IF NOT FOUND OR c.estado = 'Condonada' THEN
    RETURN;
  END IF;
  exigible := c.monto - COALESCE((SELECT sum(monto) FROM cuenta_por_cobrar_ajuste
                                  WHERE perfil_id = p_perfil_id AND cuenta_por_cobrar_id = p_id), 0);
  -- Cobros confirmados menos sus reversiones (una reversión hereda cuenta_por_cobrar_id; se cuenta en negativo).
  SELECT COALESCE(sum(CASE WHEN t.transaccion_revertida_id IS NULL THEN t.monto_real ELSE -t.monto_real END), 0)
    INTO cobrado
    FROM transaccion t
   WHERE t.perfil_id = p_perfil_id AND t.estado_transaccion = 'Confirmada'
     AND (t.cuenta_por_cobrar_id = p_id
          OR t.transaccion_revertida_id IN (SELECT x.id FROM transaccion x
                                             WHERE x.perfil_id = p_perfil_id AND x.cuenta_por_cobrar_id = p_id
                                               AND x.transaccion_revertida_id IS NULL));
  nuevo := CASE WHEN exigible - cobrado <= 0 THEN 'Cobrada'
                WHEN cobrado > 0 THEN 'Parcial'
                ELSE 'Pendiente' END;
  IF nuevo IS DISTINCT FROM c.estado THEN
    UPDATE cuenta_por_cobrar SET estado = nuevo WHERE perfil_id = p_perfil_id AND id = p_id;
  END IF;
END
$$;

-- ---------------------------------------------------------------------------
-- Aplica una transacción recién Confirmada
-- ---------------------------------------------------------------------------
CREATE FUNCTION sif.aplicar_transaccion(t transaccion) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  d record;
  inv inversion%ROWTYPE;
  o transaccion%ROWTYPE;
  saldo_padre numeric;
  revertido numeric;
  previo text := COALESCE(current_setting('sif.aplicando_saldos', true), '');
  cxc uuid;
BEGIN
  PERFORM set_config('sif.aplicando_saldos', 'si', true);

  -- Inversión (P1-13): una compra (Transferencia que entra) suma capital; una venta o retiro (Transferencia
  -- que sale) resta capital × monto ÷ valor antes del movimiento. Ajustes, comisiones y rendimientos no lo tocan.
  IF NOT t.solo_referencia AND t.tipo = 'Transferencia' THEN
    SELECT * INTO inv FROM inversion WHERE perfil_id = t.perfil_id AND id = t.producto_destino_id FOR UPDATE;
    IF FOUND THEN
      UPDATE inversion SET capital_invertido = capital_invertido + COALESCE(t.monto_destino, t.monto_real)
       WHERE perfil_id = t.perfil_id AND id = inv.id;
    END IF;
  END IF;
  IF NOT t.solo_referencia AND t.tipo = 'Transferencia' THEN
    SELECT * INTO inv FROM inversion WHERE perfil_id = t.perfil_id AND id = t.producto_origen_id FOR UPDATE;
    IF FOUND AND inv.valor_actual > 0 THEN
      UPDATE inversion
         SET capital_invertido = round(capital_invertido - capital_invertido * least(t.monto_real / inv.valor_actual, 1), 4)
       WHERE perfil_id = t.perfil_id AND id = inv.id;
    END IF;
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
END
$$;

CREATE FUNCTION sif.trg_transaccion_aplicar() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.estado_transaccion = 'Confirmada'
     AND (TG_OP = 'INSERT' OR OLD.estado_transaccion <> 'Confirmada') THEN
    PERFORM sif.aplicar_transaccion(NEW);
  END IF;
  RETURN NULL;
END
$$;

CREATE TRIGGER trg_transaccion_aplicar
  AFTER INSERT OR UPDATE OF estado_transaccion ON transaccion
  FOR EACH ROW EXECUTE FUNCTION sif.trg_transaccion_aplicar();

-- Un ajuste de cuenta por cobrar (A-2) también cambia su estado.
CREATE FUNCTION sif.trg_cxc_ajuste_estado() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM sif.recalcular_estado_cuenta_por_cobrar(NEW.perfil_id, NEW.cuenta_por_cobrar_id);
  RETURN NULL;
END
$$;

CREATE TRIGGER trg_cxc_ajuste_estado
  AFTER INSERT ON cuenta_por_cobrar_ajuste
  FOR EACH ROW EXECUTE FUNCTION sif.trg_cxc_ajuste_estado();

-- ---------------------------------------------------------------------------
-- Confirmar una Planeada (P-02): pone FechaReal y MontoReal y la pasa a Confirmada.
-- ---------------------------------------------------------------------------
CREATE FUNCTION sif.confirmar_planeada(p_perfil_id uuid, p_id uuid, p_fecha_real date, p_monto_real numeric,
                                       p_monto_destino numeric DEFAULT NULL, p_tipo_cambio numeric DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  filas integer;
BEGIN
  UPDATE transaccion
     SET estado_transaccion = 'Confirmada',
         fecha_real = p_fecha_real,
         monto_real = p_monto_real,
         monto_destino = p_monto_destino,
         tipo_cambio_aplicado = p_tipo_cambio
   WHERE perfil_id = p_perfil_id AND id = p_id AND estado_transaccion = 'Planeada';
  GET DIAGNOSTICS filas = ROW_COUNT;
  IF filas = 0 THEN
    RAISE EXCEPTION 'No hay una transacción Planeada con ese Id en el perfil' USING ERRCODE = 'SIFA3',
      DETAIL = format('transaccion=%s', p_id);
  END IF;
END
$$;

-- ---------------------------------------------------------------------------
-- Recálculo de saldos (D2, "Auditoría"): recalcula cada saldo desde las transacciones Confirmadas y
-- reporta diferencias. No corrige nada: una diferencia se cuadra con un Ajuste.
-- El capital invertido no se recalcula: depende del orden de compras y ventas (P1-13).
-- ---------------------------------------------------------------------------
CREATE FUNCTION sif.recalcular_saldos(p_perfil_id uuid)
RETURNS TABLE (tabla text, registro_id uuid, guardado numeric, calculado numeric, diferencia numeric)
LANGUAGE sql STABLE AS $$
  WITH calculo AS (
    SELECT d.tabla, d.registro_id, sum(d.delta) AS calculado
      FROM transaccion t
      CROSS JOIN LATERAL sif.deltas_transaccion(t) d
     WHERE t.perfil_id = p_perfil_id AND t.estado_transaccion = 'Confirmada'
     GROUP BY d.tabla, d.registro_id
  ),
  guardado AS (
    SELECT 'cuenta' AS tabla, id, saldo_actual AS guardado FROM cuenta WHERE perfil_id = p_perfil_id
    UNION ALL SELECT 'apartado', id, saldo_actual FROM apartado WHERE perfil_id = p_perfil_id
    UNION ALL SELECT 'inversion', id, valor_actual FROM inversion WHERE perfil_id = p_perfil_id
    UNION ALL SELECT 'deuda', id, saldo_pendiente FROM deuda WHERE perfil_id = p_perfil_id
    UNION ALL SELECT 'meta_financiera', id, monto_acumulado FROM meta_financiera WHERE perfil_id = p_perfil_id
  )
  SELECT g.tabla, g.id, g.guardado, COALESCE(c.calculado, 0), g.guardado - COALESCE(c.calculado, 0)
    FROM guardado g
    LEFT JOIN calculo c ON c.tabla = g.tabla AND c.registro_id = g.id
   WHERE g.guardado <> COALESCE(c.calculado, 0)
$$;

GRANT EXECUTE ON FUNCTION sif.confirmar_planeada(uuid, uuid, date, numeric, numeric, numeric) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION sif.recalcular_saldos(uuid) TO authenticated, service_role;
