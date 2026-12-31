package account

import (
	"cmp"
	"context"
	"encoding/json/v2"
	"errors"
	"log/slog"
	"net/http"
	"sync"
	"time"

	"github.com/coreos/go-oidc/v3/oidc"
	"github.com/jackc/pgx/v5"
	"golang.org/x/oauth2"

	"github.com/tdatIT/dear2027/backend/internal/security"
	"github.com/tdatIT/dear2027/backend/internal/store"
	"github.com/tdatIT/dear2027/backend/internal/text"
)

const (
	flowCookie = "dear_google"
	flowLife   = 10 * time.Minute
)

// Google signs people in with OpenID Connect. It asks for the name only, not the email address.
type Google struct {
	Issuer       string
	ClientID     string
	ClientSecret string
	RedirectURL  string

	mu       sync.Mutex
	provider *oidc.Provider
}

// connect fetches Google's settings on first use, so the server starts even when Google is unreachable.
func (g *Google) connect(ctx context.Context) (*oauth2.Config, *oidc.IDTokenVerifier, error) {
	g.mu.Lock()
	defer g.mu.Unlock()
	if g.provider == nil {
		// The provider keeps this context for later key downloads, so it must outlive the request.
		p, err := oidc.NewProvider(oidc.ClientContext(context.WithoutCancel(ctx), &http.Client{Timeout: 10 * time.Second}), g.Issuer)
		if err != nil {
			return nil, nil, err
		}
		g.provider = p
	}
	return &oauth2.Config{
		ClientID: g.ClientID, ClientSecret: g.ClientSecret, RedirectURL: g.RedirectURL,
		Endpoint: g.provider.Endpoint(), Scopes: []string{oidc.ScopeOpenID, "profile"},
	}, g.provider.Verifier(&oidc.Config{ClientID: g.ClientID}), nil
}

// flow travels in a signed cookie between the two halves of a sign-in.
type flow struct {
	State    string    `json:"state"`
	Nonce    string    `json:"nonce"`
	Verifier string    `json:"verifier"`
	Delete   bool      `json:"delete"`
	Expires  time.Time `json:"expires"`
}

func (s *Service) setFlowCookie(w http.ResponseWriter, value string, maxAge int) {
	http.SetCookie(w, &http.Cookie{
		Name: flowCookie, Value: value, Path: s.Config.APIPath() + "/auth/google", MaxAge: maxAge,
		HttpOnly: true, Secure: s.Config.SecureCookies(), SameSite: http.SameSiteLaxMode,
	})
}

func (s *Service) failGoogle(w http.ResponseWriter, r *http.Request, deleting bool, reason string) {
	page := "/dang-nhap"
	if deleting {
		page = "/cai-dat"
	}
	http.Redirect(w, r, s.Config.WebURL(page+"?loi="+reason), http.StatusFound)
}

// StartGoogle answers GET /auth/google.
func (s *Service) StartGoogle(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	deleting := r.URL.Query().Get("intent") == "delete"
	if s.Google == nil {
		s.failGoogle(w, r, deleting, "google_unavailable")
		return
	}
	if err := s.Limiter.Hit(ctx, s.byNet(ctx, "google", 60, 15*time.Minute)); err != nil {
		s.failGoogle(w, r, deleting, "rate_limited")
		return
	}
	conf, _, err := s.Google.connect(ctx)
	if err != nil {
		slog.ErrorContext(ctx, "google settings", "error", err)
		s.failGoogle(w, r, deleting, "google_failed")
		return
	}
	f := flow{State: security.Token(), Nonce: security.Token(), Verifier: oauth2.GenerateVerifier(), Delete: deleting, Expires: time.Now().Add(flowLife)}
	data, err := json.Marshal(f)
	if err != nil {
		s.failGoogle(w, r, deleting, "google_failed")
		return
	}
	s.setFlowCookie(w, s.Hasher.Sign(string(data)), int(flowLife/time.Second))
	http.Redirect(w, r, conf.AuthCodeURL(f.State, oidc.Nonce(f.Nonce), oauth2.S256ChallengeOption(f.Verifier),
		oauth2.SetAuthURLParam("prompt", "select_account")), http.StatusFound)
}

