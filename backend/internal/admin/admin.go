// Package admin shows the site's totals and its open reports to the people who run it.
package admin

import (
	"context"
	"errors"
	"net/http"
	"strconv"

	"github.com/go-chi/chi/v5"

	"github.com/tdatIT/dear2027/backend/internal/account"
	"github.com/tdatIT/dear2027/backend/internal/api"
	"github.com/tdatIT/dear2027/backend/internal/httpx"
	"github.com/tdatIT/dear2027/backend/internal/moderation"
	"github.com/tdatIT/dear2027/backend/internal/store"
)

type Service struct {
	Queries    *store.Queries
	Moderation *moderation.Service
}

// Required lets only admins through. Everyone else gets the answer of a page that does not exist.
// It goes behind account.Required and asks the database every time, so taking the right away works at once.
func (s *Service) Required(next http.Handler) http.Handler {
	return httpx.Handler(func(w http.ResponseWriter, r *http.Request) error {
		u, err := s.Queries.GetUser(r.Context(), account.UserID(r.Context()))
		if err != nil {
			return err
		}
		if !u.IsAdmin {
			return httpx.NotFound()
		}
		next.ServeHTTP(w, r)
		return nil
	})
}

// Overview answers GET /admin/overview. It says nothing about who sent a message or who received it.
func (s *Service) Overview(w http.ResponseWriter, r *http.Request) error {
	n, err := s.Queries.CountEverything(r.Context())
	if err != nil {
		return err
	}
	rows, err := s.Queries.ListOpenReports(r.Context())
	if err != nil {
		return err
	}
	out := api.AdminOverview{Users: n.Users, Wishes: n.Wishes, Questions: n.Questions, Reports: make([]api.OpenReport, 0, len(rows))}
	for _, x := range rows {
		out.Reports = append(out.Reports, api.OpenReport{
			Id: x.ID, Reason: api.ReportReason(x.Reason), Note: x.Note, Kind: api.MessageKind(x.Kind), Body: x.Body, ReportedAt: x.CreatedAt.UTC(),
		})
	}
	return httpx.JSON(w, http.StatusOK, out)
}

// Dismiss answers POST /admin/reports/{number}/dismiss.
func (s *Service) Dismiss(w http.ResponseWriter, r *http.Request) error {
	return settle(w, r, s.Moderation.Dismiss)
}

// Remove answers DELETE /admin/reports/{number}/message.
func (s *Service) Remove(w http.ResponseWriter, r *http.Request) error {
	return settle(w, r, s.Moderation.Remove)
}

func settle(w http.ResponseWriter, r *http.Request, work func(context.Context, int64) error) error {
	id, err := strconv.ParseInt(chi.URLParam(r, "number"), 10, 64)
	if err != nil {
		return httpx.NotFound()
	}
	err = work(r.Context(), id)
	if errors.Is(err, moderation.ErrNoReport) {
		return httpx.NotFound()
	}
	if err != nil {
		return err
	}
	w.WriteHeader(http.StatusNoContent)
	return nil
}
