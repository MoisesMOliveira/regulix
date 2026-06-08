-- Migration 010: contract observations (historical notes)
CREATE TABLE IF NOT EXISTS contract_observations (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  contract_id uuid NOT NULL,
  author_id uuid, -- typically the professional
  note TEXT NOT NULL,
  meta JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT now()
);

ALTER TABLE contract_observations
  ADD CONSTRAINT fk_obs_contract FOREIGN KEY (contract_id) REFERENCES contracts (id) ON DELETE CASCADE;
ALTER TABLE contract_observations
  ADD CONSTRAINT fk_obs_author FOREIGN KEY (author_id) REFERENCES "user" (id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_obs_contract_id ON contract_observations (contract_id);
CREATE INDEX IF NOT EXISTS idx_obs_author_id ON contract_observations (author_id);