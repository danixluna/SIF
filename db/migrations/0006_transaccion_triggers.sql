-- 0006 · Triggers de Transaccion y de sus tablas hijas
-- Fuente: ModeloRelacional_v0.14.md, "Transaccion" (checks que requieren leer otras tablas),
-- "Reglas de reversión", trg_transaccion_reversion y trg_transaccion_correccion (I-1, I-2).
--
-- Cada rechazo usa un SQLSTATE propio para que la aplicación y las pruebas sepan la causa:
--   SIFT*  validaciones generales      SIFI*  inmutabilidad
--   SIFO1  ocurrencia repetida (V-1)   SIFR*  reversiones
--   SIFC1..SIFC7  condiciones 1 a 7 de trg_transaccion_correccion
-- El DETAIL lleva el Id de la transacción a la que se enlaza (original o existente).
--
-- PostgreSQL ejecuta los triggers BEFORE de una tabla en orden alfabético:
--   trg_transaccion_correccion, trg_transaccion_inmutable, trg_transaccion_ocurrencia,
--   trg_transaccion_reversion, trg_transaccion_validar.

-- ---------------------------------------------------------------------------
-- Validaciones que leen otras tablas
-- ---------------------------------------------------------------------------
CREATE FUNCTION sif.trg_transaccion_validar() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  origen   producto%ROWTYPE;
  destino  producto%ROWTYPE;
  cat      categoria%ROWTYPE;
  cat_norm text;
  padre_norm text;
  esperado numeric;
BEGIN
  IF NEW.producto_origen_id IS NOT NULL THEN
    SELECT * INTO origen FROM producto WHERE perfil_id = NEW.perfil_id AND id = NEW.producto_origen_id;
  END IF;
  IF NEW.producto_destino_id IS NOT NULL THEN
    SELECT * INTO destino FROM producto WHERE perfil_id = NEW.perfil_id AND id = NEW.producto_destino_id;
  END IF;

  -- P1-15: moneda del producto origen, o del destino si no hay origen.
  -- Si el producto no es del perfil, no se encuentra: la FK compuesta lo rechaza después.
  NEW.moneda := COALESCE(origen.moneda, destino.moneda, NEW.moneda);

  -- P1-02: transferencia entre monedas.
  IF NEW.tipo = 'Transferencia' AND NEW.estado_transaccion = 'Confirmada' THEN
    IF origen.moneda <> destino.moneda THEN
      IF NEW.monto_destino IS NULL THEN
        RAISE EXCEPTION 'Una transferencia entre monedas distintas lleva monto destino y tipo de cambio'
          USING ERRCODE = 'SIFT1';
      END IF;
      esperado := CASE WHEN origen.moneda = 'USD' THEN NEW.monto_real * NEW.tipo_cambio_aplicado
                       ELSE NEW.monto_real / NEW.tipo_cambio_aplicado END;
      IF abs(NEW.monto_destino - esperado) > 0.0001 THEN
        RAISE EXCEPTION 'El monto destino (%) no corresponde al monto y tipo de cambio (esperado %)',
          NEW.monto_destino, round(esperado, 4) USING ERRCODE = 'SIFT2';
      END IF;
    ELSIF NEW.monto_destino IS NOT NULL THEN
      RAISE EXCEPTION 'Una transferencia entre productos de la misma moneda no lleva monto destino ni tipo de cambio'
        USING ERRCODE = 'SIFT1';
    END IF;
  END IF;

  -- P0-01: la categoría aplica al tipo de la transacción.
  IF NEW.categoria_id IS NOT NULL THEN
    SELECT * INTO cat FROM categoria WHERE perfil_id = NEW.perfil_id AND id = NEW.categoria_id;
    IF (NEW.tipo = 'Ingreso' AND NOT cat.aplica_ingreso)
       OR (NEW.tipo = 'Gasto' AND NOT cat.aplica_gasto)
       OR (NEW.tipo = 'Transferencia' AND NOT cat.aplica_transferencia) THEN
      RAISE EXCEPTION 'La categoría "%" no aplica a %', cat.nombre, NEW.tipo USING ERRCODE = 'SIFT3';
    END IF;
    cat_norm := cat.nombre_normalizado;
    SELECT nombre_normalizado INTO padre_norm FROM categoria WHERE perfil_id = NEW.perfil_id AND id = cat.categoria_padre_id;
  END IF;

  -- P0-04: Inversión como origen de un Gasto solo con categoría Comisiones (o subcategoría);
  -- Deuda como destino de un Ingreso solo con Reembolsos o Contracargos.
  -- Se identifica la categoría base por su nombre normalizado (ver docs/adr/0006).
  IF NEW.tipo = 'Gasto' AND origen.tipo_producto = 'Inversion'
     AND 'comisiones' NOT IN (cat_norm, COALESCE(padre_norm, '')) THEN
    RAISE EXCEPTION 'Un gasto desde una inversión solo puede ser de la categoría Comisiones' USING ERRCODE = 'SIFT4';
  END IF;
  IF NEW.tipo = 'Ingreso' AND destino.tipo_producto = 'Deuda'
     AND NOT (cat_norm IN ('reembolsos', 'contracargos') OR COALESCE(padre_norm, '') IN ('reembolsos', 'contracargos')) THEN
    RAISE EXCEPTION 'Un ingreso hacia una deuda solo puede ser de la categoría Reembolsos o Contracargos' USING ERRCODE = 'SIFT4';
  END IF;

  -- X-01: el recibo es de la misma nómina.
  IF NEW.recibo_nomina_id IS NOT NULL
     AND (SELECT nomina_id FROM recibo_nomina WHERE perfil_id = NEW.perfil_id AND id = NEW.recibo_nomina_id)
         IS DISTINCT FROM NEW.nomina_id THEN
    RAISE EXCEPTION 'El recibo no es de la nómina de la transacción' USING ERRCODE = 'SIFT5';
  END IF;

  RETURN NEW;
