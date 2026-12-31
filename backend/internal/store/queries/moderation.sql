-- name: BlockFromMessage :execrows
-- The ids in a block are the message's ids, so they expire 30 days after the message arrived.
INSERT INTO blocks (profile_id, message_id, sender_key, sender_net, expires_at)
SELECT m.profile_id, m.id, m.sender_key, m.sender_net, m.created_at + interval '30 days' FROM messages m
WHERE m.id = @id AND m.profile_id = @profile_id AND m.sender_key IS NOT NULL AND m.sender_net IS NOT NULL
ON CONFLICT (message_id) DO NOTHING;

-- name: UnblockFromMessage :exec
DELETE FROM blocks WHERE message_id = @id::uuid AND profile_id = @profile_id;

-- name: MarkReported :execrows
UPDATE messages SET status = 'reported', is_public = false WHERE id = $1 AND profile_id = $2;

-- name: SaveReport :exec
INSERT INTO reports (message_id, reason, note) VALUES ($1, $2, $3)
ON CONFLICT (message_id) DO UPDATE
SET reason = excluded.reason, note = excluded.note, status = 'open', created_at = now(), resolved_at = NULL;

-- name: ListOpenReports :many
SELECT r.id, r.reason, r.note, r.created_at, m.kind, m.body
FROM reports r JOIN messages m ON m.id = r.message_id
WHERE r.status = 'open' ORDER BY r.created_at;

-- name: DismissReport :one
UPDATE reports SET status = 'dismissed', resolved_at = now() WHERE id = $1 AND status = 'open' RETURNING message_id;

-- name: RestoreMessage :exec
UPDATE messages SET status = 'active' WHERE id = $1;

-- name: DeleteReportedMessage :execrows
DELETE FROM messages m USING reports r WHERE r.message_id = m.id AND r.id = $1 AND r.status = 'open';

-- name: PurgeSessions :exec
DELETE FROM sessions WHERE expires_at <= now();

-- name: PurgePasswordResets :exec
DELETE FROM password_resets WHERE expires_at <= now();

-- name: PurgeRateLimits :exec
DELETE FROM rate_limits WHERE expires_at <= now();

-- name: EraseSenderIDs :execrows
UPDATE messages SET sender_key = NULL, sender_net = NULL
WHERE sender_key IS NOT NULL AND created_at < now() - interval '30 days';

-- name: PurgeBlocks :execrows
DELETE FROM blocks WHERE expires_at <= now();

-- name: PurgeStaleAudio :execrows
DELETE FROM message_audio WHERE last_played_at < now() - interval '30 days';

-- name: ListAudioDeletions :many
SELECT object_key FROM audio_deletions ORDER BY queued_at LIMIT 500;

-- name: FinishAudioDeletion :exec
DELETE FROM audio_deletions WHERE object_key = $1;

-- name: QueueAvatarDeletion :exec
INSERT INTO avatar_deletions (object_key) VALUES ($1) ON CONFLICT DO NOTHING;

-- name: ListAvatarDeletions :many
SELECT object_key FROM avatar_deletions ORDER BY queued_at LIMIT 500;

-- name: FinishAvatarDeletion :exec
DELETE FROM avatar_deletions WHERE object_key = $1;
