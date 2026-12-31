// Package account handles registration, sign-in, recovery, sessions and account deletion.
package account

import (
	"context"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/tdatIT/dear2027/backend/internal/api"
	"github.com/tdatIT/dear2027/backend/internal/captcha"
	"github.com/tdatIT/dear2027/backend/internal/config"
	"github.com/tdatIT/dear2027/backend/internal/httpx"
	"github.com/tdatIT/dear2027/backend/internal/ratelimit"
	"github.com/tdatIT/dear2027/backend/internal/security"
	"github.com/tdatIT/dear2027/backend/internal/store"
	"github.com/tdatIT/dear2027/backend/internal/text"
)

// SlugConstraint is violated when a new link's random tail is already in use.
const SlugConstraint = "profiles_slug_key"

type Service struct {
	Config    config.Config
	Pool      *pgxpool.Pool
	Queries   *store.Queries
	Limiter   *ratelimit.Limiter
	Captcha   *captcha.Turnstile
	Passwords *security.Passwords
	Hasher    security.Hasher
	Google    *Google // nil when not configured
}

// NewSlug makes a link such as minh-anh-7k2f.
func NewSlug(name string) string {
	return strings.TrimRight(text.Truncate(text.Slug(name), 24), "-") + "-" + strings.ToLower(security.RandomText(4))
}

// View is a profile as its owner sees it.
func (s *Service) View(p store.Profile) api.Profile {
	return api.Profile{
		Slug: p.Slug, Url: s.Config.WebURL("/u/" + p.Slug), DisplayName: p.DisplayName, Greeting: p.Greeting,
		AvatarColor: api.AvatarColor(p.AvatarColor), WishesPublic: p.WishesPublic, QuestionsPublic: p.QuestionsPublic,
		Onboarded: p.Onboarded,
	}
}

func (s *Service) me(ctx context.Context, userID string) (api.Me, error) {
	u, err := s.Queries.GetUser(ctx, userID)
	if err != nil {
		return api.Me{}, err
	}
	p, err := s.Queries.GetProfile(ctx, userID)
	if err != nil {
		return api.Me{}, err
	}
	me := api.Me{Login: api.MeLoginUsername, Username: u.Username, Profile: s.View(p)}
	if u.GoogleSub != nil {
		me.Login = api.MeLoginGoogle
	}
	return me, nil
}

// create adds a user and its profile together, trying another link when the random tail is taken.
func (s *Service) create(ctx context.Context, name string, insert func(*store.Queries) (string, error)) (string, error) {
	for try := 0; ; try++ {
		var id string
		err := pgx.BeginFunc(ctx, s.Pool, func(tx pgx.Tx) (err error) {
			q := s.Queries.WithTx(tx)
			if id, err = insert(q); err != nil {
				return err
			}
			return q.CreateProfile(ctx, store.CreateProfileParams{UserID: id, Slug: NewSlug(name), DisplayName: name})
		})
		if violated(err) == SlugConstraint && try < 5 {
			continue
		}
		return id, err
	}
}

// violated names the unique constraint behind an error, or returns nothing.
func violated(err error) string {
	if pg, ok := errors.AsType[*pgconn.PgError](err); ok && pg.Code == "23505" {
		return pg.ConstraintName
	}
	return ""
}

func checkPassword(password string, bad map[string]string, field string) {
	if n := text.Len(password); n < 8 || n > 128 {
		bad[field] = "Mật khẩu dài từ 8 đến 128 ký tự."
	}
}

const usernameRule = "Username dài 3 đến 49 ký tự, chỉ gồm chữ thường không dấu, số, dấu chấm và gạch dưới."

// Availability answers GET /auth/username-availability.
func (s *Service) Availability(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	name := r.URL.Query().Get("username")
	if !text.ValidUsername(name) {
		return httpx.Invalid(map[string]string{"username": usernameRule})
	}
	if err := s.Limiter.Hit(ctx, s.byNet(ctx, "username", 60, 10*time.Minute)); err != nil {
		return err
	}
	taken, err := s.Queries.UsernameExists(ctx, name)
	if err != nil {
		return err
	}
	out := api.UsernameAvailability{Available: !taken}
	if taken {
		if out.Suggestion, err = s.suggest(ctx, name); err != nil {
			return err
		}
	}
	return httpx.JSON(w, http.StatusOK, out)
}

