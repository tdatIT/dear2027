package account

import (
	"context"
	"errors"
	"html"
	"log/slog"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/tdatIT/dear2027/backend/internal/api"
	"github.com/tdatIT/dear2027/backend/internal/httpx"
	"github.com/tdatIT/dear2027/backend/internal/mail"
	"github.com/tdatIT/dear2027/backend/internal/ratelimit"
	"github.com/tdatIT/dear2027/backend/internal/security"
	"github.com/tdatIT/dear2027/backend/internal/store"
	"github.com/tdatIT/dear2027/backend/internal/text"
)

const (
	resetLife = 30 * time.Minute // the email and the web app name this time too
	// dailyMails stays under the 100 a day of Resend's free plan. Both days start at midnight UTC.
	dailyMails = 90
)

// ForgotPassword answers POST /auth/password/forgot. The answer and its timing do not depend on whether the
// email belongs to an account: everything about accounts happens afterwards.
func (s *Service) ForgotPassword(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	if s.Mail == nil {
		return httpx.NotFound()
	}
	var in api.ForgotPasswordRequest
	if err := httpx.Decode(w, r, &in); err != nil {
		return err
	}
	in.Email = strings.TrimSpace(in.Email)
	if !text.ValidEmail(in.Email) {
		return httpx.Invalid(map[string]string{"email": "Bạn nhập email đúng dạng nhé, ví dụ ten@example.com."})
	}
	err := s.Limiter.Hit(ctx,
		s.byNet(ctx, "forgot-net", 20, time.Hour),
		ratelimit.Rule{Key: s.key("forgot", strings.ToLower(in.Email)+"\x00"+httpx.ClientNet(ctx)), Limit: 5, Per: time.Hour},
	)
	if err != nil {
		return err
	}
	if err := s.Captcha.Check(ctx, in.CaptchaToken); err != nil {
		return err
	}
	s.sending.Go(func() {
		ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 25*time.Second)
		defer cancel()
		if err := s.sendResetLinks(ctx, in.Email); err != nil {
			slog.ErrorContext(ctx, "password reset email not sent", "error", err)
		}
	})
	w.WriteHeader(http.StatusNoContent)
	return nil
}

// Finish waits for emails that are still being sent.
func (s *Service) Finish() { s.sending.Wait() }

// sendResetLinks sends one email with a link for each account that uses the address, or nothing without one.
func (s *Service) sendResetLinks(ctx context.Context, email string) error {
	users, err := s.Queries.ListResettableByEmail(ctx, email)
	if err != nil || len(users) == 0 {
		return err
	}
	err = s.Limiter.Hit(ctx,
		ratelimit.Rule{Key: s.key("reset-mail", strings.ToLower(email)), Limit: 5, Per: time.Hour},
		ratelimit.Rule{Key: "reset-mails", Limit: dailyMails, Per: 24 * time.Hour},
	)
	if err != nil {
		return err
	}
	var key string
	links := make([]resetLink, 0, len(users))
	for _, u := range users {
		token := security.Token()
		id, err := s.Queries.CreatePasswordReset(ctx, store.CreatePasswordResetParams{
			UserID: u.ID, TokenHash: security.HashToken(token), ExpiresAt: time.Now().Add(resetLife),
		})
		if err != nil {
			return err
		}
		key = "password-reset-" + id
		// Browsers keep the part after # to themselves, so the token reaches no server log on the way.
		links = append(links, resetLink{username: u.Username, url: s.Config.WebURL("/dat-lai-mat-khau#" + token)})
	}
	m := resetMail(links)
	m.To, m.Key = users[0].Email, key
	return s.Mail.Send(ctx, m)
}

type resetLink struct{ username, url string }

// resetMail leaves the display name out: its owner can write anything there.
func resetMail(links []resetLink) mail.Message {
	ask := "Có người vừa yêu cầu đặt lại mật khẩu cho tài khoản Dear2027 dùng email này."
	how := "Link dùng được một lần, trong 30 phút."
	if len(links) > 1 {
		ask = "Có người vừa yêu cầu đặt lại mật khẩu Dear2027. Email này có " + strconv.Itoa(len(links)) + " tài khoản, bạn chọn đúng username cần đặt lại nhé."
		how = "Mỗi link dùng được một lần, trong 30 phút."
	}
	const ignore = "Nếu không phải bạn yêu cầu, bạn bỏ qua mail này nhé. Mật khẩu của bạn vẫn như cũ."
	var plain, rich strings.Builder
	for _, l := range links {
		name, href := html.EscapeString(l.username), html.EscapeString(l.url)
		plain.WriteString("Username: " + l.username + "\nĐặt mật khẩu mới: " + l.url + "\n\n")
		rich.WriteString(`<div style="margin:0 0 20px;padding:16px;background:#fff6dc;border-radius:16px">` +
			`<p style="margin:0 0 12px">Username: <strong>` + name + `</strong></p>` +
			`<p style="margin:0 0 12px"><a href="` + href + `" style="display:inline-block;padding:14px 24px;border-radius:999px;background:#b5121b;color:#ffffff;font-weight:bold;text-decoration:none">Đặt mật khẩu mới</a></p>` +
			`<p style="margin:0;font-size:13px;color:#7a4a4e">Nút không bấm được? Chép link này vào trình duyệt:<br><span style="word-break:break-all">` + href + `</span></p></div>`)
	}
	return mail.Message{
		Subject: "Đặt lại mật khẩu Dear2027",
		Text:    ask + "\n\n" + plain.String() + how + "\n\n" + ignore + "\n",
		HTML: `<!doctype html><html lang="vi"><body style="margin:0;padding:24px 12px;background:#fff6dc;font-family:Arial,sans-serif;color:#3b0a0f">` +
			`<div style="max-width:480px;margin:0 auto;padding:28px 24px;background:#ffffff;border-radius:24px;font-size:16px;line-height:1.5">` +
			`<h1 style="margin:0 0 16px;font-size:22px">Đặt lại mật khẩu</h1>` +
			`<p style="margin:0 0 20px">` + ask + `</p>` + rich.String() +
			`<p style="margin:0 0 12px">` + how + `</p>` +
			`<p style="margin:0">` + ignore + `</p>` +
			`</div></body></html>`,
	}
}

// UseResetLink answers POST /auth/password/reset.
func (s *Service) UseResetLink(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	var in api.ResetPasswordRequest
	if err := httpx.Decode(w, r, &in); err != nil {
		return err
	}
	bad := map[string]string{}
	checkPassword(in.NewPassword, bad, "new_password")
	if len(bad) > 0 {
		return httpx.Invalid(bad)
	}
	if err := s.Limiter.Hit(ctx, s.byNet(ctx, "reset", 30, 15*time.Minute)); err != nil {
		return err
	}
	hash, err := s.Passwords.Hash(ctx, in.NewPassword)
	if err != nil {
		return err
	}
	err = pgx.BeginFunc(ctx, s.Pool, func(tx pgx.Tx) error {
		q := s.Queries.WithTx(tx)
		userID, err := q.UsePasswordReset(ctx, security.HashToken(in.Token))
		if err != nil {
			return err
		}
		return replacePassword(ctx, q, userID, hash, nil)
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return httpx.Fail(http.StatusGone, api.ErrorCodeResetLinkInvalid, "Link này đã dùng rồi hoặc đã hết hạn. Bạn xin link mới nhé.")
	}
	if err != nil {
		return err
	}
	w.WriteHeader(http.StatusNoContent)
	return nil
}
