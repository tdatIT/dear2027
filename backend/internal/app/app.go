// Package app connects the packages into one HTTP server.
package app

import (
	"cmp"
	"context"
	"log/slog"
	"net/http"
	"runtime/debug"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/tdatIT/dear2027/backend/internal/account"
	"github.com/tdatIT/dear2027/backend/internal/admin"
	"github.com/tdatIT/dear2027/backend/internal/api"
	"github.com/tdatIT/dear2027/backend/internal/avatar"
	"github.com/tdatIT/dear2027/backend/internal/captcha"
	"github.com/tdatIT/dear2027/backend/internal/config"
	"github.com/tdatIT/dear2027/backend/internal/httpx"
	"github.com/tdatIT/dear2027/backend/internal/mail"
	"github.com/tdatIT/dear2027/backend/internal/message"
	"github.com/tdatIT/dear2027/backend/internal/metrics"
	"github.com/tdatIT/dear2027/backend/internal/moderation"
	"github.com/tdatIT/dear2027/backend/internal/profile"
	"github.com/tdatIT/dear2027/backend/internal/ratelimit"
	"github.com/tdatIT/dear2027/backend/internal/security"
	"github.com/tdatIT/dear2027/backend/internal/speech"
	"github.com/tdatIT/dear2027/backend/internal/store"
)

// Outside replaces the services on the internet in tests. Empty fields mean the real ones.
type Outside struct {
	TurnstileURL string
	GoogleIssuer string
	Synth        speech.Synthesizer
	Files        speech.Files
	Avatars      avatar.Files
	Mail         mail.Sender
}

type App struct {
	http.Handler
	Metrics    *metrics.Metrics
	Moderation *moderation.Service
	Files      moderation.Files // nil when audio is not configured
	accounts   *account.Service
}

