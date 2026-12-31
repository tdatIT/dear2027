-- +goose Up
CREATE TABLE users (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    username      text UNIQUE CHECK (username ~ '^[a-z0-9._]{3,49}$'),
    password_hash text,
    recovery_hash bytea,
    google_sub    text UNIQUE,
    created_at    timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT users_one_login CHECK (
        (google_sub IS NULL AND username IS NOT NULL AND password_hash IS NOT NULL AND recovery_hash IS NOT NULL)
        OR (google_sub IS NOT NULL AND username IS NULL AND password_hash IS NULL AND recovery_hash IS NULL)
    )
);

CREATE TABLE sessions (
    token_hash bytea PRIMARY KEY,
    user_id    uuid NOT NULL REFERENCES users ON DELETE CASCADE,
    expires_at timestamptz NOT NULL,
    reauth_at  timestamptz
);
CREATE INDEX sessions_user ON sessions (user_id);
CREATE INDEX sessions_expiry ON sessions (expires_at);

CREATE TABLE profiles (
    user_id          uuid PRIMARY KEY REFERENCES users ON DELETE CASCADE,
    slug             text NOT NULL CONSTRAINT profiles_slug_key UNIQUE,
    display_name     text NOT NULL CHECK (char_length(display_name) BETWEEN 1 AND 24),
    greeting         text NOT NULL DEFAULT '' CHECK (char_length(greeting) <= 90),
    avatar_color     text NOT NULL DEFAULT 'gold' CHECK (avatar_color IN ('gold', 'coral', 'jade', 'red')),
    wishes_public    boolean NOT NULL DEFAULT false,
    questions_public boolean NOT NULL DEFAULT false,
    onboarded        boolean NOT NULL DEFAULT false
);

-- sender_key and sender_net are keyed hashes. They exist only to block abuse and are erased after 30 days.
CREATE TABLE messages (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    profile_id  uuid NOT NULL REFERENCES profiles ON DELETE CASCADE,
    kind        text NOT NULL CHECK (kind IN ('wish', 'question')),
    body        text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 280),
    anonymous   boolean NOT NULL,
    sender_name text CHECK (char_length(sender_name) BETWEEN 1 AND 24),
    is_public   boolean NOT NULL DEFAULT false,
    status      text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'reported')),
    sender_key  bytea,
    sender_net  bytea,
    created_at  timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT messages_anonymous_has_no_name CHECK (anonymous = (sender_name IS NULL))
);
CREATE INDEX messages_inbox ON messages (profile_id, created_at DESC, id DESC);
CREATE INDEX messages_public ON messages (profile_id, kind, created_at DESC, id DESC) WHERE is_public AND status = 'active';
CREATE INDEX messages_sender_expiry ON messages (created_at) WHERE sender_key IS NOT NULL;

CREATE TABLE answers (
    message_id uuid PRIMARY KEY REFERENCES messages ON DELETE CASCADE,
    body       text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 90),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE blocks (
    id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    profile_id uuid NOT NULL REFERENCES profiles ON DELETE CASCADE,
    message_id uuid UNIQUE REFERENCES messages ON DELETE SET NULL,
    sender_key bytea NOT NULL,
    sender_net bytea NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL
);
CREATE INDEX blocks_profile ON blocks (profile_id);

CREATE TABLE reports (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    message_id  uuid NOT NULL UNIQUE REFERENCES messages ON DELETE CASCADE,
    reason      text NOT NULL CHECK (reason IN ('harassment', 'threat', 'sexual', 'spam', 'other')),
    note        text NOT NULL DEFAULT '' CHECK (char_length(note) <= 280),
    status      text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'dismissed')),
    created_at  timestamptz NOT NULL DEFAULT now(),
    resolved_at timestamptz
);

CREATE TABLE rate_limits (
    key          text NOT NULL,
    window_start timestamptz NOT NULL,
    count        integer NOT NULL,
    expires_at   timestamptz NOT NULL,
    PRIMARY KEY (key, window_start)
);
CREATE INDEX rate_limits_expiry ON rate_limits (expires_at);

CREATE TABLE message_audio (
    message_id     uuid NOT NULL REFERENCES messages ON DELETE CASCADE,
    voice          text NOT NULL,
    object_key     text NOT NULL,
    duration_ms    integer NOT NULL,
    last_played_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (message_id, voice)
);
CREATE INDEX message_audio_age ON message_audio (last_played_at);

-- Files wait here until they are removed from R2, so deleting a message or an account never leaves one behind.
CREATE TABLE audio_deletions (
    object_key text PRIMARY KEY,
    queued_at  timestamptz NOT NULL DEFAULT now()
);

-- +goose StatementBegin
CREATE FUNCTION queue_audio_deletion() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO audio_deletions (object_key) VALUES (OLD.object_key) ON CONFLICT DO NOTHING;
    RETURN OLD;
END
$$;
-- +goose StatementEnd
CREATE TRIGGER message_audio_deleted AFTER DELETE ON message_audio
    FOR EACH ROW EXECUTE FUNCTION queue_audio_deletion();

-- Everything a reader may see. "visible" is the only definition of "public", and the sender's
-- technical ids are left out on purpose.
CREATE VIEW inbox AS
SELECT m.id, m.profile_id, m.kind, m.body, m.anonymous, m.sender_name, m.is_public, m.created_at,
       m.status = 'reported' AS reported,
       a.body AS answer,
       EXISTS (SELECT 1 FROM blocks b WHERE b.message_id = m.id) AS blocked,
       m.is_public AND m.status = 'active'
           AND CASE m.kind WHEN 'wish' THEN p.wishes_public ELSE p.questions_public END AS visible
FROM messages m
JOIN profiles p ON p.user_id = m.profile_id
LEFT JOIN answers a ON a.message_id = m.id;

-- +goose Down
DROP VIEW inbox;
DROP TABLE audio_deletions, message_audio, rate_limits, reports, blocks, answers, messages, profiles, sessions, users;
DROP FUNCTION queue_audio_deletion;
