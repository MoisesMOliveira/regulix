-- Migration: 001_create_users.sql
-- Cria a tabela `users` para armazenar dados de registro (clientes e profissionais)
-- Ajuste o nome da tabela para `user` se você preferir (substitua todas as ocorrências)

-- Extensões necessárias
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Tabela de usuários (armazena clientes e profissionais)
CREATE TABLE IF NOT EXISTS public.users (
  id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  name text,
  email text NOT NULL,
  password_hash text NOT NULL,
  role text NOT NULL DEFAULT 'client', -- 'client' | 'professional' | 'admin'
  phone text,
  cpf_cnpj text,
  company text,
  profession text,
  registration_number text, -- registro profissional / CREA, etc.
  photo_url text,           -- url para foto do cliente
  logo_url text,            -- url para logo (profissional/empresa)
  address jsonb,            -- { "street","number","neighborhood","city","cep" }
  profile jsonb,            -- campo flexível para dados extras
  radius_km numeric,        -- raio de atuação (profissional)
  terms_accepted boolean DEFAULT false,
  active boolean DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Índices úteis
CREATE UNIQUE INDEX IF NOT EXISTS users_email_unique ON public.users ((lower(email)));
CREATE UNIQUE INDEX IF NOT EXISTS users_cpf_unique ON public.users (cpf_cnpj) WHERE cpf_cnpj IS NOT NULL;
CREATE INDEX IF NOT EXISTS users_role_idx ON public.users (role);

-- Trigger para atualizar updated_at automaticamente
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_set_updated_at ON public.users;
CREATE TRIGGER trg_set_updated_at
BEFORE UPDATE ON public.users
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

-- Inserção de exemplo (senha = 123456)
INSERT INTO public.users (name, email, password_hash, role, profile)
VALUES (
  'Teste Exemplo',
  'teste@example.com',
  crypt('123456', gen_salt('bf', 10)),
  'client',
  jsonb_build_object('telefone', null)
)
ON CONFLICT DO NOTHING;

-- Consultas úteis (para uso no SQL editor)
-- Listar usuários (sem expor password_hash)
-- SELECT id, name, email, role, created_at FROM public.users;

-- Buscar usuário (inclui password_hash para verificação no servidor)
-- SELECT id, name, email, role, password_hash FROM public.users WHERE lower(email) = lower('teste@example.com') LIMIT 1;

-- Verificar senha no SQL (retorna true se 'senha_candidata' corresponde ao hash)
-- SELECT (crypt('senha_candidata', password_hash) = password_hash) AS password_ok FROM public.users WHERE email = 'teste@example.com';
