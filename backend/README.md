# Dear2027 backend

Go API with Postgres. The contract is [`../openapi.yaml`](../openapi.yaml); deployment is in [`../DEPLOY.md`](../DEPLOY.md).

## Run it locally

Needs Go 1.27 and any Postgres 18. With Docker or Podman:

```sh
podman run -d --name dear2027-dev-pg -p 127.0.0.1:55432:5432 -e POSTGRES_PASSWORD=dev docker.io/library/postgres:18.7-alpine
export DATABASE_URL='postgres://postgres:dev@127.0.0.1:55432/postgres'
go run ./cmd/dear2027
```

PowerShell: `$env:DATABASE_URL = 'postgres://postgres:dev@127.0.0.1:55432/postgres'`.

The API answers at `http://localhost:8080/dear2027/api/v1` and accepts writes from `http://localhost:5173`
(change with `PUBLIC_ORIGIN`). It updates the database by itself. Without keys, captcha is off and Google
sign-in and spoken questions report that they are unavailable. All settings: `internal/config/config.go`.

## Test

```sh
TEST_DATABASE_URL='postgres://postgres:dev@127.0.0.1:55432/postgres' go test ./...
```

Each test makes and drops its own database. Every answer is checked against `openapi.yaml`. Without
`TEST_DATABASE_URL` the API tests are skipped.

## Layout

| Path | What |
| --- | --- |
| `internal/account` | Registration, sign-in, Google, sessions, deletion |
| `internal/mail` | Emails for forgotten passwords, sent through Resend |
| `internal/avatar` | Profile picture, stored in R2 through the Worker |
| `internal/profile` | Owner's profile, public page |
| `internal/message` | Sending, inbox, answers, spoken questions |
| `internal/moderation` | Block, report, erasing old data |
| `internal/admin` | Totals and open reports for admins |
| `internal/metrics` | Prometheus page, and one log line per request |
| `internal/speech` | Google Text-to-Speech, audio files in R2 |
| `internal/store` | SQL: `migrations/` and `queries/`; the Go files are generated |
| `internal/app` | Routes, and the tests |

After changing `openapi.yaml` or any SQL, run `sh generate.sh`. A new migration is a new numbered file in
`internal/store/migrations`; never edit one that has been deployed.

## Rules that must hold

- The view `inbox` is the only definition of "public", and it leaves the sender's technical ids out.
- The database refuses an anonymous message that has a name.
- Blocking marks one message only. Marking others from the same sender would reveal who wrote them.
- Sender ids, and blocks made from them, are erased 30 days after the message arrived.
