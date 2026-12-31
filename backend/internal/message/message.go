// Package message handles sending, the inbox, answers and spoken questions.
package message

import (
	"context"
	"encoding/base64"
	"errors"
	"net/http"
	"strings"
	"time"
	"uuid"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"

	"github.com/tdatIT/dear2027/backend/internal/account"
	"github.com/tdatIT/dear2027/backend/internal/api"
	"github.com/tdatIT/dear2027/backend/internal/captcha"
	"github.com/tdatIT/dear2027/backend/internal/config"
	"github.com/tdatIT/dear2027/backend/internal/httpx"
	"github.com/tdatIT/dear2027/backend/internal/ratelimit"
	"github.com/tdatIT/dear2027/backend/internal/security"
	"github.com/tdatIT/dear2027/backend/internal/speech"
	"github.com/tdatIT/dear2027/backend/internal/store"
	"github.com/tdatIT/dear2027/backend/internal/text"
)

const (
	senderCookie = "dear_sender"
	senderLife   = 30 * 24 * time.Hour
)

type Service struct {
	Config  config.Config
	Queries *store.Queries
	Limiter *ratelimit.Limiter
	Captcha *captcha.Turnstile
	Hasher  security.Hasher
	Speech  *speech.Service // nil when not configured
}

// View is a message as the owner sees it.
func View(m store.Inbox) api.InboxMessage {
	return api.InboxMessage{
		Id: m.ID, Kind: api.MessageKind(m.Kind), Body: m.Body, Anonymous: m.Anonymous, SenderName: m.SenderName,
		IsPublic: m.IsPublic, Visible: m.Visible, Reported: m.Reported, Blocked: m.Blocked, Answer: m.Answer, CreatedAt: m.CreatedAt.UTC(),
	}
}

// ID reads the message id from the path. A malformed id is simply not found.
func ID(r *http.Request) (string, error) {
	id := chi.URLParam(r, "id")
	if _, err := uuid.Parse(id); err != nil {
		return "", httpx.NotFound()
	}
	return id, nil
}

// Find loads one message of the signed-in owner.
func Find(ctx context.Context, q *store.Queries, id string) (store.Inbox, error) {
	m, err := q.GetInboxMessage(ctx, store.GetInboxMessageParams{ID: id, ProfileID: account.UserID(ctx)})
	if errors.Is(err, pgx.ErrNoRows) {
		err = httpx.NotFound()
	}
	return m, err
}

// Reply answers with the message as it is now.
func Reply(w http.ResponseWriter, r *http.Request, q *store.Queries, id string) error {
	m, err := Find(r.Context(), q, id)
	if err != nil {
		return err
	}
	return httpx.JSON(w, http.StatusOK, View(m))
}

// sender returns the visitor's random cookie value, making one when there is none.
func (s *Service) sender(w http.ResponseWriter, r *http.Request) string {
	if c, err := r.Cookie(senderCookie); err == nil {
		if b, err := base64.RawURLEncoding.DecodeString(c.Value); err == nil && len(b) == 32 {
			return c.Value
		}
	}
	token := security.Token()
	http.SetCookie(w, &http.Cookie{
		Name: senderCookie, Value: token, Path: s.Config.BasePath, MaxAge: int(senderLife / time.Second),
		HttpOnly: true, Secure: s.Config.SecureCookies(), SameSite: http.SameSiteLaxMode,
	})
	return token
}

// Send answers POST /profiles/{slug}/messages.
func (s *Service) Send(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	var in api.SendMessageRequest
	if err := httpx.Decode(w, r, &in); err != nil {
		return err
	}
	bad := map[string]string{}
	if in.Kind != api.Wish && in.Kind != api.Question {
		bad["kind"] = "Chọn wish hoặc question."
	}
	body := text.Block(in.Body)
	if n := text.Len(body); n < 1 || n > 280 {
		bad["body"] = "Nội dung dài từ 1 đến 280 ký tự."
	}
	var name *string
	if !in.Anonymous {
		if in.SenderName != nil {
			name = new(text.Line(*in.SenderName))
		}
		if name == nil || *name == "" || text.Len(*name) > 24 {
			bad["sender_name"] = "Tên dài từ 1 đến 24 ký tự."
		}
	}
	if len(bad) > 0 {
		return httpx.Invalid(bad)
	}
	p, err := s.Queries.GetProfileBySlug(ctx, strings.ToLower(chi.URLParam(r, "slug")))
	if errors.Is(err, pgx.ErrNoRows) {
		return httpx.NotFound()
	}
	if err != nil {
		return err
	}
	network := httpx.ClientNet(ctx)
	token := s.sender(w, r)
	err = s.Limiter.Hit(ctx,
		ratelimit.Rule{Key: ratelimit.Key(s.Hasher, "send", token), Limit: 20, Per: time.Hour},
		ratelimit.Rule{Key: ratelimit.Key(s.Hasher, "send-net-profile", network+"\x00"+p.UserID), Limit: 30, Per: time.Hour},
		ratelimit.Rule{Key: ratelimit.Key(s.Hasher, "send-net", network), Limit: 120, Per: time.Hour},
	)
	if err != nil {
		return err
	}
	if err := s.Captcha.Check(ctx, in.CaptchaToken); err != nil {
		return err
	}
	key, net := s.Hasher.Sum("sender", token), s.Hasher.Sum("network", network)
	blocked, err := s.Queries.IsBlocked(ctx, store.IsBlockedParams{ProfileID: p.UserID, SenderKey: key, SenderNet: net})
	if err != nil {
		return err
	}
	if blocked {
		return httpx.Fail(http.StatusForbidden, api.ErrorCodeSenderBlocked, "Bạn không gửi được cho người này.")
	}
	err = s.Queries.CreateMessage(ctx, store.CreateMessageParams{
		ProfileID: p.UserID, Kind: string(in.Kind), Body: body, Anonymous: in.Anonymous, SenderName: name, SenderKey: key, SenderNet: net,
	})
	if err != nil {
		return err
	}
	w.WriteHeader(http.StatusNoContent)
	return nil
}

