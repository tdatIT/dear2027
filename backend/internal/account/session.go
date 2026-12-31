package account

import (
	"context"
	"errors"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/tdatIT/dear2027/backend/internal/api"
	"github.com/tdatIT/dear2027/backend/internal/httpx"
	"github.com/tdatIT/dear2027/backend/internal/security"
	"github.com/tdatIT/dear2027/backend/internal/store"
)

const (
	sessionCookie = "dear_session"
	sessionLife   = 30 * 24 * time.Hour
)

type sessionKey struct{}

func sessionFrom(ctx context.Context) store.Session {
	s, _ := ctx.Value(sessionKey{}).(store.Session)
	return s
}

// UserID is the signed-in user. It is only set behind Required.
func UserID(ctx context.Context) string { return sessionFrom(ctx).UserID }

func (s *Service) setSessionCookie(w http.ResponseWriter, token string, maxAge int) {
	http.SetCookie(w, &http.Cookie{
		Name: sessionCookie, Value: token, Path: s.Config.BasePath, MaxAge: maxAge,
		HttpOnly: true, Secure: s.Config.SecureCookies(), SameSite: http.SameSiteLaxMode,
	})
}

func (s *Service) clearSessionCookie(w http.ResponseWriter) { s.setSessionCookie(w, "", -1) }

func (s *Service) openSession(w http.ResponseWriter, r *http.Request, userID string) error {
	// Signing in again replaces the browser's session, so the old one must not live on.
	if old := SessionToken(r); old != "" {
		if err := s.Queries.DeleteSession(r.Context(), security.HashToken(old)); err != nil {
			return err
		}
	}
	token := security.Token()
	err := s.Queries.CreateSession(r.Context(), store.CreateSessionParams{
		TokenHash: security.HashToken(token), UserID: userID, ExpiresAt: time.Now().Add(sessionLife),
	})
	if err != nil {
		return err
	}
	s.setSessionCookie(w, token, int(sessionLife/time.Second))
	return nil
}

// SessionToken is the caller's session cookie, not checked, or nothing.
func SessionToken(r *http.Request) string {
	c, err := r.Cookie(sessionCookie)
	if err != nil {
		return ""
	}
	return c.Value
}

func (s *Service) currentSession(r *http.Request) (store.Session, string, error) {
	token := SessionToken(r)
	if token == "" {
		return store.Session{}, "", pgx.ErrNoRows
	}
	session, err := s.Queries.GetSession(r.Context(), security.HashToken(token))
	return session, token, err
}

// accountHeader names the account that the page shows. Another tab may have signed in as someone else since.
const accountHeader = "X-Dear-Account"

// Required lets only signed-in owners through, and renews a session that is past half its life.
func (s *Service) Required(next http.Handler) http.Handler {
	return httpx.Handler(func(w http.ResponseWriter, r *http.Request) error {
		session, token, err := s.currentSession(r)
		if errors.Is(err, pgx.ErrNoRows) {
			return httpx.Fail(http.StatusUnauthorized, api.ErrorCodeUnauthenticated, "Bạn cần đăng nhập.")
		}
		if err != nil {
			return err
		}
		if shown := r.Header.Get(accountHeader); shown != "" && shown != session.UserID {
			return httpx.Fail(http.StatusUnauthorized, api.ErrorCodeAccountChanged, "Bạn đã đổi tài khoản ở tab khác. Bạn tải lại trang nhé.")
		}
		if time.Until(session.ExpiresAt) < sessionLife/2 {
			err := s.Queries.ExtendSession(r.Context(), store.ExtendSessionParams{TokenHash: session.TokenHash, ExpiresAt: time.Now().Add(sessionLife)})
			if err != nil {
				return err
			}
			s.setSessionCookie(w, token, int(sessionLife/time.Second))
		}
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), sessionKey{}, session)))
		return nil
	})
}

// Logout answers POST /auth/logout.
func (s *Service) Logout(w http.ResponseWriter, r *http.Request) error {
	if c, err := r.Cookie(sessionCookie); err == nil {
		if err := s.Queries.DeleteSession(r.Context(), security.HashToken(c.Value)); err != nil {
			return err
		}
	}
	s.clearSessionCookie(w)
	w.WriteHeader(http.StatusNoContent)
	return nil
}
