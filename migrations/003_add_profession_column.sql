-- Migration: 003_add_profession_column.sql
-- Adiciona a coluna `profession` na tabela public."user" para armazenar a profissão diretamente.

ALTER TABLE IF EXISTS public."user"
  ADD COLUMN IF NOT EXISTS profession text;

CREATE INDEX IF NOT EXISTS user_profession_idx ON public."user" (profession);

-- OBS: Rode esse script no SQL Editor do Supabase ou via ferramenta de migrations do seu fluxo.
