-- name: CreateProfile :exec
INSERT INTO profiles (user_id, slug, display_name) VALUES ($1, $2, $3);

-- name: GetProfile :one
SELECT * FROM profiles WHERE user_id = $1;

-- name: GetProfileBySlug :one
-- A shared old link wins over a new random one that happens to be the same.
SELECT * FROM profiles WHERE slug = @slug::text OR old_slug = @slug::text ORDER BY (old_slug = @slug::text) DESC NULLS LAST LIMIT 1;

-- name: UseUsernameAsSlug :exec
-- The old link is kept only when its owner has seen it, which is after the wizard.
UPDATE profiles SET old_slug = CASE WHEN onboarded THEN slug END, slug = @username::text WHERE user_id = @user_id;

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
