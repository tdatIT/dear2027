package app_test

import (
	"os"
	"testing"

	"github.com/jackc/pgx/v5/stdlib"
	"github.com/pressly/goose/v3"
)

// Rows from before version 5 keep their links, and reports and blocks get ids dated when they were made.
func TestUpgradeToUUIDv7(t *testing.T) {
	w := newWorld(t)
	db := stdlib.OpenDBFromPool(w.pool)
	defer db.Close()
	provider, err := goose.NewProvider(goose.DialectPostgres, db, os.DirFS("../store/migrations"))
	must(t, err)
	_, err = provider.DownTo(t.Context(), 4)
	must(t, err)

	w.exec("INSERT INTO users (google_sub) VALUES ('old')")
	w.exec("INSERT INTO profiles (user_id, slug, display_name) SELECT id, 'old', 'Old' FROM users")
	w.exec("INSERT INTO messages (profile_id, kind, body, anonymous) SELECT id, 'wish', n::text, true FROM users, generate_series(1, 3) n")
	w.exec("INSERT INTO reports (message_id, reason, created_at) SELECT id, 'spam', now() - interval '40 days' FROM messages WHERE body <> '3'")
	w.exec("INSERT INTO blocks (profile_id, message_id, sender_key, sender_net, expires_at) SELECT profile_id, id, 'k', 'n', now() FROM messages WHERE body = '1'")
	w.exec("CREATE TABLE before AS SELECT id FROM users UNION ALL SELECT id FROM messages")

	_, err = provider.Up(t.Context())
	must(t, err)

	for want, sql := range map[string]string{
		"old ids kept":    "SELECT count(*) = 4 FROM before WHERE id IN (SELECT id FROM users UNION ALL SELECT id FROM messages)",
		"reports linked":  "SELECT count(*) = 2 FROM reports r JOIN messages m ON m.id = r.message_id WHERE m.body <> '3'",
		"reports are v7":  "SELECT bool_and(uuid_extract_version(id) = 7 AND abs(extract(epoch FROM uuid_extract_timestamp(id) - created_at)) < 60) FROM reports",
		"blocks are v7":   "SELECT count(*) = 1 AND bool_and(uuid_extract_version(id) = 7) FROM blocks",
		"still blocked":   "SELECT count(*) = 1 FROM inbox WHERE blocked AND body = '1'",
		"primary keys":    "SELECT count(*) = 2 FROM pg_constraint WHERE contype = 'p' AND conrelid IN ('reports'::regclass, 'blocks'::regclass)",
		"nothing left v4": "SELECT count(*) = 4 FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'id' AND column_default = 'uuidv7()'",
	} {
		var ok bool
		must(t, w.pool.QueryRow(t.Context(), sql).Scan(&ok))
		if !ok {
			t.Error(want)
		}
	}
}
