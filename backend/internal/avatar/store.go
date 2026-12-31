package avatar

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"net/http"
	"time"
)

// Store keeps pictures in the R2 bucket that is bound to the Cloudflare Worker. The Worker lets this
// server write and delete with the proxy secret, so no R2 access key exists anywhere.
type Store struct {
	URL    string // for example https://game.4tlab.com/dear2027/avatar
	Secret string
}

var client = &http.Client{
	Timeout:       20 * time.Second,
	CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }, // the secret goes nowhere else
}

func (s Store) call(ctx context.Context, method, key string, body []byte) error {
	req, err := http.NewRequestWithContext(ctx, method, s.URL+"/"+key, bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("X-Dear-Proxy-Secret", s.Secret)
	if body != nil {
		req.Header.Set("Content-Type", "image/jpeg")
	}
	res, err := client.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	_, _ = io.Copy(io.Discard, io.LimitReader(res.Body, 4<<10))
	if res.StatusCode != http.StatusNoContent {
		return fmt.Errorf("avatar storage: %s %s", method, res.Status)
	}
	return nil
}

func (s Store) Put(ctx context.Context, key string, jpeg []byte) error {
	return s.call(ctx, http.MethodPut, key, jpeg)
}

func (s Store) Remove(ctx context.Context, key string) error {
	return s.call(ctx, http.MethodDelete, key, nil)
}
