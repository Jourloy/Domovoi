-- An invitation has no OAuth state until the recipient starts sign-in.
ALTER TABLE tripo_logins
    ADD COLUMN invite_hash text UNIQUE,
    ALTER COLUMN state_hash DROP NOT NULL,
    ADD CHECK (state_hash IS NOT NULL OR invite_hash IS NOT NULL);
