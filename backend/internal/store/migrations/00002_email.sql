-- +goose Up
-- Asked of every new username account, for resetting a password later. Accounts from before this have none,
-- and Google accounts never do. It is neither confirmed nor unique, so it does not prove who someone is.
ALTER TABLE users ADD COLUMN email text CHECK (char_length(email) BETWEEN 5 AND 254);