END
$$;

CREATE TRIGGER trg_transaccion_validar
  BEFORE INSERT OR UPDATE ON transaccion
  FOR EACH ROW EXECUTE FUNCTION sif.trg_transaccion_validar();

-- ---------------------------------------------------------------------------
-- Inmutabilidad (P-02, RT-02): una Confirmada no cambia sus datos de saldo; una Anulada no cambia.
-- Transiciones de estado: Planeada → Confirmada | Anulada. Nada sale de Confirmada ni de Anulada.
-- ocurrencia_vigente sí puede pasar a false (X-01); no es columna de saldo.
-- ---------------------------------------------------------------------------
CREATE FUNCTION sif.trg_transaccion_inmutable() RETURNS trigger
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
        NEW.transaccion_revertida_id, NEW.solo_referencia)
       IS DISTINCT FROM
       (OLD.tipo, OLD.producto_origen_id, OLD.producto_destino_id, OLD.monto_real, OLD.monto_destino,
        OLD.tipo_cambio_aplicado, OLD.moneda, OLD.fecha_real, OLD.ambito, OLD.responsable_miembro_id,
        OLD.transaccion_revertida_id, OLD.solo_referencia) THEN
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

CREATE TRIGGER trg_transaccion_inmutable
  BEFORE UPDATE ON transaccion
  FOR EACH ROW EXECUTE FUNCTION sif.trg_transaccion_inmutable();

