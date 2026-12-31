-- name: HitRateLimit :one
INSERT INTO rate_limits (key, window_start, count, expires_at)
VALUES (@key, @window_start, 1, @expires_at)
ON CONFLICT (key, window_start) DO UPDATE SET count = rate_limits.count + 1
RETURNING count;

-- name: ClearRateLimit :exec
DELETE FROM rate_limits WHERE key = $1;

-- name: ReserveQuota :execrows
-- Adds the amount only when the total stays within the limit.
INSERT INTO rate_limits (key, window_start, count, expires_at)
SELECT @key, @window_start, @amount::int, @expires_at WHERE @amount::int <= @max_total::int
ON CONFLICT (key, window_start) DO UPDATE SET count = rate_limits.count + excluded.count
WHERE rate_limits.count + excluded.count <= @max_total::int;
