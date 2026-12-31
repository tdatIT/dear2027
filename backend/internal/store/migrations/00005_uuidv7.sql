-- +goose Up
-- New ids are UUID v7. Users and messages keep the ids they already have.
ALTER TABLE users ALTER COLUMN id SET DEFAULT uuidv7();
ALTER TABLE messages ALTER COLUMN id SET DEFAULT uuidv7();

-- Reports and blocks had numbers. No other table refers to them, so each row gets a new id dated when the row was made.
ALTER TABLE reports ALTER COLUMN id DROP IDENTITY;
ALTER TABLE reports ALTER COLUMN id TYPE uuid USING uuidv7(created_at - now());
ALTER TABLE reports ALTER COLUMN id SET DEFAULT uuidv7();
ALTER TABLE blocks ALTER COLUMN id DROP IDENTITY;
ALTER TABLE blocks ALTER COLUMN id TYPE uuid USING uuidv7(created_at - now());
ALTER TABLE blocks ALTER COLUMN id SET DEFAULT uuidv7();

-- +goose Down
ALTER TABLE blocks DROP COLUMN id;
ALTER TABLE blocks ADD COLUMN id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY;
ALTER TABLE reports DROP COLUMN id;
ALTER TABLE reports ADD COLUMN id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY;
ALTER TABLE messages ALTER COLUMN id SET DEFAULT gen_random_uuid();
ALTER TABLE users ALTER COLUMN id SET DEFAULT gen_random_uuid();
