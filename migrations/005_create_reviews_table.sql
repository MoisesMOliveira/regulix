-- Migration: 005_create_reviews_table.sql
-- Cria tabela de avaliações para profissionais

CREATE TABLE IF NOT EXISTS public.reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  professional_id uuid NOT NULL,
  user_id uuid, -- opcional: quem fez a avaliação
  rating integer NOT NULL CHECK (rating >= 1 AND rating <= 5),
  comment text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz
);

-- Índice para busca por profissional
CREATE INDEX IF NOT EXISTS idx_reviews_professional_id ON public.reviews (professional_id);

-- FK opcional (comente caso a tabela user tenha nome diferente ou não exista)
-- ALTER TABLE public.reviews
--   ADD CONSTRAINT fk_reviews_professional FOREIGN KEY (professional_id) REFERENCES public."user"(id) ON DELETE CASCADE;

-- Para usar gen_random_uuid() certifique-se de que a extensão pgcrypto está disponível:
-- CREATE EXTENSION IF NOT EXISTS pgcrypto;