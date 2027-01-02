-- 0016 · Reparto predeterminado sin fechas, reparto guardado en cada movimiento y contraparte Negocio
-- Fuente: decisiones del dueño del producto del 1-ene-2027 (docs/dominio/README.md, puntos 40 a 43) y EP-12 HU-02.
-- Cambia la vigencia por fechas de Domain_v0.22 (Regla de Reparto, C2) y adelanta el reparto propio del Sprint 6.
--
-- Antes, un movimiento Compartido sin reparto propio tomaba la regla vigente en su fecha cada vez que se consultaba.
-- Ahora cada Compartido confirmado guarda su reparto, así cambiar el predeterminado nunca mueve lo ya registrado.
-- Los movimientos que ya existen guardan el que tenían; al final se comprueba que la parte de nadie cambió.

-- EP-2 HU-01: tiendas y puestos informales.
ALTER TYPE tipo_contraparte ADD VALUE 'Negocio' AFTER 'Persona';

-- ---------------------------------------------------------------------------
-- Una regla predeterminada por perfil
-- ---------------------------------------------------------------------------
-- Las demás reglas se conservan como historia y ya no se usan. vigente_desde queda como la fecha en que se creó.
ALTER TABLE regla_reparto ADD COLUMN predeterminada boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX ux_regla_reparto_predeterminada ON regla_reparto (perfil_id) WHERE predeterminada;

CREATE TEMP TABLE partes_antes ON COMMIT DROP AS
  SELECT transaccion_id, miembro_id, parte FROM vw_transaccion_parte_miembro;

-- Lo ya registrado guarda la regla que regía en su fecha.
DO $$
DECLARE
  t record;
BEGIN
  FOR t IN
    SELECT x.perfil_id, x.id,
           (SELECT g.id FROM regla_reparto g WHERE g.perfil_id = x.perfil_id AND g.vigente_desde <= x.fecha_real
             ORDER BY g.vigente_desde DESC LIMIT 1) AS regla_id
      FROM transaccion x
     WHERE x.estado_transaccion = 'Confirmada' AND x.ambito = 'Compartido' AND x.tipo IN ('Ingreso', 'Gasto')
       AND x.transaccion_revertida_id IS NULL
       AND NOT EXISTS (SELECT 1 FROM transaccion_reparto r WHERE r.perfil_id = x.perfil_id AND r.transaccion_id = x.id)
  LOOP
    PERFORM sif.permitir_hijas(t.id);
    INSERT INTO transaccion_reparto (transaccion_id, miembro_id, perfil_id, porcentaje)
    SELECT t.id, rm.miembro_id, t.perfil_id, rm.porcentaje
      FROM regla_reparto_miembro rm WHERE rm.perfil_id = t.perfil_id AND rm.regla_reparto_id = t.regla_id;
  END LOOP;
END
$$;

-- La predeterminada es la que rige hoy o, si todas empiezan después, la primera.
UPDATE regla_reparto r SET predeterminada = true
 WHERE r.id = (SELECT g.id FROM regla_reparto g
                CROSS JOIN LATERAL (SELECT g.vigente_desde <= (now() AT TIME ZONE 'America/Mexico_City')::date AS rige) h
                WHERE g.perfil_id = r.perfil_id
                ORDER BY h.rige DESC, CASE WHEN h.rige THEN g.vigente_desde END DESC, g.vigente_desde LIMIT 1);

-- ---------------------------------------------------------------------------
-- Cada Compartido confirmado guarda su reparto
-- ---------------------------------------------------------------------------
-- src/modules/transacciones/movimientos.ts ya lo escribe; esto cubre cualquier otro camino (una Planeada que se confirma).
-- Una reversión no lo lleva: sin reparto propio, baja en proporción (vw_transaccion_parte_miembro).
CREATE FUNCTION sif.trg_transaccion_fijar_reparto() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM transaccion_reparto WHERE perfil_id = NEW.perfil_id AND transaccion_id = NEW.id) THEN
    PERFORM sif.permitir_hijas(NEW.id);
    INSERT INTO transaccion_reparto (transaccion_id, miembro_id, perfil_id, porcentaje)
    SELECT NEW.id, rm.miembro_id, NEW.perfil_id, rm.porcentaje
      FROM regla_reparto g
      JOIN regla_reparto_miembro rm ON rm.perfil_id = g.perfil_id AND rm.regla_reparto_id = g.id
     WHERE g.perfil_id = NEW.perfil_id AND g.predeterminada;
  END IF;
  RETURN NULL;
END
$$;

-- Al final de la transacción de base de datos, cuando ya están las filas que escribió la aplicación.
CREATE CONSTRAINT TRIGGER trg_transaccion_fijar_reparto
  AFTER INSERT OR UPDATE OF estado_transaccion ON transaccion
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  WHEN (NEW.estado_transaccion = 'Confirmada' AND NEW.ambito = 'Compartido' AND NEW.tipo IN ('Ingreso', 'Gasto')
        AND NEW.transaccion_revertida_id IS NULL)
  EXECUTE FUNCTION sif.trg_transaccion_fijar_reparto();

