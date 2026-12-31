// Package httpx holds what every handler shares: errors, JSON, the caller's address and origin checks.
package httpx

import (
	"context"
	"crypto/subtle"
	"encoding/json/v2"
	"errors"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/netip"
	"strconv"
	"time"

	"github.com/tdatIT/dear2027/backend/internal/api"
)

const maxBody = 16 << 10

// Error is an answer the user may see. Any other error becomes a plain 500 and is only logged.
type Error struct {
	Status     int
	Code       api.ErrorCode
	Message    string
	Fields     map[string]string
	RetryAfter time.Duration
}

func (e *Error) Error() string { return string(e.Code) + ": " + e.Message }

func Fail(status int, code api.ErrorCode, message string) *Error {
	return &Error{Status: status, Code: code, Message: message}
}

func NotFound() *Error {
	return Fail(http.StatusNotFound, api.ErrorCodeNotFound, "Không tìm thấy.")
}

func InvalidCursor() *Error {
	return Fail(http.StatusUnprocessableEntity, api.ErrorCodeInvalidCursor, "Danh sách đã thay đổi, bạn tải lại nhé.")
}

func Invalid(fields map[string]string) *Error {
	return &Error{Status: http.StatusUnprocessableEntity, Code: api.ErrorCodeValidationFailed, Message: "Bạn kiểm tra lại thông tin nhé.", Fields: fields}
}

// Handler turns a function that returns an error into an http.HandlerFunc.
func Handler(h func(http.ResponseWriter, *http.Request) error) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if err := h(w, r); err != nil {
			WriteError(w, r, err)
		}
	}
}

func WriteError(w http.ResponseWriter, r *http.Request, err error) {
	e, ok := errors.AsType[*Error](err)
	if !ok {
		if !errors.Is(err, context.Canceled) {
			slog.ErrorContext(r.Context(), "request failed", "method", r.Method, "route", r.Pattern, "error", err)
		}
		e = Fail(http.StatusInternalServerError, api.ErrorCodeInternal, "Có lỗi xảy ra, bạn thử lại sau nhé.")
	}
	var body api.Error
	body.Error.Code = e.Code
	body.Error.Message = e.Message
	if len(e.Fields) > 0 {
		body.Error.Fields = &e.Fields
	}
	if e.RetryAfter > 0 {
		seconds := int(e.RetryAfter/time.Second) + 1
		body.Error.RetryAfter = &seconds
		w.Header().Set("Retry-After", strconv.Itoa(seconds))
	}
	_ = JSON(w, e.Status, body)
}

func JSON(w http.ResponseWriter, status int, v any) error {
	data, err := json.Marshal(v)
	if err != nil {
		return err
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_, _ = w.Write(data)
	return nil
}

// Decode reads a JSON body. Unknown fields are ignored so that an older server accepts a newer page.
func Decode(w http.ResponseWriter, r *http.Request, v any) error {
	data, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxBody))
	if err == nil {
		err = json.Unmarshal(data, v)
	}
	if err != nil {
		return Fail(http.StatusBadRequest, api.ErrorCodeBadRequest, "Yêu cầu không đúng định dạng.")
	}
	return nil
}

type addressKey struct{}

// ClientNet is the caller's address, cut to /64 for IPv6 because one home owns a whole /64.
func ClientNet(ctx context.Context) string {
	s, _ := ctx.Value(addressKey{}).(string)
	return s
}

// ViaProxy finds the caller's address. With a secret set, only the Cloudflare Worker may call.
func ViaProxy(secret string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			host, _, _ := net.SplitHostPort(r.RemoteAddr)
			if secret != "" {
				if subtle.ConstantTimeCompare([]byte(r.Header.Get("X-Dear-Proxy-Secret")), []byte(secret)) != 1 {
					http.Error(w, "forbidden", http.StatusForbidden)
					return
				}
				host = r.Header.Get("X-Dear-Client-IP")
			}
			ip, err := netip.ParseAddr(host)
			if err != nil {
				http.Error(w, "forbidden", http.StatusForbidden)
				return
			}
			address := ip.Unmap().WithZone("")
			key := address.String()
			if address.Is6() {
				if prefix, err := address.Prefix(64); err == nil {
					key = prefix.String()
				}
			}
			next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), addressKey{}, key)))
		})
	}
}

// SameOrigin refuses writes that do not come from the web app.
func SameOrigin(origin string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			safe := r.Method == http.MethodGet || r.Method == http.MethodHead
			if !safe && r.Header.Get("Origin") != origin {
				WriteError(w, r, Fail(http.StatusForbidden, api.ErrorCodeOriginNotAllowed, "Yêu cầu không đến từ trang Dear2027."))
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}

// Headers applies to every answer: nothing here may be cached or guessed at.
func Headers(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Referrer-Policy", "no-referrer")
		next.ServeHTTP(w, r)
	})
}
