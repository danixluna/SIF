-- Catálogo global de instituciones financieras (sin perfil_id). Lista inicial propuesta para el Sprint 0;
-- se puede ampliar sin migración. Idempotente.
INSERT INTO institucion_financiera (nombre, tipo) VALUES
  ('BBVA México', 'Banco'),
  ('Santander México', 'Banco'),
  ('Banorte', 'Banco'),
  ('Banamex', 'Banco'),
  ('HSBC México', 'Banco'),
  ('Scotiabank México', 'Banco'),
  ('Inbursa', 'Banco'),
  ('Banco Azteca', 'Banco'),
  ('BanCoppel', 'Banco'),
  ('Banregio', 'Banco'),
  ('Afirme', 'Banco'),
  ('Nu México', 'Fintech'),
  ('Mercado Pago', 'Fintech'),
  ('Stori', 'Fintech'),
  ('Klar', 'Fintech'),
  ('Hey Banco', 'Banco'),
  ('Cetesdirecto', 'CasaDeBolsa'),
  ('GBM', 'CasaDeBolsa'),
  ('Kuspit', 'CasaDeBolsa'),
  ('Otro', 'Otro')
ON CONFLICT (nombre) DO NOTHING;
