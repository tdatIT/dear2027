-- +goose Up
-- People who sign in with Google now choose a username too, for their link. They still have no password.
ALTER TABLE users DROP CONSTRAINT users_one_login;
ALTER TABLE users ADD CONSTRAINT users_one_login CHECK (
    (google_sub IS NULL AND username IS NOT NULL AND password_hash IS NOT NULL AND recovery_hash IS NOT NULL)
    OR (google_sub IS NOT NULL AND password_hash IS NULL AND recovery_hash IS NULL)
);

-- The link someone may have shared before choosing a username. It keeps opening their page.
ALTER TABLE profiles ADD COLUMN old_slug text UNIQUE;

-- +goose Down
-- Usernames chosen by Google accounts are lost; their links stay as they are.
ALTER TABLE profiles DROP COLUMN old_slug;
ALTER TABLE users DROP CONSTRAINT users_one_login;
UPDATE users SET username = NULL WHERE google_sub IS NOT NULL;
ALTER TABLE users ADD CONSTRAINT users_one_login CHECK (
    (google_sub IS NULL AND username IS NOT NULL AND password_hash IS NOT NULL AND recovery_hash IS NOT NULL)
    OR (google_sub IS NOT NULL AND username IS NULL AND password_hash IS NULL AND recovery_hash IS NULL)
);