-- Igual que en 0014, salvo que un Compartido que aún no tiene su reparto (una Planeada) usa la regla predeterminada.
CREATE OR REPLACE VIEW vw_transaccion_parte_miembro WITH (security_invoker = true) AS
WITH movimiento AS (
  SELECT t.perfil_id, t.id, t.ambito, t.responsable_miembro_id, t.cuenta_por_cobrar_id,
         COALESCE(t.fecha_real, t.fecha_esperada) AS fecha,
         COALESCE(t.producto_origen_id, t.producto_destino_id) AS producto_id,
         COALESCE(t.monto_real, t.monto_esperado)
         - COALESCE((SELECT sum(c.monto) FROM cuenta_por_cobrar c WHERE c.perfil_id = t.perfil_id AND c.transaccion_id = t.id), 0)
         - COALESCE((SELECT sum(r.monto_real - COALESCE((SELECT sum(j.monto) FROM cuenta_por_cobrar_ajuste j
                                                          WHERE j.perfil_id = r.perfil_id AND j.transaccion_reversion_id = r.id), 0))
                       FROM transaccion r
                      WHERE r.perfil_id = t.perfil_id AND r.transaccion_revertida_id = t.id
                        AND NOT EXISTS (SELECT 1 FROM transaccion_reparto x WHERE x.perfil_id = r.perfil_id AND x.transaccion_id = r.id)), 0) AS hogar
    FROM transaccion t
   WHERE t.tipo IN ('Ingreso', 'Gasto') AND t.transaccion_revertida_id IS NULL
),
peso AS (
  SELECT m.*, p.miembro_id, p.peso
    FROM movimiento m
   CROSS JOIN LATERAL (
         SELECT m.responsable_miembro_id AS miembro_id, 1::numeric AS peso WHERE m.ambito = 'Individual'
         UNION ALL
         SELECT x.miembro_id, COALESCE(x.porcentaje, x.monto) FROM transaccion_reparto x
          WHERE m.ambito = 'Compartido' AND x.perfil_id = m.perfil_id AND x.transaccion_id = m.id
         UNION ALL
         SELECT rm.miembro_id, rm.porcentaje FROM regla_reparto_miembro rm
          WHERE m.ambito = 'Compartido' AND rm.perfil_id = m.perfil_id
            AND rm.regla_reparto_id = (SELECT g.id FROM regla_reparto g
                                        WHERE g.perfil_id = m.perfil_id AND g.predeterminada)
            AND NOT EXISTS (SELECT 1 FROM transaccion_reparto x WHERE x.perfil_id = m.perfil_id AND x.transaccion_id = m.id)) p
   WHERE p.peso > 0
),
redondeo AS (
  SELECT p.perfil_id, p.id, p.miembro_id, p.hogar,
         round(p.hogar * p.peso / sum(p.peso) OVER (PARTITION BY p.perfil_id, p.id), 4) AS parte,
         row_number() OVER (PARTITION BY p.perfil_id, p.id
                            ORDER BY EXISTS (SELECT 1 FROM sif.parte_titulares(p.perfil_id, p.producto_id, 0) q WHERE q.miembro_id = p.miembro_id) DESC,
                                     mi.rol <> 'Principal', p.miembro_id) AS orden
    FROM peso p
    JOIN miembro mi ON mi.perfil_id = p.perfil_id AND mi.id = p.miembro_id
),
sumando AS (
  SELECT r.perfil_id, r.id, r.miembro_id,
         CASE WHEN r.orden = 1 THEN r.hogar - (sum(r.parte) OVER (PARTITION BY r.perfil_id, r.id) - r.parte) ELSE r.parte END AS parte
    FROM redondeo r
  UNION ALL
  SELECT r.perfil_id, r.transaccion_revertida_id, x.miembro_id, -COALESCE(x.monto, round(r.monto_real * x.porcentaje / 100, 4))
    FROM transaccion r
    JOIN transaccion_reparto x ON x.perfil_id = r.perfil_id AND x.transaccion_id = r.id
   WHERE r.transaccion_revertida_id IS NOT NULL
  UNION ALL
  SELECT c.perfil_id, c.transaccion_id, q.miembro_id, q.parte
    FROM cuenta_por_cobrar c
    JOIN transaccion g ON g.perfil_id = c.perfil_id AND g.id = c.transaccion_id
   CROSS JOIN LATERAL sif.parte_titulares(c.perfil_id, g.producto_origen_id, c.monto_condonado) q
   WHERE c.estado = 'Condonada'
)
SELECT s.perfil_id,
       s.id AS transaccion_id,
       s.miembro_id,
       sum(s.parte)::numeric(19,4) AS parte,
       t.cuenta_por_cobrar_id IS NOT NULL AS es_cobro_terceros
  FROM sumando s
  JOIN transaccion t ON t.perfil_id = s.perfil_id AND t.id = s.id
 GROUP BY s.perfil_id, s.id, s.miembro_id, t.cuenta_por_cobrar_id;

SET CONSTRAINTS ALL IMMEDIATE;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM partes_antes a
               LEFT JOIN vw_transaccion_parte_miembro v ON v.transaccion_id = a.transaccion_id AND v.miembro_id = a.miembro_id
              WHERE v.parte IS DISTINCT FROM a.parte) THEN
    RAISE EXCEPTION 'La migración cambiaría la parte de alguien en un movimiento ya registrado';
  END IF;
END
$$;
