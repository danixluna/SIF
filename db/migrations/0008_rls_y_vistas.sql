-- 0008 · Seguridad por fila (RLS), permisos y vistas
-- Ver docs/adr/0006-rls-aislamiento-perfil.md.
-- Las FK compuestas con perfil_id son la primera barrera (X-02); RLS es la defensa adicional:
-- una sesión autenticada solo ve y escribe filas de su propio perfil.
-- Roles de Supabase: anon (sin sesión), authenticated (con sesión), service_role (servidor; ignora RLS).

-- ¿El perfil es del usuario de la sesión? SECURITY DEFINER para no depender de la política de perfil_financiero.
CREATE FUNCTION sif.es_mi_perfil(p_perfil_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM perfil_financiero p WHERE p.id = p_perfil_id AND p.usuario_id = auth.uid())
$$;

GRANT USAGE ON SCHEMA sif TO authenticated, service_role;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA sif TO authenticated, service_role;

-- Usuario: cada quien su propia fila.
ALTER TABLE usuario ENABLE ROW LEVEL SECURITY;
CREATE POLICY usuario_propio ON usuario FOR ALL TO authenticated
  USING (id = auth.uid()) WITH CHECK (id = auth.uid());
GRANT SELECT, INSERT, UPDATE ON usuario TO authenticated;

-- Perfil: el del usuario de la sesión.
ALTER TABLE perfil_financiero ENABLE ROW LEVEL SECURITY;
CREATE POLICY perfil_propio ON perfil_financiero FOR ALL TO authenticated
  USING (usuario_id = auth.uid()) WITH CHECK (usuario_id = auth.uid());
GRANT SELECT, INSERT, UPDATE ON perfil_financiero TO authenticated;

-- Catálogo global: solo lectura.
ALTER TABLE institucion_financiera ENABLE ROW LEVEL SECURITY;
CREATE POLICY institucion_lectura ON institucion_financiera FOR SELECT TO authenticated USING (true);
GRANT SELECT ON institucion_financiera TO authenticated;

-- Bitácora: se lee la del propio perfil; la escribe solo el trigger (SECURITY DEFINER).
ALTER TABLE bitacora_cambio ENABLE ROW LEVEL SECURITY;
CREATE POLICY bitacora_lectura ON bitacora_cambio FOR SELECT TO authenticated USING (sif.es_mi_perfil(perfil_id));
GRANT SELECT ON bitacora_cambio TO authenticated;

-- Resto de tablas con perfil_id: misma política para todas.
DO $$
DECLARE
  t text;
BEGIN
  FOR t IN
    SELECT c.relname
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND c.relkind = 'r'
       AND c.relname NOT IN ('bitacora_cambio')
       AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'perfil_id' AND NOT a.attisdropped)
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY perfil_propio ON %I FOR ALL TO authenticated
                      USING (sif.es_mi_perfil(perfil_id)) WITH CHECK (sif.es_mi_perfil(perfil_id))', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO authenticated', t);
  END LOOP;
END
$$;

-- service_role (procesos del servidor: proceso diario, migraciones de datos) tiene acceso completo.
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO service_role;
REVOKE UPDATE, DELETE, TRUNCATE ON bitacora_cambio FROM service_role;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Vistas. security_invoker: la vista respeta la RLS de quien consulta.
-- Las demás vistas del modelo (vw_TransaccionParteMiembro, vw_SaldoPorCobrar,
-- vw_EstadoCuentaTarjetaPago, vw_DeudaCosto, vw_CorteSaldoPareja) llegan con su sprint.
-- ---------------------------------------------------------------------------

-- vw_CuentaSaldoDisponible (D3): saldo de la cuenta menos sus apartados activos.
CREATE VIEW vw_cuenta_saldo_disponible WITH (security_invoker = true) AS
SELECT c.perfil_id,
       c.id                                              AS cuenta_id,
       c.saldo_actual,
       COALESCE(sum(a.saldo_actual), 0)                  AS saldo_apartados,
       c.saldo_actual - COALESCE(sum(a.saldo_actual), 0) AS saldo_disponible
  FROM cuenta c
  LEFT JOIN (apartado a
             JOIN producto p ON p.perfil_id = a.perfil_id AND p.id = a.id AND p.estado = 'Activo')
         ON a.perfil_id = c.perfil_id AND a.cuenta_padre_id = c.id
 GROUP BY c.perfil_id, c.id, c.saldo_actual;

GRANT SELECT ON vw_cuenta_saldo_disponible TO authenticated, service_role;