// GoogleCallback answers GET /auth/google/callback.
func (s *Service) GoogleCallback(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	query := r.URL.Query()
	var f flow
	if c, err := r.Cookie(flowCookie); err == nil {
		if data, ok := s.Hasher.Verify(c.Value); ok {
			_ = json.Unmarshal([]byte(data), &f)
		}
	}
	s.setFlowCookie(w, "", -1)
	if s.Google == nil || f.State == "" || f.State != query.Get("state") || time.Now().After(f.Expires) {
		s.failGoogle(w, r, f.Delete, "google_failed")
		return
	}
	if query.Get("error") != "" {
		s.failGoogle(w, r, f.Delete, "google_cancelled")
		return
	}
	sub, name, err := s.exchange(ctx, query.Get("code"), f)
	if err != nil {
		slog.WarnContext(ctx, "google sign-in", "error", err)
		s.failGoogle(w, r, f.Delete, "google_failed")
		return
	}
	page, err := "", error(nil)
	if f.Delete {
		page, err = s.confirmDelete(r, sub)
	} else {
		page, err = s.enterGoogle(w, r, sub, name)
	}
	if err != nil {
		slog.ErrorContext(ctx, "google sign-in", "error", err)
		s.failGoogle(w, r, f.Delete, "google_failed")
		return
	}
	http.Redirect(w, r, s.Config.WebURL(page), http.StatusFound)
}

func (s *Service) exchange(ctx context.Context, code string, f flow) (sub, name string, err error) {
	conf, verifier, err := s.Google.connect(ctx)
	if err != nil {
		return "", "", err
	}
	ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	token, err := conf.Exchange(ctx, code, oauth2.VerifierOption(f.Verifier))
	if err != nil {
		return "", "", err
	}
	raw, ok := token.Extra("id_token").(string)
	if !ok {
		return "", "", errors.New("no id_token in the answer")
	}
	id, err := verifier.Verify(ctx, raw)
	if err != nil {
		return "", "", err
	}
	if id.Nonce != f.Nonce {
		return "", "", errors.New("nonce does not match")
	}
	var claims struct {
		Name string `json:"name"`
	}
	if err := id.Claims(&claims); err != nil {
		return "", "", err
	}
	return id.Subject, cmp.Or(text.Truncate(text.Line(claims.Name), 24), "Bạn"), nil
}

func (s *Service) confirmDelete(r *http.Request, sub string) (string, error) {
	session, _, err := s.currentSession(r)
	if errors.Is(err, pgx.ErrNoRows) {
		return "/dang-nhap", nil
	}
	if err != nil {
		return "", err
	}
	u, err := s.Queries.GetUser(r.Context(), session.UserID)
	if err != nil {
		return "", err
	}
	if u.GoogleSub == nil || *u.GoogleSub != sub {
		return "/cai-dat?loi=google_mismatch", nil
	}
	return "/cai-dat?google=da-xac-nhan", s.Queries.MarkReauthenticated(r.Context(), session.TokenHash)
}

func (s *Service) enterGoogle(w http.ResponseWriter, r *http.Request, sub, name string) (string, error) {
	ctx := r.Context()
	u, err := s.Queries.GetUserByGoogle(ctx, sub)
	page := "/hop-thu"
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		page = "/dang-ky?google=moi"
		u.ID, err = s.create(ctx, name, "", func(q *store.Queries) (string, error) { return q.CreateGoogleUser(ctx, sub) })
		if violated(err) != "" { // a second tab was faster
			u, err = s.Queries.GetUserByGoogle(ctx, sub)
		}
		if err != nil {
			return "", err
		}
	case err != nil:
		return "", err
	default:
		p, err := s.Queries.GetProfile(ctx, u.ID)
		if err != nil {
			return "", err
		}
		if !p.Onboarded || u.Username == nil {
			page = "/dang-ky?google=tiep"
		}
	}
	return page, s.openSession(w, r, u.ID)
}
