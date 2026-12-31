-- +goose Up
-- One row per link sent for a forgotten password. Only the hash of the token is kept, and using a link deletes its row.
CREATE TABLE password_resets (
    id         uuid PRIMARY KEY DEFAULT uuidv7(),
    user_id    uuid NOT NULL REFERENCES users ON DELETE CASCADE,
    token_hash bytea NOT NULL UNIQUE,
    expires_at timestamptz NOT NULL
);
CREATE INDEX password_resets_user ON password_resets (user_id);
CREATE INDEX password_resets_expiry ON password_resets (expires_at);

-- +goose Down
DROP TABLE password_resets;
