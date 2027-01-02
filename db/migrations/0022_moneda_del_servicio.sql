-- 0022 · Cada servicio tiene la moneda en que se cobra (EP-5 HU-01; U-8, cambia U-5)
-- Pedido por Luna el 2-ene-2027. Antes la moneda salía del producto con que se paga, así que un servicio cobrado en pesos pedía su importe
-- en dólares al elegir una cuenta en dólares. Su importe ya no depende de la cuenta; lo que sale de ella, sí, y se captura en cada pago.
-- No cambia ningún movimiento ni saldo.
ALTER TABLE servicio ADD COLUMN moneda moneda NOT NULL DEFAULT 'MXN';
COMMENT ON COLUMN servicio.moneda IS 'En la que cobra el proveedor; es la de importe_actual. Puede ser distinta de la del producto con que se paga (U-8)';

-- Los que ya existen se capturaron en la moneda de su producto: conservan la cifra con su moneda, y se corrigen al editarlos.
UPDATE servicio s SET moneda = p.moneda FROM producto p
 WHERE p.perfil_id = s.perfil_id AND p.id = s.producto_id AND p.moneda <> s.moneda;
