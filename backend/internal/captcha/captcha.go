// Package captcha checks Cloudflare Turnstile tokens.
package captcha

import (
	"context"
	"encoding/json/v2"
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/tdatIT/dear2027/backend/internal/api"
	"github.com/tdatIT/dear2027/backend/internal/httpx"
)

const verifyURL = "https://challenges.cloudflare.com/turnstile/v0/siteverify"

type Turnstile struct {
	Secret string // empty switches the check off; config refuses that in production
	URL    string // empty means Cloudflare
	client http.Client
}

func (t *Turnstile) Check(ctx context.Context, token string) error {
	if t.Secret == "" {
		return nil
	}
	refused := httpx.Fail(http.StatusForbidden, api.ErrorCodeCaptchaFailed, "Chưa xác nhận được bạn không phải robot. Bạn thử lại nhé.")
	if token == "" || len(token) > 2048 {
		return refused
	}
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	target := t.URL
	if target == "" {
		target = verifyURL
	}
	form := url.Values{"secret": {t.Secret}, "response": {token}}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, target, strings.NewReader(form.Encode()))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	res, err := t.client.Do(req)
	if err != nil {
		return fmt.Errorf("turnstile: %w", err)
	}
	defer res.Body.Close()
	var out struct {
		Success bool     `json:"success"`
		Errors  []string `json:"error-codes"`
	}
	if err := json.UnmarshalRead(res.Body, &out); err != nil {
		return fmt.Errorf("turnstile: %w", err)
	}
	if !out.Success {
		for _, code := range out.Errors {
			if strings.HasSuffix(code, "-input-secret") {
				return fmt.Errorf("turnstile rejected the secret: %s", code)
			}
		}
		return refused
	}
	return nil
}
