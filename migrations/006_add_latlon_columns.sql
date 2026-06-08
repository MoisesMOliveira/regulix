-- Migration: 006_add_latlon_columns.sql
-- Adiciona colunas latitude/longitude na tabela de usuários

ALTER TABLE public."user"
  ADD COLUMN IF NOT EXISTS latitude double precision,
  ADD COLUMN IF NOT EXISTS longitude double precision;

-- Índice simples para consultas envolvendo latitude/longitude
CREATE INDEX IF NOT EXISTS idx_user_lat_lon ON public."user" (latitude, longitude);

-- Observação: para consultas geográficas em escala, considere instalar PostGIS e usar
-- uma coluna do tipo geography(Point, 4326) com índice GIST para melhor desempenho.
