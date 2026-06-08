-- Migration 011: add request/address/attachments fields to contracts

ALTER TABLE contracts
  ADD COLUMN IF NOT EXISTS request_address JSONB DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS attachments JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS photos JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS contact_name TEXT,
  ADD COLUMN IF NOT EXISTS contact_phone TEXT,
  ADD COLUMN IF NOT EXISTS metadata JSONB DEFAULT '{}'::jsonb;

-- Indexes to support JSONB queries
CREATE INDEX IF NOT EXISTS idx_contracts_request_address_gin ON contracts USING gin (request_address);
CREATE INDEX IF NOT EXISTS idx_contracts_attachments_gin ON contracts USING gin (attachments);
CREATE INDEX IF NOT EXISTS idx_contracts_photos_gin ON contracts USING gin (photos);
CREATE INDEX IF NOT EXISTS idx_contracts_metadata_gin ON contracts USING gin (metadata);
