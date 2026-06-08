-- Migration 008: payments table to record transactions
CREATE TABLE IF NOT EXISTS payments (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  professional_id uuid NOT NULL,
  user_id uuid,
  stripe_payment_intent_id TEXT,
  stripe_checkout_session_id TEXT,
  amount_cents INTEGER NOT NULL,
  currency TEXT DEFAULT 'brl',
  application_fee_cents INTEGER DEFAULT 0,
  status TEXT,
  metadata JSONB,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_payments_professional_id ON payments (professional_id);
CREATE INDEX IF NOT EXISTS idx_payments_user_id ON payments (user_id);
