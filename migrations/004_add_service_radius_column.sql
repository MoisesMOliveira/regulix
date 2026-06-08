-- Migration: 004_add_service_radius_column.sql
-- Adiciona a coluna `service_radius` na tabela public."user" para armazenar o raio de atuação (em km).

ALTER TABLE IF EXISTS public."user"
  ADD COLUMN IF NOT EXISTS service_radius numeric;

CREATE INDEX IF NOT EXISTS user_service_radius_idx ON public."user" (service_radius);

-- OBS: Rode esse script no SQL Editor do Supabase ou via ferramenta de migrations do seu fluxo.
