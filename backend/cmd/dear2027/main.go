// Command dear2027 is the API server and its small set of maintenance commands.
package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"
	"uuid"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/tdatIT/dear2027/backend/internal/account"
	"github.com/tdatIT/dear2027/backend/internal/app"
	"github.com/tdatIT/dear2027/backend/internal/config"
	"github.com/tdatIT/dear2027/backend/internal/moderation"
	"github.com/tdatIT/dear2027/backend/internal/security"
	"github.com/tdatIT/dear2027/backend/internal/store"
)

const usage = `dear2027 [command]

  serve                  update the database, then run the API (default)
  migrate                only update the database
  reports                list open reports
  reports dismiss <id>   the report was not justified; the message goes back to private
  reports remove <id>    delete the reported message
  admin password         make the admin account, or give it a new password, and print it
  user password <name>   give an account a new random password, print it, and sign the account out everywhere
  health                 check a running server, for Docker
`

func main() {
	slog.SetDefault(slog.New(slog.NewJSONHandler(os.Stderr, nil)))
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	if err := run(ctx, os.Args[1:]); err != nil {
		slog.Error("stopped", "error", err)
		os.Exit(1)
	}
}

func run(ctx context.Context, args []string) error {
	if len(args) == 0 {
		args = []string{"serve"}
	}
	if args[0] == "health" {
		return health(ctx)
	}
	c, err := config.FromEnv()
	if err != nil {
		return err
	}
	pool, err := pgxpool.New(ctx, c.DatabaseURL)
	if err != nil {
		return err
	}
	defer pool.Close()

	switch args[0] {
	case "serve":
		return serve(ctx, c, pool)
	case "migrate":
		return store.Migrate(ctx, pool)
	case "reports":
		return reports(ctx, &moderation.Service{Pool: pool, Queries: store.New(pool)}, args[1:])
	case "admin":
		return adminPassword(ctx, pool, args[1:])
	case "user":
		return userPassword(ctx, pool, args[1:])
	default:
		fmt.Fprint(os.Stderr, usage)
		return fmt.Errorf("unknown command %q", args[0])
	}
}

func serve(ctx context.Context, c config.Config, pool *pgxpool.Pool) error {
	if err := store.Migrate(ctx, pool); err != nil {
		return err
	}
	a, err := app.New(c, pool, app.Outside{})
	if err != nil {
		return err
	}
	go a.Moderation.CleanForever(ctx, a.Files)
	go func() {
		for range time.Tick(time.Minute) {
			a.Metrics.Forget()
		}
	}()

	server := &http.Server{
		Addr: c.Addr, Handler: a,
		ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 15 * time.Second, WriteTimeout: 60 * time.Second, IdleTimeout: 2 * time.Minute,
		MaxHeaderBytes: 32 << 10,
	}
	failed := make(chan error, 1)
	go func() { failed <- server.ListenAndServe() }()
	slog.Info("listening", "address", c.Addr, "web", c.WebURL("/"), "google", c.GoogleEnabled(), "tts", c.TTSEnabled(), "mail", c.ResendAPIKey != "", "captcha", c.TurnstileSecret != "")
	select {
	case err := <-failed:
		return err
	case <-ctx.Done():
	}
	last, cancel := context.WithTimeout(context.WithoutCancel(ctx), 30*time.Second)
	defer cancel()
	err = server.Shutdown(last)
	a.Finish()
	return err
}

func reports(ctx context.Context, m *moderation.Service, args []string) error {
	if len(args) == 0 {
		rows, err := m.Queries.ListOpenReports(ctx)
		if err != nil {
			return err
		}
		for _, r := range rows {
			fmt.Printf("%s  %s  %s  %s\n  %q\n", r.ID, r.CreatedAt.Format(time.DateTime), r.Kind, r.Reason, r.Body)
			if r.Note != "" {
				fmt.Printf("  note: %q\n", r.Note)
			}
		}
		fmt.Printf("%d open\n", len(rows))
		return nil
	}
	if len(args) != 2 {
		return errors.New("use: reports dismiss <id> or reports remove <id>")
	}
	id := args[1]
	if _, err := uuid.Parse(id); err != nil {
		return err
	}
	switch args[0] {
	case "dismiss":
		return m.Dismiss(ctx, id)
	case "remove":
		return m.Remove(ctx, id)
	}
	return fmt.Errorf("unknown command %q", args[0])
}

// adminPassword prints to the terminal only. Nothing here may go to the log.
func adminPassword(ctx context.Context, pool *pgxpool.Pool, args []string) error {
	if len(args) != 1 || args[0] != "password" {
		return errors.New("use: admin password")
	}
	password, err := accounts(pool).NewAdminPassword(ctx)
	if err != nil {
		return err
	}
	fmt.Printf("username: %s\npassword: %s\n", account.AdminUsername, password)
	return nil
}

// userPassword prints to the terminal only, like adminPassword.
func userPassword(ctx context.Context, pool *pgxpool.Pool, args []string) error {
	if len(args) != 2 || args[0] != "password" {
		return errors.New("use: user password <username>")
	}
	password, err := accounts(pool).ResetPassword(ctx, args[1])
	if err != nil {
		return err
	}
	fmt.Printf("username: %s\npassword: %s\n", args[1], password)
	return nil
}

func accounts(pool *pgxpool.Pool) *account.Service {
	return &account.Service{Pool: pool, Queries: store.New(pool), Passwords: security.NewPasswords(1)}
}

func health(ctx context.Context) error {
	ctx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, "http://127.0.0.1:8080/healthz", nil)
	if err != nil {
		return err
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return errors.New(res.Status)
	}
	return nil
}
