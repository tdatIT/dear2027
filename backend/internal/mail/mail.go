// Package mail sends email through Resend.
package mail

import (
	"bytes"
	"cmp"
	"context"
	"encoding/json/v2"
	"fmt"
	"io"
	"net/http"
	"time"
)

type Message struct {
	To      string
	Subject string
	Text    string
	HTML    string
	Key     string // the same key within a day sends only one email, so trying again is safe
}

type Sender interface {
	Send(ctx context.Context, m Message) error
}

const resendURL = "https://api.resend.com"

type Resend struct {
	Key    string
	From   string
	URL    string // empty means Resend
	client http.Client
}

// Send tries a second time when Resend is busy or does not answer.
// Its errors never hold the address or the text, because they go to the log.
func (r *Resend) Send(ctx context.Context, m Message) error {
	again, err := r.try(ctx, m)
	if !again {
		return err
	}
	select {
	case <-ctx.Done():
		return err
	case <-time.After(time.Second):
	}
	_, err = r.try(ctx, m)
	return err
}

func (r *Resend) try(ctx context.Context, m Message) (again bool, err error) {
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	body, err := json.Marshal(map[string]any{"from": r.From, "to": []string{m.To}, "subject": m.Subject, "text": m.Text, "html": m.HTML})
	if err != nil {
		return false, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, cmp.Or(r.URL, resendURL)+"/emails", bytes.NewReader(body))
	if err != nil {
		return false, err
	}
	req.Header.Set("Authorization", "Bearer "+r.Key)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("User-Agent", "dear2027/1.0") // Resend refuses calls without one
	req.Header.Set("Idempotency-Key", m.Key)
	res, err := r.client.Do(req)
	if err != nil {
		return true, fmt.Errorf("resend: %w", err)
	}
	defer res.Body.Close()
	if res.StatusCode < 300 {
		return false, nil
	}
	// Only the name: the message beside it can quote the address.
	var out struct {
		Name string `json:"name"`
	}
	data, _ := io.ReadAll(io.LimitReader(res.Body, 16<<10))
	_ = json.Unmarshal(data, &out)
	again = res.StatusCode >= 500 || out.Name == "rate_limit_exceeded"
	return again, fmt.Errorf("resend: status %d %q", res.StatusCode, out.Name)
}
