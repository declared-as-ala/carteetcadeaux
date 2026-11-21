-- Authentification e-mail + mot de passe (Argon2id). Suppression de l OTP de connexion et du MFA TOTP.
-- Aucun utilisateur, carte, achat ou cadeau n est supprime : les comptes existants n ont simplement pas encore de mot de passe
-- (ils le definissent via le lien envoye par « mot de passe oublie »).
ALTER TABLE users
  ADD COLUMN password_hash TEXT,
  ADD COLUMN password_set_at TIMESTAMPTZ,
  ADD COLUMN failed_login_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN locked_until TIMESTAMPTZ,
  ADD COLUMN must_change_password BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN is_demo BOOLEAN NOT NULL DEFAULT false,
  DROP COLUMN totp_secret,
  DROP COLUMN totp_confirmed_at;
ALTER TABLE sessions DROP COLUMN mfa_verified_at;
DROP TABLE otp_challenges;
CREATE TABLE password_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose TEXT NOT NULL CHECK (purpose IN ('RESET','SETUP')),
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX password_tokens_user_id_created_at_idx ON password_tokens(user_id, created_at);
