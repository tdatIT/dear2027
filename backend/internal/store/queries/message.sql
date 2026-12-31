-- name: CreateMessage :exec
INSERT INTO messages (profile_id, kind, body, anonymous, sender_name, sender_key, sender_net)
VALUES ($1, $2, $3, $4, $5, $6, $7);

-- name: IsBlocked :one
-- An address can be shared by a whole school or mobile network, so it only counts for the first day.
SELECT EXISTS (
    SELECT 1 FROM blocks
    WHERE profile_id = @profile_id AND expires_at > now()
      AND (sender_key = @sender_key OR (sender_net = @sender_net AND created_at > now() - interval '1 day'))
);

-- name: GetInboxMessage :one
SELECT * FROM inbox WHERE id = $1 AND profile_id = $2;

-- name: ListInbox :many
SELECT * FROM inbox
WHERE profile_id = @profile_id
  AND (sqlc.narg(kind)::text IS NULL OR kind = sqlc.narg(kind))
  AND (sqlc.narg(before_id)::uuid IS NULL OR (created_at, id) < (sqlc.narg(before_time)::timestamptz, sqlc.narg(before_id)))
ORDER BY created_at DESC, id DESC
LIMIT @page_size;

-- name: ListVisible :many
SELECT * FROM inbox
WHERE profile_id = @profile_id AND kind = @kind AND visible
  AND (sqlc.narg(before_id)::uuid IS NULL OR (created_at, id) < (sqlc.narg(before_time)::timestamptz, sqlc.narg(before_id)))
ORDER BY created_at DESC, id DESC
LIMIT @page_size;

-- name: CountInbox :one
SELECT count(*) FILTER (WHERE kind = 'wish') AS wishes, count(*) FILTER (WHERE kind = 'question') AS questions
FROM messages WHERE profile_id = $1;

-- name: SetMessagePublic :execrows
UPDATE messages SET is_public = @is_public
WHERE id = @id AND profile_id = @profile_id AND (status = 'active' OR NOT @is_public);

-- name: DeleteMessage :execrows
DELETE FROM messages WHERE id = $1 AND profile_id = $2;

-- name: SaveAnswer :execrows
INSERT INTO answers (message_id, body)
SELECT m.id, @body::text FROM messages m WHERE m.id = @id AND m.profile_id = @profile_id AND m.kind = 'question'
ON CONFLICT (message_id) DO UPDATE SET body = excluded.body, updated_at = now();

-- name: GetAudio :one
UPDATE message_audio SET last_played_at = now() WHERE message_id = $1 AND voice = $2
RETURNING object_key, duration_ms;

-- name: SaveAudio :exec
INSERT INTO message_audio (message_id, voice, object_key, duration_ms) VALUES ($1, $2, $3, $4);

-- name: QueueAudioDeletion :exec
INSERT INTO audio_deletions (object_key) VALUES ($1) ON CONFLICT DO NOTHING;
