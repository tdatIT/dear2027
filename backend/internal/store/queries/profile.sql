-- name: CreateProfile :exec
INSERT INTO profiles (user_id, slug, display_name) VALUES ($1, $2, $3);

-- name: GetProfile :one
SELECT * FROM profiles WHERE user_id = $1;

-- name: GetProfileBySlug :one
SELECT * FROM profiles WHERE slug = $1;

-- name: UpdateProfile :one
UPDATE profiles SET
    display_name     = coalesce(sqlc.narg(display_name), display_name),
    slug             = CASE WHEN onboarded OR EXISTS (SELECT 1 FROM users u WHERE u.id = profiles.user_id AND u.username IS NOT NULL)
                            THEN slug ELSE coalesce(sqlc.narg(new_slug), slug) END,
    greeting         = coalesce(sqlc.narg(greeting), greeting),
    avatar_color     = coalesce(sqlc.narg(avatar_color), avatar_color),
    wishes_public    = coalesce(sqlc.narg(wishes_public), wishes_public),
    questions_public = coalesce(sqlc.narg(questions_public), questions_public),
    onboarded        = onboarded OR @finish::boolean
WHERE user_id = @user_id
RETURNING *;

-- name: SetAvatar :one
-- A trigger queues the picture that was there before for removal.
UPDATE profiles SET avatar_key = sqlc.narg(avatar_key) WHERE user_id = @user_id RETURNING *;
