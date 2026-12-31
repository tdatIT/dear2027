// Package avatar handles the picture on a profile.
package avatar

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"image"
	"image/color"
	"image/draw"
	"image/jpeg"
	_ "image/png" // accepted next to JPEG
	"io"
	"log/slog"
	"net/http"
	"time"

	"github.com/tdatIT/dear2027/backend/internal/account"
	"github.com/tdatIT/dear2027/backend/internal/api"
	"github.com/tdatIT/dear2027/backend/internal/httpx"
	"github.com/tdatIT/dear2027/backend/internal/ratelimit"
	"github.com/tdatIT/dear2027/backend/internal/security"
	"github.com/tdatIT/dear2027/backend/internal/store"
)

const (
	maxBytes = 2 << 20
	maxSide  = 1024 // the web app sends 512; decoding more would cost this small server too much memory
)

type Files interface {
	Put(ctx context.Context, key string, jpeg []byte) error
	Remove(ctx context.Context, key string) error
}

type Service struct {
	Queries *store.Queries
	Limiter *ratelimit.Limiter
	Hasher  security.Hasher
	Files   Files // nil when not configured
	View    func(store.Profile) api.Profile
}

func invalid(message string) error { return httpx.Invalid(map[string]string{"avatar": message}) }

// clean draws the picture again. This proves it is a picture, and drops what a camera hides in the
// file, such as where the photo was taken.
func clean(data []byte) ([]byte, error) {
	size, _, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil {
		return nil, invalid("File này không phải ảnh JPEG hoặc PNG.")
	}
	if size.Width < 1 || size.Height < 1 || size.Width > maxSide || size.Height > maxSide {
		return nil, invalid("Ảnh rộng và cao tối đa 1024 điểm ảnh.")
	}
	picture, _, err := image.Decode(bytes.NewReader(data))
	if err != nil {
		return nil, invalid("Ảnh này bị lỗi, bạn chọn ảnh khác nhé.")
	}
	canvas := image.NewRGBA(image.Rect(0, 0, size.Width, size.Height))
	draw.Draw(canvas, canvas.Bounds(), image.NewUniform(color.White), image.Point{}, draw.Src)
	draw.Draw(canvas, canvas.Bounds(), picture, picture.Bounds().Min, draw.Over)
	var out bytes.Buffer
	err = jpeg.Encode(&out, canvas, &jpeg.Options{Quality: 88})
	return out.Bytes(), err
}

// Upload answers PUT /me/avatar.
func (s *Service) Upload(w http.ResponseWriter, r *http.Request) error {
	if s.Files == nil {
		return httpx.NotFound()
	}
	ctx := r.Context()
	userID := account.UserID(ctx)
	if err := s.Limiter.Hit(ctx, ratelimit.Rule{Key: ratelimit.Key(s.Hasher, "avatar", userID), Limit: 20, Per: time.Hour}); err != nil {
		return err
	}
	data, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxBytes))
	if _, tooBig := errors.AsType[*http.MaxBytesError](err); tooBig {
		return invalid("Ảnh cần nhỏ hơn 2 MB.")
	}
	if err != nil {
		return httpx.Fail(http.StatusBadRequest, api.ErrorCodeBadRequest, "Chưa nhận đủ ảnh, bạn thử lại nhé.")
	}
	picture, err := clean(data)
	if err != nil {
		return err
	}
	// A new name each time: a stored picture never changes, and nobody can guess the link of another one.
	name := make([]byte, 16)
	rand.Read(name)
	key := hex.EncodeToString(name) + ".jpg"
	if err := s.Files.Put(ctx, key, picture); err != nil {
		s.discard(ctx, key) // it may have arrived even though the answer did not
		slog.ErrorContext(ctx, "store avatar", "error", err)
		return httpx.Fail(http.StatusBadGateway, api.ErrorCodeInternal, "Chưa lưu được ảnh, bạn thử lại sau ít phút nhé.")
	}
	p, err := s.Queries.SetAvatar(ctx, store.SetAvatarParams{UserID: userID, AvatarKey: &key})
	if err != nil {
		s.discard(ctx, key)
		return err
	}
	return httpx.JSON(w, http.StatusOK, s.View(p))
}

// discard leaves a picture that no profile uses to the next clean-up.
func (s *Service) discard(ctx context.Context, key string) {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
	defer cancel()
	if err := s.Queries.QueueAvatarDeletion(ctx, key); err != nil {
		slog.ErrorContext(ctx, "queue avatar deletion", "key", key, "error", err)
	}
}

// Remove answers DELETE /me/avatar. The coloured initial comes back.
func (s *Service) Remove(w http.ResponseWriter, r *http.Request) error {
	p, err := s.Queries.SetAvatar(r.Context(), store.SetAvatarParams{UserID: account.UserID(r.Context())})
	if err != nil {
		return err
	}
	return httpx.JSON(w, http.StatusOK, s.View(p))
}
