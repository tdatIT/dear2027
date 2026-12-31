// Package moderation handles blocks, reports and the clean-up of data that must not be kept.
package moderation

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"slices"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/tdatIT/dear2027/backend/internal/account"
	"github.com/tdatIT/dear2027/backend/internal/api"
	"github.com/tdatIT/dear2027/backend/internal/httpx"
	"github.com/tdatIT/dear2027/backend/internal/message"
	"github.com/tdatIT/dear2027/backend/internal/store"
	"github.com/tdatIT/dear2027/backend/internal/text"
)

type Service struct {
	Pool    *pgxpool.Pool
	Queries *store.Queries
	Avatars Files // nil when pictures are not configured
}

// Block answers POST /me/messages/{id}/block.
func (s *Service) Block(w http.ResponseWriter, r *http.Request) error {
	id, err := message.ID(r)
	if err != nil {
		return err
	}
	n, err := s.Queries.BlockFromMessage(r.Context(), store.BlockFromMessageParams{ID: id, ProfileID: account.UserID(r.Context())})
	if err != nil {
		return err
	}
	if n == 0 {
		m, err := message.Find(r.Context(), s.Queries, id)
		if err != nil {
			return err
		}
		if !m.Blocked {
			return httpx.Fail(http.StatusConflict, api.ErrorCodeSenderUnknown, "Tin này đã quá 30 ngày nên không chặn được người gửi nữa.")
		}
	}
	return message.Reply(w, r, s.Queries, id)
}

// Unblock answers DELETE /me/messages/{id}/block.
func (s *Service) Unblock(w http.ResponseWriter, r *http.Request) error {
	id, err := message.ID(r)
	if err != nil {
		return err
	}
	if err := s.Queries.UnblockFromMessage(r.Context(), store.UnblockFromMessageParams{ID: id, ProfileID: account.UserID(r.Context())}); err != nil {
		return err
	}
	return message.Reply(w, r, s.Queries, id)
}

var reasons = []api.ReportReason{api.Harassment, api.Threat, api.Sexual, api.Spam, api.Other}

// Report answers POST /me/messages/{id}/report.
func (s *Service) Report(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	id, err := message.ID(r)
	if err != nil {
		return err
	}
	var in api.ReportRequest
	if err := httpx.Decode(w, r, &in); err != nil {
		return err
	}
	bad := map[string]string{}
	if !slices.Contains(reasons, in.Reason) {
		bad["reason"] = "Bạn chọn một lý do nhé."
	}
	note := ""
	if in.Note != nil {
		note = text.Block(*in.Note)
	}
	if text.Len(note) > 280 {
		bad["note"] = "Ghi chú dài tối đa 280 ký tự."
	}
	if len(bad) > 0 {
		return httpx.Invalid(bad)
	}
	err = pgx.BeginFunc(ctx, s.Pool, func(tx pgx.Tx) error {
		q := s.Queries.WithTx(tx)
		n, err := q.MarkReported(ctx, store.MarkReportedParams{ID: id, ProfileID: account.UserID(ctx)})
		if err != nil {
			return err
		}
		if n == 0 {
			return httpx.NotFound()
		}
		return q.SaveReport(ctx, store.SaveReportParams{MessageID: id, Reason: string(in.Reason), Note: note})
	})
	if err != nil {
		return err
	}
	return message.Reply(w, r, s.Queries, id)
}

// ErrNoReport means that the report is gone or was dealt with before.
var ErrNoReport = errors.New("no open report with that id")

// Dismiss closes a report that was not justified. The message stays private until its owner shows it again.
func (s *Service) Dismiss(ctx context.Context, reportID string) error {
	return pgx.BeginFunc(ctx, s.Pool, func(tx pgx.Tx) error {
		q := s.Queries.WithTx(tx)
		id, err := q.DismissReport(ctx, reportID)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNoReport
		}
		if err != nil {
			return err
		}
		return q.RestoreMessage(ctx, id)
	})
}

// Remove deletes the reported message itself.
func (s *Service) Remove(ctx context.Context, reportID string) error {
	n, err := s.Queries.DeleteReportedMessage(ctx, reportID)
	if err == nil && n == 0 {
		err = ErrNoReport
	}
	return err
}

// Files removes stored audio or pictures.
type Files interface {
	Remove(ctx context.Context, key string) error
}

// Clean erases what has passed its keeping time. files is nil when audio is not configured.
func (s *Service) Clean(ctx context.Context, files Files) error {
	_, err1 := s.Queries.EraseSenderIDs(ctx)
	_, err2 := s.Queries.PurgeBlocks(ctx)
	_, err3 := s.Queries.PurgeStaleAudio(ctx)
	errs := []error{err1, err2, err3, s.Queries.PurgeSessions(ctx), s.Queries.PurgePasswordResets(ctx), s.Queries.PurgeRateLimits(ctx)}
	errs = append(errs,
		empty(ctx, files, s.Queries.ListAudioDeletions, s.Queries.FinishAudioDeletion),
		empty(ctx, s.Avatars, s.Queries.ListAvatarDeletions, s.Queries.FinishAvatarDeletion),
	)
	return errors.Join(errs...)
}

// empty works through one queue of files to remove.
func empty(ctx context.Context, files Files, list func(context.Context) ([]string, error), finish func(context.Context, string) error) error {
	if files == nil {
		return nil
	}
	keys, err := list(ctx)
	if err != nil {
		return err
	}
	for _, key := range keys {
		if err := files.Remove(ctx, key); err != nil {
			return err // storage is probably down; the rest waits for the next round
		}
		if err := finish(ctx, key); err != nil {
			return err
		}
	}
	return nil
}

// CleanForever runs Clean now and then every ten minutes until the context ends.
func (s *Service) CleanForever(ctx context.Context, files Files) {
	for {
		round, cancel := context.WithTimeout(ctx, 5*time.Minute)
		if err := s.Clean(round, files); err != nil && ctx.Err() == nil {
			slog.Error("clean-up", "error", err)
		}
		cancel()
		select {
		case <-ctx.Done():
			return
		case <-time.After(10 * time.Minute):
		}
	}
}