-- ---------------------------------------------------------------------------
-- V-1 (v0.11) y RT-05: generar otra vez una ocurrencia se rechaza si ya existe otra transacción
-- no anulada con el mismo origen, referencia y fecha, vigente o no. El movimiento correcto de una
-- corrección (con transaccion_corregida_id) no pasa por aquí sino por trg_transaccion_correccion.
-- ---------------------------------------------------------------------------
CREATE FUNCTION sif.trg_transaccion_ocurrencia() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  existente uuid;
BEGIN
  IF NEW.origen_ocurrencia IS NULL OR NEW.transaccion_corregida_id IS NOT NULL OR NEW.estado_transaccion = 'Anulada' THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE'
     AND (NEW.origen_ocurrencia, NEW.fecha_ocurrencia, NEW.servicio_id, NEW.concepto_presupuestal_id, NEW.recibo_nomina_id)
         IS NOT DISTINCT FROM
         (OLD.origen_ocurrencia, OLD.fecha_ocurrencia, OLD.servicio_id, OLD.concepto_presupuestal_id, OLD.recibo_nomina_id) THEN
    RETURN NEW;
  END IF;
  SELECT t.id INTO existente
    FROM transaccion t
   WHERE t.perfil_id = NEW.perfil_id
     AND t.id <> NEW.id
     AND t.origen_ocurrencia = NEW.origen_ocurrencia
     AND t.fecha_ocurrencia = NEW.fecha_ocurrencia
     AND t.estado_transaccion <> 'Anulada'
     AND CASE NEW.origen_ocurrencia
           WHEN 'Servicio'             THEN t.servicio_id = NEW.servicio_id
           WHEN 'ConceptoPresupuestal' THEN t.concepto_presupuestal_id = NEW.concepto_presupuestal_id
           WHEN 'Nomina'               THEN t.recibo_nomina_id = NEW.recibo_nomina_id
         END
   ORDER BY t.ocurrencia_vigente DESC, t.fecha_registro DESC
   LIMIT 1;
  IF existente IS NOT NULL THEN
    RAISE EXCEPTION 'Esta ocurrencia ya tiene una transacción; no se vuelve a generar'
      USING ERRCODE = 'SIFO1', DETAIL = format('transaccion_existente=%s', existente);
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER trg_transaccion_ocurrencia
  BEFORE INSERT OR UPDATE ON transaccion
  FOR EACH ROW EXECUTE FUNCTION sif.trg_transaccion_ocurrencia();

-- ---------------------------------------------------------------------------
-- Cuánto se ha revertido de una transacción, en sus dos monedas (I-1, P1-02).
-- Una transferencia entre monedas se devuelve con origen y destino invertidos (Domain_v0.22, Reversión):
-- su monto_real va en la moneda del destino de la original y su monto_destino en la del origen.
-- Por eso cada reversión se cuenta por moneda: si su moneda es la de la original, monto_real cuenta
-- contra monto_real; si no, monto_destino cuenta contra monto_real y monto_real contra monto_destino.
-- (Interpretación de CP-86 fila p; ver docs/dominio/README.md, "Puntos por confirmar".)
-- ---------------------------------------------------------------------------
CREATE FUNCTION sif.importe_revertido(r_moneda moneda, r_real numeric, r_destino numeric,
                                      o_moneda moneda, lado text) RETURNS numeric
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE
    WHEN lado = 'real'    THEN CASE WHEN r_moneda = o_moneda THEN r_real ELSE COALESCE(r_destino, 0) END
    ELSE                       CASE WHEN r_moneda = o_moneda THEN COALESCE(r_destino, 0) ELSE r_real END
  END
$$;

-- ---------------------------------------------------------------------------
-- trg_transaccion_reversion (v0.14, I-1): tope de reversiones con bloqueo de la original.
-- Σ monto_real de las reversiones Confirmadas, con la nueva, ≤ monto_real de la original;
-- con monto_destino, también Σ monto_destino ≤ monto_destino. Una reversión no revierte a otra reversión.
-- ---------------------------------------------------------------------------
CREATE FUNCTION sif.trg_transaccion_reversion() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  o transaccion%ROWTYPE;
  revertido_real numeric(19,4);
  revertido_destino numeric(19,4);
  nueva_moneda moneda;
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

CREATE TRIGGER trg_transaccion_reversion
  BEFORE INSERT ON transaccion
  FOR EACH ROW EXECUTE FUNCTION sif.trg_transaccion_reversion();
