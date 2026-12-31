-- +goose Up
-- The name of the picture in storage. Empty means the coloured initial is shown.
ALTER TABLE profiles ADD COLUMN avatar_key text;

-- Pictures wait here until they are removed from storage, so changing one or deleting an account never leaves one behind.
CREATE TABLE avatar_deletions (
    object_key text PRIMARY KEY,
    queued_at  timestamptz NOT NULL DEFAULT now()
);

-- +goose StatementBegin
CREATE FUNCTION queue_avatar_deletion() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO avatar_deletions (object_key) VALUES (OLD.avatar_key) ON CONFLICT DO NOTHING;
    RETURN NULL;
END
$$;
-- +goose StatementEnd
CREATE TRIGGER profiles_avatar_changed AFTER UPDATE OF avatar_key ON profiles
    FOR EACH ROW WHEN (OLD.avatar_key IS NOT NULL AND OLD.avatar_key IS DISTINCT FROM NEW.avatar_key)
    EXECUTE FUNCTION queue_avatar_deletion();
CREATE TRIGGER profiles_avatar_deleted AFTER DELETE ON profiles
    FOR EACH ROW WHEN (OLD.avatar_key IS NOT NULL)
    EXECUTE FUNCTION queue_avatar_deletion();

-- +goose Down
DROP TRIGGER profiles_avatar_deleted ON profiles;
DROP TRIGGER profiles_avatar_changed ON profiles;
DROP FUNCTION queue_avatar_deletion;
DROP TABLE avatar_deletions;
ALTER TABLE profiles DROP COLUMN avatar_key;
