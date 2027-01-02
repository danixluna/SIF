-- 0023 · Dar de alta un servicio con la fecha de su último pago (EP-5 HU-01; U-9)
-- Pedido por Luna el 2-ene-2027. La fecha_pago de un servicio puede ser la de un pago ya hecho, esté o no registrado en SIF: el que sigue
-- se cuenta desde ahí, sin proponer otra vez el que ya se pagó. No cambia ningún movimiento, saldo ni servicio que ya exista.
ALTER TABLE servicio ADD COLUMN fecha_pago_hecha boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN servicio.fecha_pago_hecha IS 'El pago de fecha_pago ya se hizo, aunque no esté registrado (U-9)';

-- Igual que en 0020, pero la fecha de un pago ya hecho cuenta como anotada.
CREATE OR REPLACE FUNCTION sif.proximos_pagos(s servicio, p_hoy date, p_cuantos integer) RETURNS TABLE (fecha date)
LANGUAGE sql STABLE AS $$
  SELECT o.fecha
    FROM (SELECT 365 / sif.periodos_por_anio(s.periodicidad) AS dias) per
   CROSS JOIN LATERAL (SELECT greatest(max(t.fecha_ocurrencia), CASE WHEN s.fecha_pago_hecha THEN s.fecha_pago END) AS ultima FROM transaccion t
                        WHERE t.perfil_id = s.perfil_id AND t.servicio_id = s.id AND t.origen_ocurrencia = 'Servicio' AND t.estado_transaccion <> 'Anulada') u
   CROSS JOIN LATERAL (SELECT CASE WHEN u.ultima IS NOT NULL THEN u.ultima + per.dias / 2
                                   WHEN sif.ocurrencia(s.fecha_pago, s.periodicidad, 1) <= p_hoy THEN p_hoy
                                   ELSE s.fecha_pago END AS desde) x
   CROSS JOIN LATERAL (SELECT sif.ocurrencia(s.fecha_pago, s.periodicidad, n) AS fecha
                         FROM generate_series(greatest(0, (x.desde - s.fecha_pago) / (per.dias + 1) - 1), greatest(0, (x.desde - s.fecha_pago) / per.dias + 2) + p_cuantos) n) o
   WHERE o.fecha >= x.desde
   ORDER BY o.fecha LIMIT p_cuantos
$$;