-- En UPDATE, transaccion_revertida_id no cambia: una reversión nace Confirmada y trg_transaccion_inmutable lo impide.

-- ---------------------------------------------------------------------------
-- trg_transaccion_correccion (v0.13 R-1, R-2; v0.14 I-1, I-2): valida el movimiento correcto.
-- ---------------------------------------------------------------------------
CREATE FUNCTION sif.trg_transaccion_correccion() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  o transaccion%ROWTYPE;
  revertido_real numeric(19,4);
  revertido_destino numeric(19,4);
  existente uuid;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    -- Condición 7: el vínculo solo se asigna al insertar.
    IF NEW.transaccion_corregida_id IS DISTINCT FROM OLD.transaccion_corregida_id THEN
      RAISE EXCEPTION 'A qué transacción corrige un movimiento solo se define al registrarlo'
        USING ERRCODE = 'SIFC7', DETAIL = format('transaccion_original=%s', COALESCE(OLD.transaccion_corregida_id, NEW.transaccion_corregida_id));
    END IF;
    IF NEW.transaccion_corregida_id IS NULL THEN
      RETURN NEW;
    END IF;
    -- Se vuelve a validar solo si cambia algo que la validación usa.
    IF (NEW.estado_transaccion, NEW.tipo, NEW.origen_ocurrencia, NEW.fecha_ocurrencia, NEW.servicio_id,
        NEW.concepto_presupuestal_id, NEW.nomina_id, NEW.recibo_nomina_id)
       IS NOT DISTINCT FROM
       (OLD.estado_transaccion, OLD.tipo, OLD.origen_ocurrencia, OLD.fecha_ocurrencia, OLD.servicio_id,
        OLD.concepto_presupuestal_id, OLD.nomina_id, OLD.recibo_nomina_id) THEN
      RETURN NEW;
    END IF;
  ELSIF NEW.transaccion_corregida_id IS NULL THEN
    RETURN NEW;
  END IF;

  -- Un movimiento correcto que se anula ya no cuenta.
  IF NEW.estado_transaccion = 'Anulada' THEN
    RETURN NEW;
  END IF;

  -- Bloquea la original: dos correcciones, o una corrección y una reversión, al mismo tiempo ven la misma suma.
  SELECT * INTO o FROM transaccion
   WHERE perfil_id = NEW.perfil_id AND id = NEW.transaccion_corregida_id
   FOR UPDATE;
  IF NOT FOUND THEN
    -- Otro perfil o inexistente: lo rechaza la FK compuesta; el mensaje se da aquí.
    RAISE EXCEPTION 'La transacción que se corrige no existe en este perfil'
      USING ERRCODE = 'SIFC1', DETAIL = format('transaccion_original=%s', NEW.transaccion_corregida_id);
  END IF;

  -- Condición 1
  IF o.estado_transaccion <> 'Confirmada' THEN
    RAISE EXCEPTION 'Solo se corrige una transacción Confirmada'
      USING ERRCODE = 'SIFC1', DETAIL = format('transaccion_original=%s', o.id);
  END IF;
  IF o.transaccion_revertida_id IS NOT NULL THEN
    RAISE EXCEPTION 'Una reversión no se corrige'
      USING ERRCODE = 'SIFC1', DETAIL = format('transaccion_original=%s', o.id);
  END IF;

  -- Condición 2 (I-1): revertida por completo, comparación exacta en NUMERIC(19,4).
  SELECT COALESCE(sum(sif.importe_revertido(r.moneda, r.monto_real, r.monto_destino, o.moneda, 'real')), 0),
         COALESCE(sum(sif.importe_revertido(r.moneda, r.monto_real, r.monto_destino, o.moneda, 'destino')), 0)
    INTO revertido_real, revertido_destino
    FROM transaccion r
   WHERE r.perfil_id = o.perfil_id
     AND r.transaccion_revertida_id = o.id
     AND r.estado_transaccion = 'Confirmada';
  IF revertido_real <> o.monto_real
     OR (o.monto_destino IS NOT NULL AND revertido_destino <> o.monto_destino) THEN
    RAISE EXCEPTION 'La transacción original no está revertida por completo: faltan % por revertir%',
      o.monto_real - revertido_real,
      CASE WHEN o.monto_destino IS NOT NULL AND revertido_destino <> o.monto_destino
           THEN format(' y %s de monto destino', o.monto_destino - revertido_destino) ELSE '' END
      USING ERRCODE = 'SIFC2', DETAIL = format('transaccion_original=%s', o.id);
  END IF;

  -- Condiciones 3 y 4: ocurrencia.
  IF o.origen_ocurrencia IS NOT NULL THEN
    IF o.ocurrencia_vigente THEN
      RAISE EXCEPTION 'La ocurrencia original sigue vigente: debe revertirse por completo'
        USING ERRCODE = 'SIFC3', DETAIL = format('transaccion_original=%s', o.id);
    END IF;
    IF NEW.origen_ocurrencia IS DISTINCT FROM o.origen_ocurrencia
       OR NEW.fecha_ocurrencia IS DISTINCT FROM o.fecha_ocurrencia
       OR (o.origen_ocurrencia = 'Servicio' AND NEW.servicio_id IS DISTINCT FROM o.servicio_id)
       OR (o.origen_ocurrencia = 'ConceptoPresupuestal' AND NEW.concepto_presupuestal_id IS DISTINCT FROM o.concepto_presupuestal_id)
       OR (o.origen_ocurrencia = 'Nomina' AND (NEW.nomina_id IS DISTINCT FROM o.nomina_id
                                               OR NEW.recibo_nomina_id IS DISTINCT FROM o.recibo_nomina_id)) THEN
      RAISE EXCEPTION 'El movimiento correcto debe traer exactamente el origen, la referencia y la fecha de la ocurrencia original'
        USING ERRCODE = 'SIFC3', DETAIL = format('transaccion_original=%s', o.id);
    END IF;
  ELSIF NEW.origen_ocurrencia IS NOT NULL THEN
    RAISE EXCEPTION 'La transacción original no es de una ocurrencia; el movimiento correcto tampoco'
      USING ERRCODE = 'SIFC4', DETAIL = format('transaccion_original=%s', o.id);
  END IF;

  -- Condición 5: un solo movimiento correcto no anulado (también lo impide ux_transaccion_corregida).
  SELECT t.id INTO existente
    FROM transaccion t
   WHERE t.perfil_id = o.perfil_id
     AND t.transaccion_corregida_id = o.id
     AND t.estado_transaccion <> 'Anulada'
     AND t.id <> NEW.id
   LIMIT 1;
  IF existente IS NOT NULL THEN
    RAISE EXCEPTION 'La transacción ya tiene un movimiento correcto; para corregir otra vez se corrige ese movimiento'
      USING ERRCODE = 'SIFC5', DETAIL = format('transaccion_existente=%s', existente);
  END IF;

  -- Condición 6 (I-2): un Ajuste solo se corrige con un Ajuste, y solo un Ajuste se corrige con un Ajuste.
  IF (NEW.tipo = 'Ajuste') <> (o.tipo = 'Ajuste') THEN
    RAISE EXCEPTION 'Un Ajuste solo se corrige con otro Ajuste, y un Ingreso, Gasto o Transferencia no se corrige con un Ajuste'
      USING ERRCODE = 'SIFC6', DETAIL = format('transaccion_original=%s', o.id);
  END IF;

  RETURN NEW;
