-- +goose Up
-- A forgotten password starts from the email alone. Several accounts may share one.
CREATE INDEX users_email ON users (lower(email));

-- +goose Down
DROP INDEX users_email;
