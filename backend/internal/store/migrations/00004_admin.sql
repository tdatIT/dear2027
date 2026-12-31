-- +goose Up
-- Only the command `dear2027 admin password` makes an admin; nothing in the API does.
ALTER TABLE users ADD COLUMN is_admin boolean NOT NULL DEFAULT false;

-- +goose Down
ALTER TABLE users DROP COLUMN is_admin;
