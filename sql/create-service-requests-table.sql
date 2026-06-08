-- Cria a tabela de requisições de serviços
CREATE TABLE IF NOT EXISTS service_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id text NOT NULL,
  professional_id text,
  service_name text NOT NULL,
  description text,
  address jsonb,
  tamanho_imovel_m2 text,
  tipo_imovel text,
  matricula_imovel text,
  iptu_numero text,
  area_terreno text,
  area_construida text,
  started_at text,
  status text NOT NULL DEFAULT 'Aberta',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'service_requests' AND column_name = 'professional_id'
  ) THEN
    ALTER TABLE service_requests ADD COLUMN professional_id text;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'service_requests' AND column_name = 'tamanho_imovel_m2'
  ) THEN
    ALTER TABLE service_requests ADD COLUMN tamanho_imovel_m2 text;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'service_requests' AND column_name = 'tipo_imovel'
  ) THEN
    ALTER TABLE service_requests ADD COLUMN tipo_imovel text;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'service_requests' AND column_name = 'matricula_imovel'
  ) THEN
    ALTER TABLE service_requests ADD COLUMN matricula_imovel text;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'service_requests' AND column_name = 'iptu_numero'
  ) THEN
    ALTER TABLE service_requests ADD COLUMN iptu_numero text;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'service_requests' AND column_name = 'area_terreno'
  ) THEN
    ALTER TABLE service_requests ADD COLUMN area_terreno text;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'service_requests' AND column_name = 'area_construida'
  ) THEN
    ALTER TABLE service_requests ADD COLUMN area_construida text;
  END IF;
END$$;

-- Índice opcional para consulta do cliente
CREATE INDEX IF NOT EXISTS idx_service_requests_client_id ON service_requests (client_id);