func New(c config.Config, pool *pgxpool.Pool, out Outside) (*App, error) {
	q := store.New(pool)
	limiter := ratelimit.New(q)
	hasher := security.NewHasher(c.AppSecret)
	turnstile := &captcha.Turnstile{Secret: c.TurnstileSecret, URL: out.TurnstileURL}

	accounts := &account.Service{
		Config: c, Pool: pool, Queries: q, Limiter: limiter, Captcha: turnstile,
		Passwords: security.NewPasswords(2), Hasher: hasher, Mail: out.Mail,
	}
	if accounts.Mail == nil && c.ResendAPIKey != "" {
		accounts.Mail = &mail.Resend{Key: c.ResendAPIKey, From: c.MailFrom, URL: c.ResendURL}
	}
	if c.GoogleEnabled() {
		accounts.Google = &account.Google{
			Issuer: cmp.Or(out.GoogleIssuer, c.GoogleIssuer), ClientID: c.GoogleClientID, ClientSecret: c.GoogleClientSecret,
			RedirectURL: c.PublicOrigin + c.APIPath() + "/auth/google/callback",
		}
	}
	a := &App{Metrics: metrics.New(pool), Moderation: &moderation.Service{Pool: pool, Queries: q}, accounts: accounts}

	var voice *speech.Service
	if out.Synth == nil && c.TTSEnabled() {
		synth, err := speech.NewGoogle(c.TTSCredentialsFile, c.TTSVoice)
		if err != nil {
			return nil, err
		}
		files, err := speech.NewR2(c.R2Endpoint, c.R2AccessKey, c.R2SecretKey, c.R2Bucket, true)
		if err != nil {
			return nil, err
		}
		out.Synth, out.Files = synth, files
	}
	if out.Synth != nil {
		voice = &speech.Service{
			Queries: q, Limiter: limiter, Hasher: hasher, Voice: c.TTSVoice, Synth: out.Synth, Files: out.Files,
			DailyPerUser: c.TTSDailyPerUser, MonthlyChars: c.TTSMonthlyChars,
		}
		a.Files = out.Files
	}
	if out.Avatars == nil && c.AvatarStoreURL != "" {
		out.Avatars = avatar.Store{URL: c.AvatarStoreURL, Secret: c.ProxySecret}
	}
	a.Moderation.Avatars = out.Avatars
	avatars := &avatar.Service{Queries: q, Limiter: limiter, Hasher: hasher, Files: out.Avatars, View: accounts.View}
	profiles := &profile.Service{Queries: q, Public: q, Hasher: hasher, View: accounts.View, Avatar: c.AvatarURL}
	messages := &message.Service{Config: c, Queries: q, Limiter: limiter, Captcha: turnstile, Hasher: hasher, Speech: voice}

	admins := &admin.Service{Queries: q, Moderation: a.Moderation}

	settings := api.Config{TurnstileSiteKey: c.TurnstileSiteKey, GoogleEnabled: accounts.Google != nil, TtsEnabled: voice != nil, AvatarsEnabled: out.Avatars != nil, PasswordResetEnabled: accounts.Mail != nil}
	h := httpx.Handler

	const health = "/healthz"
	measured := c.BasePath + "/api/metrics" // under /api/, the only part that the proxies pass on
	root := chi.NewRouter()
	root.Use(a.Metrics.Observe(health, measured), recoverer)
	if c.MetricsPassword != "" {
		// Prometheus calls this server directly, so it is not behind the Worker's secret.
		root.Method(http.MethodGet, measured, a.Metrics.Handler(c.MetricsUsername, c.MetricsPassword))
	}
	root.Get(health, func(w http.ResponseWriter, r *http.Request) {
		if err := pool.Ping(r.Context()); err != nil {
			http.Error(w, "database unavailable", http.StatusServiceUnavailable)
			return
		}
		_, _ = w.Write([]byte("ok"))
	})
	root.Route(c.APIPath(), func(r chi.Router) {
		r.Use(httpx.Headers, httpx.ViaProxy(c.ProxySecret), a.countVisitor, httpx.SameOrigin(c.PublicOrigin))
		missing := h(func(http.ResponseWriter, *http.Request) error { return httpx.NotFound() })
		r.NotFound(missing)
		r.MethodNotAllowed(missing)

		r.Get("/config", h(func(w http.ResponseWriter, r *http.Request) error { return httpx.JSON(w, http.StatusOK, settings) }))
		r.Get("/auth/username-availability", h(accounts.Availability))
		r.Post("/auth/register", h(accounts.Register))
		r.Post("/auth/login", h(accounts.Login))
		r.Post("/auth/password/forgot", h(accounts.ForgotPassword))
		r.Post("/auth/password/reset", h(accounts.UseResetLink))
		r.Post("/auth/logout", h(accounts.Logout))
		r.Get("/auth/google", accounts.StartGoogle)
		r.Get("/auth/google/callback", accounts.GoogleCallback)

		r.Get("/profiles/{slug}", h(profiles.Get))
		r.Get("/profiles/{slug}/messages", h(profiles.Messages))
		r.Post("/profiles/{slug}/messages", h(messages.Send))

		r.Group(func(r chi.Router) {
			r.Use(accounts.Required)
			r.Get("/me", h(accounts.Me))
			r.Delete("/me", h(accounts.Delete))
			r.Put("/me/username", h(accounts.ChooseUsername))
			r.Put("/me/password", h(accounts.ChangePassword))
			r.Patch("/me/profile", h(profiles.Update))
			r.Put("/me/avatar", h(avatars.Upload))
			r.Delete("/me/avatar", h(avatars.Remove))
			r.Get("/me/messages", h(messages.List))
			r.Patch("/me/messages/{id}", h(messages.SetPublic))
			r.Delete("/me/messages/{id}", h(messages.Delete))
			r.Put("/me/messages/{id}/answer", h(messages.Answer))
			r.Post("/me/messages/{id}/audio", h(messages.Audio))
			r.Post("/me/messages/{id}/block", h(a.Moderation.Block))
			r.Delete("/me/messages/{id}/block", h(a.Moderation.Unblock))
			r.Post("/me/messages/{id}/report", h(a.Moderation.Report))

			r.Route("/admin", func(r chi.Router) {
				r.Use(admins.Required)
				r.Get("/overview", h(admins.Overview))
				r.Post("/reports/{id}/dismiss", h(admins.Dismiss))
				r.Delete("/reports/{id}/message", h(admins.Remove))
			})
		})
	})
	a.Handler = root
	return a, nil
}

// Finish waits for emails that are still being sent. Call it after the server has stopped.
func (a *App) Finish() { a.accounts.Finish() }

// countVisitor tells people apart by their sign-in, or else by network and browser. The Worker's own calls have no browser.
func (a *App) countVisitor(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if token := account.SessionToken(r); token != "" {
			a.Metrics.Seen("session\x00" + token)
		} else if browser := r.UserAgent(); browser != "" {
			a.Metrics.Seen("visitor\x00" + httpx.ClientNet(r.Context()) + "\x00" + browser)
		}
		next.ServeHTTP(w, r)
	})
}

func recoverer(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		defer func() {
			if p := recover(); p != nil {
				slog.ErrorContext(context.WithoutCancel(r.Context()), "panic", "value", p, "stack", string(debug.Stack()))
				w.WriteHeader(http.StatusInternalServerError)
			}
		}()
		next.ServeHTTP(w, r)
	})
}
