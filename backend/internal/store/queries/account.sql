-- name: UsernameExists :one
SELECT EXISTS (SELECT 1 FROM users WHERE username = @username::text);

-- name: CreateUsernameUser :one
INSERT INTO users (username, email, password_hash, recovery_hash)
VALUES (@username::text, @email::text, @password_hash::text, @recovery_hash)
RETURNING id;

-- name: CreateGoogleUser :one
INSERT INTO users (google_sub) VALUES (@google_sub::text) RETURNING id;

-- name: ChooseUsername :execrows
UPDATE users SET username = @username::text WHERE id = @id AND username IS NULL;

-- name: SetPassword :exec
UPDATE users SET password_hash = @password_hash::text WHERE id = @id;

-- name: ListResettableByEmail :many
-- Accounts with a password that gave this email. The oldest come first, so that accounts made later with
-- someone else's email cannot push the owner's own out of the message.
SELECT id, username::text AS username, email::text AS email FROM users
WHERE lower(email) = lower(@email::text) AND google_sub IS NULL AND NOT is_admin
ORDER BY created_at, id LIMIT 10;

-- name: CreatePasswordReset :one
INSERT INTO password_resets (user_id, token_hash, expires_at) VALUES ($1, $2, $3) RETURNING id;

-- name: UsePasswordReset :one
-- Deleting the row is what makes a link work only once.
DELETE FROM password_resets WHERE token_hash = $1 AND expires_at > now() RETURNING user_id;

-- name: DeletePasswordResets :exec
DELETE FROM password_resets WHERE user_id = $1;

-- name: DeleteOtherSessions :exec
DELETE FROM sessions WHERE user_id = @user_id AND token_hash <> @keep;

-- name: GetUser :one
SELECT * FROM users WHERE id = $1;

-- name: GetUserByUsername :one
SELECT * FROM users WHERE username = @username::text;

-- name: GetUserByGoogle :one
SELECT * FROM users WHERE google_sub = @google_sub::text;

-- name: DeleteUser :exec
DELETE FROM users WHERE id = $1;

-- name: CreateSession :exec
INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3);

-- name: GetSession :one
SELECT * FROM sessions WHERE token_hash = $1 AND expires_at > now();

-- name: ExtendSession :exec
UPDATE sessions SET expires_at = $2 WHERE token_hash = $1;

-- name: MarkReauthenticated :exec
UPDATE sessions SET reauth_at = now() WHERE token_hash = $1;

-- name: DeleteSession :exec
DELETE FROM sessions WHERE token_hash = $1;
