-- 0012 · Corrige dos triggers que impedían guardar cualquier reparto
-- Los encontraron las pruebas fila por fila de CP-80 (tests/db/cp80-filas.test.ts).
--
-- Las dos funciones sirven a dos tablas cada una y nombraban, en una misma expresión, columnas que solo
-- tiene una de ellas. PL/pgSQL resuelve todos los campos de NEW y OLD de una expresión antes de evaluarla,
-- aunque la condición los descarte, así que fallaban con 42703 ("record has no field"):
--   * sif.trg_regla_reparto_suma (0006): toda alta en regla_reparto.
--   * sif.trg_transaccion_hija_inmutable (0006): toda alta o cambio en transaccion_reparto.
-- La regla de negocio no cambia; solo se separan las expresiones por tabla. Los triggers ya creados
-- siguen apuntando a estas funciones.

-- Regla de reparto (D7): los porcentajes de una regla suman 100.
CREATE OR REPLACE FUNCTION sif.trg_regla_reparto_suma() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  rid uuid;
  suma numeric;
BEGIN
  IF TG_TABLE_NAME = 'regla_reparto' THEN
    rid := NEW.id;
  ELSIF TG_OP = 'DELETE' THEN
    rid := OLD.regla_reparto_id;
  ELSE
    rid := NEW.regla_reparto_id;
  END IF;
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

-- Tablas hijas de una transacción Confirmada (P-02): reparto y cuentas por cobrar no cambian.
CREATE OR REPLACE FUNCTION sif.trg_transaccion_hija_inmutable() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  r record;
BEGIN
  r := CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  IF TG_TABLE_NAME = 'cuenta_por_cobrar' AND TG_OP = 'UPDATE' THEN
    IF (NEW.transaccion_id, NEW.contraparte_id, NEW.monto) IS NOT DISTINCT FROM (OLD.transaccion_id, OLD.contraparte_id, OLD.monto) THEN
      RETURN NEW;  -- estado, condonación y notas sí cambian después de confirmar
    END IF;
  END IF;
  IF sif.transaccion_bloqueada(r.perfil_id, r.transaccion_id)
     OR (TG_OP = 'UPDATE' AND sif.transaccion_bloqueada(OLD.perfil_id, OLD.transaccion_id)) THEN
    RAISE EXCEPTION 'El reparto y las cuentas por cobrar de una transacción Confirmada no cambian'
      USING ERRCODE = 'SIFI5', DETAIL = format('transaccion=%s', r.transaccion_id);
  END IF;
  RETURN r;
END
$$;
