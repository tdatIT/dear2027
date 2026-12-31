package speech

import (
	"bytes"
	"context"
	"encoding/json/v2"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"testing"
	"time"

	"github.com/minio/minio-go/v7"
)

func frames(n int) []byte {
	frame := make([]byte, 96) // MPEG-2, 24 kHz, 32 kbit/s: 24 ms
	copy(frame, []byte{0xFF, 0xF3, 0x44, 0xC4})
	return bytes.Repeat(frame, n)
}

func TestDuration(t *testing.T) {
	stereo := make([]byte, 417) // MPEG-1, 44.1 kHz, 128 kbit/s: 1152 samples
	copy(stereo, []byte{0xFF, 0xFB, 0x90, 0x00})
	tag := append([]byte("ID3\x04\x00\x00\x00\x00\x01\x00"), make([]byte, 128)...)
	for name, c := range map[string]struct {
		mp3  []byte
		want time.Duration
	}{
		"google": {frames(100), 2400 * time.Millisecond},
		"tagged": {append(tag, frames(10)...), 240 * time.Millisecond},
		"mpeg1":  {stereo, 1152 * time.Second / 44100},
		"html":   {[]byte("<html>not audio</html>"), 0},
		"empty":  {nil, 0},
	} {
		if got := duration(c.mp3); got != c.want {
			t.Errorf("%s: %v, want %v", name, got, c.want)
		}
	}
}

func TestGoogleRequest(t *testing.T) {
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var in struct {
			Input struct{ Text string } `json:"input"`
			Voice struct{ Name, LanguageCode string }
		}
		if err := json.UnmarshalRead(r.Body, &in, json.MatchCaseInsensitiveNames(true)); err != nil || in.Input.Text != "Xin chào" || in.Voice.Name != "v" || in.Voice.LanguageCode != "vi-VN" {
			http.Error(w, "bad", http.StatusBadRequest)
			return
		}
		_ = json.MarshalWrite(w, map[string]any{"audioContent": []byte("mp3")})
	}))
	defer s.Close()
	g := &Google{Voice: "v", URL: s.URL, Client: s.Client()}
	if got, err := g.Synthesize(t.Context(), "Xin chào"); err != nil || string(got) != "mp3" {
		t.Fatal(string(got), err)
	}
	if _, err := g.Synthesize(t.Context(), "khác"); err == nil {
		t.Fatal("no error for a refused request")
	}
}

// TestR2 runs against any S3 server, given as TEST_S3_ENDPOINT with the keys testkey and testsecret.
func TestR2(t *testing.T) {
	endpoint := os.Getenv("TEST_S3_ENDPOINT")
	if endpoint == "" {
		t.Skip("TEST_S3_ENDPOINT is not set")
	}
	ctx, cancel := context.WithTimeout(t.Context(), 30*time.Second)
	defer cancel()
	files, err := NewR2(endpoint, "testkey", "testsecret", "audio", false)
	if err != nil {
		t.Fatal(err)
	}
	_ = files.client.MakeBucket(ctx, "audio", minio.MakeBucketOptions{})
	if err := files.Put(ctx, "audio/a.mp3", frames(2)); err != nil {
		t.Fatal(err)
	}
	get := func(link string) (int, []byte) {
		res, err := http.Get(link)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		b, _ := io.ReadAll(res.Body)
		return res.StatusCode, b
	}
	link, err := files.Link(ctx, "audio/a.mp3", time.Second)
	if err != nil {
		t.Fatal(err)
	}
	if status, b := get(link); status != 200 || !bytes.Equal(b, frames(2)) {
		t.Fatal(status, len(b))
	}
	if status, _ := get("http://" + endpoint + "/audio/audio/a.mp3"); status == 200 {
		t.Fatal("the bucket is public")
	}
	time.Sleep(2500 * time.Millisecond)
	if status, _ := get(link); status == 200 {
		t.Fatal("the link did not expire")
	}
	if err := files.Remove(ctx, "audio/a.mp3"); err != nil {
		t.Fatal(err)
	}
}
