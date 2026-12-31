// Package speech turns questions into audio files and keeps them in Cloudflare R2.
package speech

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"net/url"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/minio/minio-go/v7"
	"github.com/minio/minio-go/v7/pkg/credentials"
	"golang.org/x/sync/singleflight"

	"github.com/tdatIT/dear2027/backend/internal/api"
	"github.com/tdatIT/dear2027/backend/internal/httpx"
	"github.com/tdatIT/dear2027/backend/internal/ratelimit"
	"github.com/tdatIT/dear2027/backend/internal/security"
	"github.com/tdatIT/dear2027/backend/internal/store"
	"github.com/tdatIT/dear2027/backend/internal/text"
)

const linkLife = 5 * time.Minute

// Synthesizer makes an MP3 out of Vietnamese text.
type Synthesizer interface {
	Synthesize(ctx context.Context, text string) ([]byte, error)
}

type Files interface {
	Put(ctx context.Context, key string, mp3 []byte) error
	Link(ctx context.Context, key string, life time.Duration) (string, error)
	Remove(ctx context.Context, key string) error
}

type Service struct {
	Queries      *store.Queries
	Limiter      *ratelimit.Limiter
	Hasher       security.Hasher
	Voice        string
	Synth        Synthesizer
	Files        Files
	DailyPerUser int
	MonthlyChars int

	running singleflight.Group
}

func Unavailable() error {
	return httpx.Fail(http.StatusServiceUnavailable, api.ErrorCodeTtsUnavailable, "Chưa dùng được giọng đọc này. Bạn dùng giọng có sẵn của máy nhé.")
}

// Question returns a short-lived link to the spoken question, making the file on first use.
// Only the question itself leaves the server: no names, no ids.
func (s *Service) Question(ctx context.Context, ownerID, messageID, body string) (api.Audio, error) {
	audio, err := s.Queries.GetAudio(ctx, store.GetAudioParams{MessageID: messageID, Voice: s.Voice})
	if errors.Is(err, pgx.ErrNoRows) {
		// Finishes even when this listener leaves, because the work is already paid for.
		work, cancel := context.WithTimeout(context.WithoutCancel(ctx), 40*time.Second)
		defer cancel()
		var made any
		made, err, _ = s.running.Do(messageID, func() (any, error) { return s.make(work, ownerID, messageID, body) })
		if err == nil {
			audio = made.(store.GetAudioRow)
		}
	}
	if err != nil {
		return api.Audio{}, err
	}
	expires := time.Now().Add(linkLife)
	link, err := s.Files.Link(ctx, audio.ObjectKey, linkLife)
	if err != nil {
		return api.Audio{}, err
	}
	return api.Audio{Url: link, DurationMs: int(audio.DurationMs), ExpiresAt: expires.UTC()}, nil
}

func (s *Service) make(ctx context.Context, ownerID, messageID, body string) (store.GetAudioRow, error) {
	var none store.GetAudioRow
	// Someone may have finished it between the first look and now.
	if audio, err := s.Queries.GetAudio(ctx, store.GetAudioParams{MessageID: messageID, Voice: s.Voice}); !errors.Is(err, pgx.ErrNoRows) {
		return audio, err
	}
	day := ratelimit.Rule{Key: ratelimit.Key(s.Hasher, "tts", ownerID), Limit: s.DailyPerUser, Per: 24 * time.Hour}
	if err := s.Limiter.Hit(ctx, day); err != nil {
		if e, ok := errors.AsType[*httpx.Error](err); ok {
			e.Code, e.Message = api.ErrorCodeTtsDailyLimit, "Hôm nay bạn đã nghe nhiều rồi. Bạn dùng giọng có sẵn của máy nhé."
		}
		return none, err
	}
	ok, err := s.Limiter.Reserve(ctx, "tts-month", text.Len(body), s.MonthlyChars)
	if err != nil {
		return none, err
	}
	if !ok {
		return none, Unavailable()
	}
	failed := httpx.Fail(http.StatusBadGateway, api.ErrorCodeTtsFailed, "Chưa tạo được giọng đọc. Bạn thử lại nhé.")
	mp3, err := s.Synth.Synthesize(ctx, body)
	if err != nil {
		slog.ErrorContext(ctx, "text to speech", "error", err)
		return none, failed
	}
	length := duration(mp3)
	if length <= 0 {
		slog.ErrorContext(ctx, "text to speech gave no readable audio")
		return none, failed
	}
	audio := store.GetAudioRow{ObjectKey: "audio/" + security.Token() + ".mp3", DurationMs: int32(length / time.Millisecond)}
	if err := s.Files.Put(ctx, audio.ObjectKey, mp3); err != nil {
		slog.ErrorContext(ctx, "store audio", "error", err)
		return none, failed
	}
	err = s.Queries.SaveAudio(ctx, store.SaveAudioParams{MessageID: messageID, Voice: s.Voice, ObjectKey: audio.ObjectKey, DurationMs: audio.DurationMs})
	if err != nil {
		queued := s.Queries.QueueAudioDeletion(ctx, audio.ObjectKey)
		if pg, ok := errors.AsType[*pgconn.PgError](err); ok && pg.Code == "23503" { // deleted while we were working
			return none, errors.Join(httpx.NotFound(), queued)
		}
		return none, errors.Join(err, queued)
	}
	return audio, nil
}

// R2 is a private Cloudflare R2 bucket.
type R2 struct {
	client *minio.Client
	bucket string
}

func NewR2(endpoint, accessKey, secretKey, bucket string, secure bool) (*R2, error) {
	client, err := minio.New(endpoint, &minio.Options{
		Creds: credentials.NewStaticV4(accessKey, secretKey, ""), Secure: secure, Region: "auto", BucketLookup: minio.BucketLookupPath,
	})
	return &R2{client: client, bucket: bucket}, err
}

func (r *R2) Put(ctx context.Context, key string, mp3 []byte) error {
	_, err := r.client.PutObject(ctx, r.bucket, key, bytes.NewReader(mp3), int64(len(mp3)), minio.PutObjectOptions{ContentType: "audio/mpeg"})
	return err
}

func (r *R2) Link(ctx context.Context, key string, life time.Duration) (string, error) {
	u, err := r.client.PresignedGetObject(ctx, r.bucket, key, life, url.Values{})
	if err != nil {
		return "", fmt.Errorf("sign audio link: %w", err)
	}
	return u.String(), nil
}

func (r *R2) Remove(ctx context.Context, key string) error {
	return r.client.RemoveObject(ctx, r.bucket, key, minio.RemoveObjectOptions{})
}
