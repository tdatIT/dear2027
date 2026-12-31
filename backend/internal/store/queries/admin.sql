-- name: CreateAdminUser :one
INSERT INTO users (username, password_hash, recovery_hash, is_admin)
VALUES (@username::text, @password_hash::text, @recovery_hash, true)
RETURNING id;

-- name: SetAdminPassword :one
UPDATE users SET password_hash = @password_hash::text WHERE username = @username::text AND is_admin RETURNING id;

-- name: DeleteUserSessions :exec
DELETE FROM sessions WHERE user_id = $1;

-- name: CountEverything :one
SELECT (SELECT count(*) FROM users WHERE NOT is_admin) AS users,
       (SELECT count(*) FROM messages WHERE kind = 'wish') AS wishes,
       (SELECT count(*) FROM messages WHERE kind = 'question') AS questions;
