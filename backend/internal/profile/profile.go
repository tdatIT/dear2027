// Package profile handles an owner's profile and the public page others see.
package profile

import (
	"context"
	"errors"
	"net/http"
	"slices"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"github.com/tdatIT/dear2027/backend/internal/account"
	"github.com/tdatIT/dear2027/backend/internal/api"
	"github.com/tdatIT/dear2027/backend/internal/httpx"
	"github.com/tdatIT/dear2027/backend/internal/security"
	"github.com/tdatIT/dear2027/backend/internal/store"
	"github.com/tdatIT/dear2027/backend/internal/text"
)

// PublicReader is all the public page needs to read. A cache can be put in front of Postgres here,
// as long as it forgets a profile the moment a switch or a message changes.
type PublicReader interface {
	GetProfileBySlug(ctx context.Context, slug string) (store.Profile, error)
	ListVisible(ctx context.Context, arg store.ListVisibleParams) ([]store.Inbox, error)
	GetInboxMessage(ctx context.Context, arg store.GetInboxMessageParams) (store.Inbox, error)
}

type Service struct {
	Queries *store.Queries
	Public  PublicReader
	Hasher  security.Hasher
	View    func(store.Profile) api.Profile
	Avatar  func(key *string) *string // the public link of a stored picture
}

var colors = []api.AvatarColor{api.Gold, api.Coral, api.Jade, api.Red}

// Update answers PATCH /me/profile.
func (s *Service) Update(w http.ResponseWriter, r *http.Request) error {
	var in api.ProfileUpdate
	if err := httpx.Decode(w, r, &in); err != nil {
		return err
	}
	bad := map[string]string{}
	arg := store.UpdateProfileParams{
		UserID: account.UserID(r.Context()), WishesPublic: in.WishesPublic, QuestionsPublic: in.QuestionsPublic,
		Finish: in.Onboarded != nil && *in.Onboarded,
	}
	if in.DisplayName != nil {
		name := text.Line(*in.DisplayName)
		if n := text.Len(name); n < 1 || n > 24 {
			bad["display_name"] = "Tên dài từ 1 đến 24 ký tự."
		}
		arg.DisplayName = &name
	}
	if in.Greeting != nil {
		greeting := text.Line(*in.Greeting)
		if text.Len(greeting) > 90 {
			bad["greeting"] = "Phần giới thiệu dài tối đa 90 ký tự."
		}
		arg.Greeting = &greeting
	}
	if in.AvatarColor != nil {
		if !slices.Contains(colors, *in.AvatarColor) {
			bad["avatar_color"] = "Màu này không có trong danh sách."
		}
		arg.AvatarColor = new(string(*in.AvatarColor))
	}
	if len(bad) > 0 {
		return httpx.Invalid(bad)
	}
	for try := 0; ; try++ {
		if arg.DisplayName != nil {
			arg.NewSlug = new(account.NewSlug(*arg.DisplayName))
		}
		p, err := s.Queries.UpdateProfile(r.Context(), arg)
		if pg, ok := errors.AsType[*pgconn.PgError](err); ok && pg.ConstraintName == account.SlugConstraint && try < 5 {
			continue
		}
		if err != nil {
			return err
		}
		return httpx.JSON(w, http.StatusOK, s.View(p))
	}
}

func (s *Service) find(r *http.Request) (store.Profile, error) {
	p, err := s.Public.GetProfileBySlug(r.Context(), strings.ToLower(chi.URLParam(r, "slug")))
	if errors.Is(err, pgx.ErrNoRows) {
		err = httpx.NotFound()
	}
	return p, err
}

// Get answers GET /profiles/{slug}.
func (s *Service) Get(w http.ResponseWriter, r *http.Request) error {
	p, err := s.find(r)
	if err != nil {
		return err
	}
	return httpx.JSON(w, http.StatusOK, api.PublicProfile{
		Slug: p.Slug, DisplayName: p.DisplayName, Greeting: p.Greeting, AvatarColor: api.AvatarColor(p.AvatarColor),
		WishesPublic: p.WishesPublic, QuestionsPublic: p.QuestionsPublic, AvatarUrl: s.Avatar(p.AvatarKey),
	})
}

// Messages answers GET /profiles/{slug}/messages.
func (s *Service) Messages(w http.ResponseWriter, r *http.Request) error {
	page, err := httpx.ParsePage(r)
	if err != nil {
		return err
	}
	kind := r.URL.Query().Get("kind")
	if kind != string(api.Wish) && kind != string(api.Question) {
		return httpx.Invalid(map[string]string{"kind": "Chọn wish hoặc question."})
	}
	p, err := s.find(r)
	if err != nil {
		return err
	}
	arg := store.ListVisibleParams{ProfileID: p.UserID, Kind: kind, PageSize: int32(page.Limit + 1)}
	if page.Cursor != "" {
		// A message that is no longer visible is not a valid cursor: accepting it would tell a visitor it exists.
		id, err := s.Hasher.ShowID(page.Cursor)
		if err != nil {
			return httpx.InvalidCursor()
		}
		last, err := s.Public.GetInboxMessage(r.Context(), store.GetInboxMessageParams{ID: id, ProfileID: p.UserID})
		if errors.Is(err, pgx.ErrNoRows) || err == nil && !last.Visible {
			return httpx.InvalidCursor()
		}
		if err != nil {
			return err
		}
		arg.BeforeID, arg.BeforeTime = &last.ID, &last.CreatedAt
	}
	rows, err := s.Public.ListVisible(r.Context(), arg)
	if err != nil {
		return err
	}
	out := api.PublicMessagePage{Items: []api.PublicMessage{}}
	more := false
	if len(rows) > page.Limit {
		rows, more = rows[:page.Limit], true
	}
	for _, m := range rows {
		id, err := s.Hasher.HideID(m.ID)
		if err != nil {
			return err
		}
		out.Items = append(out.Items, api.PublicMessage{
			Id: id, Kind: api.MessageKind(m.Kind), Body: m.Body, Anonymous: m.Anonymous, SenderName: m.SenderName, Answer: m.Answer,
		})
	}
	if more {
		out.NextCursor = &out.Items[len(out.Items)-1].Id
	}
	return httpx.JSON(w, http.StatusOK, out)
}
