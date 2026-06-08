-- Migration: 002_create_user_table.sql
-- Cria a tabela "user" (identificador entre aspas) para compatibilidade com backend que usa 'user'
-- Inclui colunas necessárias para `register` e `register-client`, índices, trigger e exemplo de inserção.

-- Extensões necessárias
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Observação: usamos o identificador "user" (entre aspas) para corresponder ao nome da tabela usado no código.
-- Se preferir usar outro nome (ex.: users), substitua "user" por users em todo o script.

-- Criação da tabela
CREATE TABLE IF NOT EXISTS public."user" (
  id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  name text,
  email text NOT NULL,
  password_hash text NOT NULL,
  role text NOT NULL DEFAULT 'client', -- 'client' | 'professional' | 'admin'
  phone text,
  cpf_cnpj text,
  company text,
  profession text,
  registration_number text,
  photo_url text,
  logo_url text,
  address jsonb,
  profile jsonb,
  radius_km numeric,
  terms_accepted boolean DEFAULT false,
  active boolean DEFAULT true,
  last_login timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Índices
CREATE UNIQUE INDEX IF NOT EXISTS user_email_unique ON public."user" ((lower(email)));
CREATE UNIQUE INDEX IF NOT EXISTS user_cpf_unique ON public."user" (cpf_cnpj) WHERE cpf_cnpj IS NOT NULL;
CREATE INDEX IF NOT EXISTS user_role_idx ON public."user" (role);

-- Função e trigger para atualizar updated_at automaticamente
CREATE OR REPLACE FUNCTION public.user_set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_user_set_updated_at ON public."user";
CREATE TRIGGER trg_user_set_updated_at
BEFORE UPDATE ON public."user"
FOR EACH ROW
EXECUTE FUNCTION public.user_set_updated_at();

-- Exemplo de inserção (senha = 123456)
INSERT INTO public."user" (name, email, password_hash, role, profile)
VALUES (
  'Teste Exemplo',
  'teste@example.com',
  crypt('123456', gen_salt('bf', 10)),
  'client',
  jsonb_build_object('telefone', null)
)
ON CONFLICT DO NOTHING;

-- Consultas úteis (para testar no SQL editor do Supabase)
-- Selecionar usuários (sem expor password_hash):
-- SELECT id, name, email, role, created_at FROM public."user";

-- Buscar usuário para login (inclui password_hash para verificação no servidor):
-- SELECT id, name, email, role, password_hash FROM public."user" WHERE lower(email) = lower('teste@example.com') LIMIT 1;

-- Teste de verificação de senha em SQL (para debug):
-- SELECT (crypt('123456', password_hash) = password_hash) AS ok FROM public."user" WHERE email = 'teste@example.com';

-- Nota: RLS (Row Level Security) e permissões não são definidas por este script;
-- ajuste políticas em Supabase Dashboard se necessário.
