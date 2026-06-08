-- Migration 007: add Stripe Connect columns to user table
ALTER TABLE "user"
  ADD COLUMN IF NOT EXISTS payment_account_id TEXT,
  ADD COLUMN IF NOT EXISTS payment_customer_id TEXT,
  ADD COLUMN IF NOT EXISTS payment_onboarded BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS payout_info JSONB;

-- index for faster lookup by payment_account_id
CREATE INDEX IF NOT EXISTS idx_user_payment_account_id ON "user" (payment_account_id);
