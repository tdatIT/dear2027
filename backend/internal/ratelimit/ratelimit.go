// Package ratelimit counts events per time window in Postgres.
package ratelimit

import (
	"context"
	"encoding/hex"
	"net/http"
	"time"

	"github.com/tdatIT/dear2027/backend/internal/api"
	"github.com/tdatIT/dear2027/backend/internal/httpx"
	"github.com/tdatIT/dear2027/backend/internal/security"
	"github.com/tdatIT/dear2027/backend/internal/store"
)

type Rule struct {
	Key   string
	Limit int
	Per   time.Duration
}

type Limiter struct{ q *store.Queries }

func New(q *store.Queries) *Limiter { return &Limiter{q: q} }

// Hit counts one event against every rule and fails when any of them is over its limit.
func (l *Limiter) Hit(ctx context.Context, rules ...Rule) error {
	for _, r := range rules {
		start := time.Now().UTC().Truncate(r.Per)
		end := start.Add(r.Per)
		n, err := l.q.HitRateLimit(ctx, store.HitRateLimitParams{Key: r.Key, WindowStart: start, ExpiresAt: end})
		if err != nil {
			return err
		}
		if int(n) > r.Limit {
			return &httpx.Error{
				Status: http.StatusTooManyRequests, Code: api.ErrorCodeRateLimited,
				Message: "Bạn thử hơi nhiều lần rồi, đợi một chút nhé.", RetryAfter: time.Until(end),
			}
		}
	}
	return nil
}

func (l *Limiter) Clear(ctx context.Context, key string) error { return l.q.ClearRateLimit(ctx, key) }

// Reserve takes an amount out of this calendar month's quota and reports whether it still fitted.
func (l *Limiter) Reserve(ctx context.Context, key string, amount, limit int) (bool, error) {
	now := time.Now().UTC()
	start := time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, time.UTC)
	n, err := l.q.ReserveQuota(ctx, store.ReserveQuotaParams{
		Key: key, WindowStart: start, ExpiresAt: start.AddDate(0, 2, 0), Amount: int32(amount), MaxTotal: int32(limit),
	})
	return n == 1, err
}

// Key names a counter without storing whom it is about.
func Key(h security.Hasher, what, value string) string {
	return what + ":" + hex.EncodeToString(h.Sum("ratelimit-"+what, value)[:16])
}