END
$$;

CREATE TRIGGER trg_transaccion_correccion
  BEFORE INSERT OR UPDATE ON transaccion
  FOR EACH ROW EXECUTE FUNCTION sif.trg_transaccion_correccion();

-- ---------------------------------------------------------------------------
-- Tablas hijas de una transacción Confirmada (P-02): reparto y cuentas por cobrar no cambian.
-- confirmarTransaccion escribe esas filas en la misma transacción de base de datos en que confirma;
-- para eso llama antes a sif.permitir_hijas(transaccion_id), que vale solo hasta el COMMIT
-- (set_config local). Sin esa llamada, una Confirmada no admite cambios en sus hijas.
-- ---------------------------------------------------------------------------
CREATE FUNCTION sif.permitir_hijas(p_transaccion_id uuid) RETURNS void
LANGUAGE sql AS $$
  SELECT set_config('sif.hijas_permitidas',
                    COALESCE(NULLIF(current_setting('sif.hijas_permitidas', true), '') || ',', '') || p_transaccion_id::text,
                    true)
$$;

CREATE FUNCTION sif.transaccion_bloqueada(p_perfil_id uuid, p_transaccion_id uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM transaccion t
     WHERE t.perfil_id = p_perfil_id AND t.id = p_transaccion_id
       AND t.estado_transaccion = 'Confirmada')
     AND NOT (p_transaccion_id::text = ANY (string_to_array(COALESCE(current_setting('sif.hijas_permitidas', true), ''), ',')))