// List answers GET /me/messages.
func (s *Service) List(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	page, err := httpx.ParsePage(r)
	if err != nil {
		return err
	}
	arg := store.ListInboxParams{ProfileID: account.UserID(ctx), PageSize: int32(page.Limit + 1)}
	if kind := r.URL.Query().Get("kind"); kind != "" {
		if kind != string(api.Wish) && kind != string(api.Question) {
			return httpx.Invalid(map[string]string{"kind": "Chọn wish hoặc question."})
		}
		arg.Kind = &kind
	}
	if page.Cursor != "" {
		last, err := s.Queries.GetInboxMessage(ctx, store.GetInboxMessageParams{ID: page.Cursor, ProfileID: arg.ProfileID})
		if errors.Is(err, pgx.ErrNoRows) {
			return httpx.InvalidCursor()
		}
		if err != nil {
			return err
		}
		arg.BeforeID, arg.BeforeTime = &last.ID, &last.CreatedAt
	}
	rows, err := s.Queries.ListInbox(ctx, arg)
	if err != nil {
		return err
	}
	counts, err := s.Queries.CountInbox(ctx, arg.ProfileID)
	if err != nil {
		return err
	}
	out := api.InboxPage{Items: []api.InboxMessage{}}
	out.Counts.Wishes, out.Counts.Questions = int(counts.Wishes), int(counts.Questions)
	if len(rows) > page.Limit {
		rows = rows[:page.Limit]
		out.NextCursor = &rows[len(rows)-1].ID
	}
	for _, m := range rows {
		out.Items = append(out.Items, View(m))
	}
	return httpx.JSON(w, http.StatusOK, out)
}

// SetPublic answers PATCH /me/messages/{id}.
func (s *Service) SetPublic(w http.ResponseWriter, r *http.Request) error {
	id, err := ID(r)
	if err != nil {
		return err
	}
	var in struct {
		IsPublic *bool `json:"is_public"`
	}
	if err := httpx.Decode(w, r, &in); err != nil {
		return err
	}
	if in.IsPublic == nil {
		return httpx.Invalid(map[string]string{"is_public": "Thiếu lựa chọn công khai."})
	}
	n, err := s.Queries.SetMessagePublic(r.Context(), store.SetMessagePublicParams{ID: id, ProfileID: account.UserID(r.Context()), IsPublic: *in.IsPublic})
	if err != nil {
		return err
	}
	if n == 0 {
		if _, err := Find(r.Context(), s.Queries, id); err != nil {
			return err
		}
		return httpx.Fail(http.StatusConflict, api.ErrorCodeMessageReported, "Tin đã báo cáo thì không công khai được.")
	}
	return Reply(w, r, s.Queries, id)
}

// Delete answers DELETE /me/messages/{id}.
func (s *Service) Delete(w http.ResponseWriter, r *http.Request) error {
	id, err := ID(r)
	if err != nil {
		return err
	}
	n, err := s.Queries.DeleteMessage(r.Context(), store.DeleteMessageParams{ID: id, ProfileID: account.UserID(r.Context())})
	if err != nil {
		return err
	}
	if n == 0 {
		return httpx.NotFound()
	}
	w.WriteHeader(http.StatusNoContent)
	return nil
}

// Answer answers PUT /me/messages/{id}/answer.
func (s *Service) Answer(w http.ResponseWriter, r *http.Request) error {
	id, err := ID(r)
	if err != nil {
		return err
	}
	var in api.AnswerRequest
	if err := httpx.Decode(w, r, &in); err != nil {
		return err
	}
	answer := text.Line(in.Answer)
	if n := text.Len(answer); n < 1 || n > 90 {
		return httpx.Invalid(map[string]string{"answer": "Câu trả lời dài từ 1 đến 90 ký tự."})
	}
	n, err := s.Queries.SaveAnswer(r.Context(), store.SaveAnswerParams{ID: id, ProfileID: account.UserID(r.Context()), Body: answer})
	if err != nil {
		return err
	}
	if n == 0 {
		if _, err := Find(r.Context(), s.Queries, id); err != nil {
			return err
		}
		return notAQuestion()
	}
	return Reply(w, r, s.Queries, id)
}

func notAQuestion() error {
	return httpx.Fail(http.StatusConflict, api.ErrorCodeNotAQuestion, "Chỉ dùng được với câu hỏi.")
}

// Audio answers POST /me/messages/{id}/audio.
func (s *Service) Audio(w http.ResponseWriter, r *http.Request) error {
	id, err := ID(r)
	if err != nil {
		return err
	}
	m, err := Find(r.Context(), s.Queries, id)
	if err != nil {
		return err
	}
	if m.Kind != string(api.Question) {
		return notAQuestion()
	}
	if s.Speech == nil {
		return speech.Unavailable()
	}
	audio, err := s.Speech.Question(r.Context(), m.ProfileID, m.ID, m.Body)
	if err != nil {
		return err
	}
	return httpx.JSON(w, http.StatusOK, audio)
}