func (s *Service) suggest(ctx context.Context, name string) (*string, error) {
	base := name[:min(len(name), 41)]
	for i := range 5 {
		try := base + "2027"
		if i > 0 {
			try += "." + strconv.Itoa(i+1)
		}
		if i == 4 {
			try = base + "." + strings.ToLower(security.RandomText(4))
		}
		taken, err := s.Queries.UsernameExists(ctx, try)
		if err != nil || !taken {
			return &try, err
		}
	}
	return nil, nil
}

// Register answers POST /auth/register.
func (s *Service) Register(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	var in api.RegisterRequest
	if err := httpx.Decode(w, r, &in); err != nil {
		return err
	}
	bad := map[string]string{}
	if !text.ValidUsername(in.Username) {
		bad["username"] = usernameRule
	}
	checkPassword(in.Password, bad, "password")
	name := text.Line(in.DisplayName)
	if n := text.Len(name); n < 1 || n > 24 {
		bad["display_name"] = "Tên dài từ 1 đến 24 ký tự."
	}
	if len(bad) > 0 {
		return httpx.Invalid(bad)
	}
	if err := s.Limiter.Hit(ctx, s.byNet(ctx, "register", 20, time.Hour)); err != nil {
		return err
	}
	if err := s.Captcha.Check(ctx, in.CaptchaToken); err != nil {
		return err
	}
	hash, err := s.Passwords.Hash(ctx, in.Password)
	if err != nil {
		return err
	}
	code := security.RecoveryCode()
	id, err := s.create(ctx, name, func(q *store.Queries) (string, error) {
		return q.CreateUsernameUser(ctx, store.CreateUsernameUserParams{Username: in.Username, PasswordHash: hash, RecoveryHash: s.Hasher.Recovery(code)})
	})
	if violated(err) != "" {
		return httpx.Fail(http.StatusConflict, api.ErrorCodeUsernameTaken, "Username này đã có người dùng.")
	}
	if err != nil {
		return err
	}
	return s.enter(w, r, id, http.StatusCreated, code)
}

// enter opens a session and answers with the account, plus the recovery code when there is a new one.
func (s *Service) enter(w http.ResponseWriter, r *http.Request, userID string, status int, code string) error {
	me, err := s.me(r.Context(), userID)
	if err != nil {
		return err
	}
	if err := s.openSession(w, r, userID); err != nil {
		return err
	}
	if code == "" {
		return httpx.JSON(w, status, me)
	}
	return httpx.JSON(w, status, api.AccountWithRecoveryCode{Me: me, RecoveryCode: code})
}

// guess counts one try at a password or recovery code. The per-person key is cleared after a success.
func (s *Service) guess(ctx context.Context, what, username string) (clear func() error, err error) {
	own := s.key(what, username+"\x00"+httpx.ClientNet(ctx))
	err = s.Limiter.Hit(ctx,
		ratelimit.Rule{Key: own, Limit: 5, Per: 15 * time.Minute},
		s.byNet(ctx, what+"-net", 60, 15*time.Minute),
		ratelimit.Rule{Key: s.key(what+"-user", username), Limit: 100, Per: time.Hour},
	)
	return func() error { return s.Limiter.Clear(ctx, own) }, err
}

// Login answers POST /auth/login.
func (s *Service) Login(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	var in api.LoginRequest
	if err := httpx.Decode(w, r, &in); err != nil {
		return err
	}
	in.Username = strings.ToLower(strings.TrimSpace(in.Username))
	clear, err := s.guess(ctx, "login", in.Username)
	if err != nil {
		return err
	}
	u, err := s.Queries.GetUserByUsername(ctx, in.Username)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return err
	}
	if ok, err := s.checkPassword(ctx, u, in.Password); err != nil {
		return err
	} else if !ok {
		return httpx.Fail(http.StatusUnauthorized, api.ErrorCodeInvalidCredentials, "Username hoặc mật khẩu chưa đúng.")
	}
	if err := clear(); err != nil {
		return err
	}
	return s.enter(w, r, u.ID, http.StatusOK, "")
}

