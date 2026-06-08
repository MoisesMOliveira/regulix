-- Migration 009: contracts table
CREATE TABLE IF NOT EXISTS contracts (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  client_id uuid NOT NULL,
  professional_id uuid NOT NULL,
  status TEXT DEFAULT 'pending', -- e.g. pending, active, completed, cancelled
  started_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
  ended_at TIMESTAMP WITH TIME ZONE,
  value_cents INTEGER,
  currency TEXT DEFAULT 'brl',
  details TEXT,
  progress JSONB DEFAULT '{}'::jsonb, -- structured progress updates (optional)
  created_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT now()
);

-- Foreign keys (assumes users are in public."user")
ALTER TABLE contracts
  ADD CONSTRAINT fk_contract_client_user FOREIGN KEY (client_id) REFERENCES "user" (id) ON DELETE SET NULL;
ALTER TABLE contracts
  ADD CONSTRAINT fk_contract_professional_user FOREIGN KEY (professional_id) REFERENCES "user" (id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_contracts_client_id ON contracts (client_id);
CREATE INDEX IF NOT EXISTS idx_contracts_professional_id ON contracts (professional_id);
CREATE INDEX IF NOT EXISTS idx_contracts_status ON contracts (status);