$$;

CREATE FUNCTION sif.trg_transaccion_hija_inmutable() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  r record;
BEGIN
  r := CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  IF TG_TABLE_NAME = 'cuenta_por_cobrar' AND TG_OP = 'UPDATE'
     AND (NEW.transaccion_id, NEW.contraparte_id, NEW.monto) IS NOT DISTINCT FROM (OLD.transaccion_id, OLD.contraparte_id, OLD.monto) THEN
    RETURN NEW;  -- estado, condonación y notas sí cambian después de confirmar
  END IF;
  IF sif.transaccion_bloqueada(r.perfil_id, r.transaccion_id)
     OR (TG_OP = 'UPDATE' AND sif.transaccion_bloqueada(OLD.perfil_id, OLD.transaccion_id)) THEN
    RAISE EXCEPTION 'El reparto y las cuentas por cobrar de una transacción Confirmada no cambian'
      USING ERRCODE = 'SIFI5', DETAIL = format('transaccion=%s', r.transaccion_id);
  END IF;
  RETURN r;
END
$$;

CREATE TRIGGER trg_transaccion_reparto_inmutable
  BEFORE INSERT OR UPDATE OR DELETE ON transaccion_reparto
  FOR EACH ROW EXECUTE FUNCTION sif.trg_transaccion_hija_inmutable();

CREATE TRIGGER trg_cuenta_por_cobrar_inmutable
  BEFORE INSERT OR UPDATE OR DELETE ON cuenta_por_cobrar
  FOR EACH ROW EXECUTE FUNCTION sif.trg_transaccion_hija_inmutable();

-- Reparto (C2, S-2): solo en transacciones Compartidas; todas las filas con el mismo criterio;
-- los porcentajes suman 100. Que los montos sumen la parte del hogar lo valida confirmarTransaccion.
CREATE FUNCTION sif.trg_transaccion_reparto_validar() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  tid uuid := COALESCE(NEW.transaccion_id, OLD.transaccion_id);
  pid uuid := COALESCE(NEW.perfil_id, OLD.perfil_id);
  n_pct integer; n_monto integer; suma_pct numeric;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM transaccion WHERE perfil_id = pid AND id = tid) THEN
    RETURN NULL;
  END IF;
  SELECT count(porcentaje), count(monto), COALESCE(sum(porcentaje), 0)
    INTO n_pct, n_monto, suma_pct
    FROM transaccion_reparto WHERE perfil_id = pid AND transaccion_id = tid;
  IF n_pct + n_monto > 0
     AND (SELECT ambito FROM transaccion WHERE perfil_id = pid AND id = tid) IS DISTINCT FROM 'Compartido'
     AND (SELECT transaccion_revertida_id FROM transaccion WHERE perfil_id = pid AND id = tid) IS NULL THEN
    RAISE EXCEPTION 'El reparto solo aplica a transacciones de ámbito Compartido' USING ERRCODE = 'SIFS1';
  END IF;
  IF n_pct > 0 AND n_monto > 0 THEN
    RAISE EXCEPTION 'Todas las filas del reparto usan el mismo criterio (porcentaje o monto)' USING ERRCODE = 'SIFS2';
  END IF;
  IF n_pct > 0 AND suma_pct <> 100 THEN
    RAISE EXCEPTION 'Los porcentajes del reparto suman % y deben sumar 100', suma_pct USING ERRCODE = 'SIFS3';
  END IF;
  RETURN NULL;
