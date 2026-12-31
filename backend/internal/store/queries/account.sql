-- name: UsernameExists :one
SELECT EXISTS (SELECT 1 FROM users WHERE username = @username::text);

-- name: CreateUsernameUser :one
INSERT INTO users (username, password_hash, recovery_hash)
VALUES (@username::text, @password_hash::text, @recovery_hash)
RETURNING id;

-- name: CreateGoogleUser :one
INSERT INTO users (google_sub) VALUES (@google_sub::text) RETURNING id;

-- name: GetUser :one
SELECT * FROM users WHERE id = $1;

-- name: GetUserByUsername :one
SELECT * FROM users WHERE username = @username::text;

-- name: GetUserByGoogle :one
SELECT * FROM users WHERE google_sub = @google_sub::text;

-- name: ReplaceCredentials :execrows
UPDATE users SET password_hash = @password_hash::text, recovery_hash = @new_recovery_hash
WHERE id = @id AND recovery_hash = @old_recovery_hash;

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

-- name: DeleteUserSessions :exec
DELETE FROM sessions WHERE user_id = $1;