// checkPassword takes the same time whether or not the user exists.
func (s *Service) checkPassword(ctx context.Context, u store.User, password string) (bool, error) {
	hash := ""
	if u.PasswordHash != nil && text.Len(password) <= 128 {
		hash = *u.PasswordHash
	}
	return s.Passwords.Check(ctx, password, hash)
}

// Reset answers POST /auth/reset.
func (s *Service) Reset(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	var in api.ResetRequest
	if err := httpx.Decode(w, r, &in); err != nil {
		return err
	}
	bad := map[string]string{}
	checkPassword(in.NewPassword, bad, "new_password")
	if len(bad) > 0 {
		return httpx.Invalid(bad)
	}
	in.Username = strings.ToLower(strings.TrimSpace(in.Username))
	clear, err := s.guess(ctx, "reset", in.Username)
	if err != nil {
		return err
	}
	if err := s.Captcha.Check(ctx, in.CaptchaToken); err != nil {
		return err
	}
	// Hashing first keeps the answer equally slow for an unknown username.
	hash, err := s.Passwords.Hash(ctx, in.NewPassword)
	if err != nil {
		return err
	}
	u, err := s.Queries.GetUserByUsername(ctx, in.Username)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return err
	}
	code := security.RecoveryCode()
	changed := false
	if u.ID != "" {
		err = pgx.BeginFunc(ctx, s.Pool, func(tx pgx.Tx) error {
			q := s.Queries.WithTx(tx)
			n, err := q.ReplaceCredentials(ctx, store.ReplaceCredentialsParams{
				ID: u.ID, PasswordHash: hash, OldRecoveryHash: s.Hasher.Recovery(in.RecoveryCode), NewRecoveryHash: s.Hasher.Recovery(code),
			})
			if err != nil || n == 0 {
				return err
			}
			changed = true
			return q.DeleteUserSessions(ctx, u.ID)
		})
		if err != nil {
			return err
		}
	}
	if !changed {
		return httpx.Fail(http.StatusUnauthorized, api.ErrorCodeInvalidRecovery, "Username hoặc mã khôi phục chưa đúng.")
	}
	if err := clear(); err != nil {
		return err
	}
	return s.enter(w, r, u.ID, http.StatusOK, code)
}

// Me answers GET /me.
func (s *Service) Me(w http.ResponseWriter, r *http.Request) error {
	me, err := s.me(r.Context(), UserID(r.Context()))
	if err != nil {
		return err
	}
	return httpx.JSON(w, http.StatusOK, me)
}

// Delete answers DELETE /me. The database removes everything that belongs to the user.
func (s *Service) Delete(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	var in api.DeleteAccountRequest
	if err := httpx.Decode(w, r, &in); err != nil {
		return err
	}
	session := sessionFrom(ctx)
	u, err := s.Queries.GetUser(ctx, session.UserID)
	if err != nil {
		return err
	}
	if u.GoogleSub != nil {
		if session.ReauthAt == nil || time.Since(*session.ReauthAt) > 10*time.Minute {
			return httpx.Fail(http.StatusForbidden, api.ErrorCodeReauthRequired, "Bạn xác nhận lại qua Google trước khi xóa nhé.")
		}
	} else {
		clear, err := s.guess(ctx, "delete", *u.Username)
		if err != nil {
			return err
		}
		password := ""
		if in.Password != nil {
			password = *in.Password
		}
		if ok, err := s.checkPassword(ctx, u, password); err != nil {
			return err
		} else if !ok {
			return httpx.Fail(http.StatusUnauthorized, api.ErrorCodeInvalidCredentials, "Mật khẩu chưa đúng.")
		}
		if err := clear(); err != nil {
			return err
		}
	}
	if err := s.Queries.DeleteUser(ctx, u.ID); err != nil {
		return err
	}
	s.clearSessionCookie(w)
	w.WriteHeader(http.StatusNoContent)
	return nil
}

// key hides who a counter is about.
func (s *Service) key(what, value string) string { return ratelimit.Key(s.Hasher, what, value) }

func (s *Service) byNet(ctx context.Context, what string, limit int, per time.Duration) ratelimit.Rule {
	return ratelimit.Rule{Key: s.key(what, httpx.ClientNet(ctx)), Limit: limit, Per: per}
}