END
$$;

CREATE CONSTRAINT TRIGGER trg_transaccion_reparto_validar
  AFTER INSERT OR UPDATE OR DELETE ON transaccion_reparto
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION sif.trg_transaccion_reparto_validar();

-- Regla de reparto (D7): los porcentajes de una regla suman 100.
CREATE FUNCTION sif.trg_regla_reparto_suma() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  rid uuid;
  suma numeric;
BEGIN
  rid := CASE WHEN TG_TABLE_NAME = 'regla_reparto' THEN NEW.id
              WHEN TG_OP = 'DELETE' THEN OLD.regla_reparto_id
              ELSE NEW.regla_reparto_id END;
  IF NOT EXISTS (SELECT 1 FROM regla_reparto WHERE id = rid) THEN
    RETURN NULL;
  END IF;
  SELECT COALESCE(sum(porcentaje), 0) INTO suma FROM regla_reparto_miembro WHERE regla_reparto_id = rid;
  IF suma <> 100 THEN
    RAISE EXCEPTION 'Los porcentajes de la regla de reparto suman % y deben sumar 100', suma
      USING ERRCODE = 'SIFS4', DETAIL = format('regla_reparto=%s', rid);
  END IF;
  RETURN NULL;
END
$$;

CREATE CONSTRAINT TRIGGER trg_regla_reparto_suma
  AFTER INSERT ON regla_reparto
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION sif.trg_regla_reparto_suma();

CREATE CONSTRAINT TRIGGER trg_regla_reparto_miembro_suma
  AFTER INSERT OR UPDATE OR DELETE ON regla_reparto_miembro
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION sif.trg_regla_reparto_suma();

-- Ajuste de cuenta por cobrar (A-2): solo inserción; Σ ≤ monto de la cuenta por cobrar;
-- la reversión revierte la transacción de origen de la cuenta por cobrar.
CREATE FUNCTION sif.trg_cxc_ajuste() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  c cuenta_por_cobrar%ROWTYPE;
  suma numeric;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'Los ajustes de cuentas por cobrar solo se insertan' USING ERRCODE = 'SIFX1';
  END IF;
  SELECT * INTO c FROM cuenta_por_cobrar WHERE perfil_id = NEW.perfil_id AND id = NEW.cuenta_por_cobrar_id FOR UPDATE;
  IF (SELECT transaccion_revertida_id FROM transaccion WHERE perfil_id = NEW.perfil_id AND id = NEW.transaccion_reversion_id)
     IS DISTINCT FROM c.transaccion_id THEN
    RAISE EXCEPTION 'La reversión debe revertir la transacción de origen de la cuenta por cobrar' USING ERRCODE = 'SIFX2';
  END IF;
  SELECT COALESCE(sum(monto), 0) INTO suma FROM cuenta_por_cobrar_ajuste WHERE cuenta_por_cobrar_id = c.id;
  IF suma + NEW.monto > c.monto THEN
    RAISE EXCEPTION 'Los ajustes exceden el monto de la cuenta por cobrar' USING ERRCODE = 'SIFX3';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER trg_cxc_ajuste
  BEFORE INSERT OR UPDATE OR DELETE ON cuenta_por_cobrar_ajuste
  FOR EACH ROW EXECUTE FUNCTION sif.trg_cxc_ajuste();
