package app_test

import (
	"bytes"
	"context"
	"encoding/json/v2"
	"fmt"
	"io"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/getkin/kin-openapi/openapi3"
	"github.com/getkin/kin-openapi/openapi3filter"
	"github.com/getkin/kin-openapi/routers"
	"github.com/getkin/kin-openapi/routers/legacy"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/tdatIT/dear2027/backend/internal/app"
	"github.com/tdatIT/dear2027/backend/internal/config"
	"github.com/tdatIT/dear2027/backend/internal/security"
	"github.com/tdatIT/dear2027/backend/internal/store"
)

const (
	origin = "http://localhost:5173"
	secret = "proxy-secret"
	base   = "/dear2027/api/v1"
)

// contract is openapi.yaml; every answer in these tests is checked against it.
var contract = sync.OnceValues(func() (routers.Router, error) {
	doc, err := openapi3.NewLoader().LoadFromFile("../../../openapi.yaml")
	if err != nil {
		return nil, err
	}
	return legacy.NewRouter(doc)
})

type world struct {
	t       *testing.T
	pool    *pgxpool.Pool
	app     *app.App
	server  *httptest.Server
	captcha *httptest.Server
	files   *memoryFiles
	avatars *memoryFiles
	synth   *fakeSynth
	google  *fakeGoogle
	mail    *fakeMail
}

// newWorld starts the API on a new, empty database.
func newWorld(t *testing.T, change ...func(*config.Config)) *world {
	t.Helper()
	t.Parallel()
	admin := os.Getenv("TEST_DATABASE_URL")
	if admin == "" {
		t.Skip("TEST_DATABASE_URL is not set, see backend/README.md")
	}
	ctx := context.Background()
	root, err := pgxpool.New(ctx, admin)
	must(t, err)
	name := "test_" + strings.ToLower(security.RandomText(12))
	_, err = root.Exec(ctx, "CREATE DATABASE "+name)
	must(t, err)
	u, err := url.Parse(admin)
	must(t, err)
	u.Path = "/" + name
	pool, err := pgxpool.New(ctx, u.String())
	must(t, err)
	t.Cleanup(func() {
		pool.Close()
		_, _ = root.Exec(ctx, "DROP DATABASE "+name+" WITH (FORCE)")
		root.Close()
	})
	must(t, store.Migrate(ctx, pool))

	w := &world{t: t, pool: pool, files: &memoryFiles{data: map[string][]byte{}}, avatars: &memoryFiles{data: map[string][]byte{}}, synth: &fakeSynth{}, google: newFakeGoogle(t), mail: &fakeMail{}}
	w.captcha = httptest.NewServer(http.HandlerFunc(func(rw http.ResponseWriter, r *http.Request) {
		fmt.Fprintf(rw, `{"success":%t}`, r.FormValue("response") == "good" && r.FormValue("secret") == "turnstile")
	}))
	t.Cleanup(w.captcha.Close)
	c := config.Config{
		PublicOrigin: origin, BasePath: "/dear2027", AppSecret: "test", ProxySecret: secret, TurnstileSecret: "turnstile", TurnstileSiteKey: "site",
		AvatarStoreURL: origin + "/dear2027/avatar",
		GoogleClientID: "client", GoogleClientSecret: "hush", TTSVoice: "voice", TTSDailyPerUser: 3, TTSMonthlyChars: 1000,
	}
	for _, f := range change {
		f(&c)
	}
	w.app, err = app.New(c, pool, app.Outside{TurnstileURL: w.captcha.URL, GoogleIssuer: w.google.URL, Synth: w.synth, Files: w.files, Avatars: w.avatars, Mail: w.mail})
	must(t, err)
	w.server = httptest.NewServer(w.app)
	t.Cleanup(w.server.Close)
	return w
}

func must(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}

// person is one browser: its own cookies and its own address.
type person struct {
	w    *world
	ip   string
	http *http.Client
	head map[string]string
}

var nextIP struct {
	sync.Mutex
	n int
}

func (w *world) person() *person {
	nextIP.Lock()
	nextIP.n++
	ip := fmt.Sprintf("10.0.%d.%d", nextIP.n/250, nextIP.n%250+1)
	nextIP.Unlock()
	jar, _ := cookiejar.New(nil)
	return &person{w: w, ip: ip, http: &http.Client{Jar: jar, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}}
}

type answer struct {
	t      *testing.T
	status int
	header http.Header
	body   []byte
}

func (a answer) into(v any) {
	a.t.Helper()
	if err := json.Unmarshal(a.body, v); err != nil {
		a.t.Fatalf("%v in %s", err, a.body)
	}
}

func (a answer) want(status int, code ...string) answer {
	a.t.Helper()
	if a.status != status {
		a.t.Fatalf("status %d, want %d: %s", a.status, status, a.body)
	}
	if len(code) > 0 && !strings.Contains(string(a.body), `"code":"`+code[0]+`"`) {
		a.t.Fatalf("want code %s: %s", code[0], a.body)
	}
	return a
}

func (p *person) do(method, path string, body any) answer {
	t := p.w.t
	t.Helper()
	var payload []byte
	if body != nil {
		var err error
		if raw, ok := body.([]byte); ok {
			payload = raw
		} else {
			payload, err = json.Marshal(body)
			must(t, err)
		}
	}
	req, err := http.NewRequest(method, p.w.server.URL+base+path, bytes.NewReader(payload))
	must(t, err)
	req.Header.Set("X-Dear-Client-IP", p.ip)
	req.Header.Set("X-Dear-Proxy-Secret", secret)
	if method != http.MethodGet {
		req.Header.Set("Origin", origin)
		req.Header.Set("Content-Type", "application/json")
	}
	for k, v := range p.head {
		req.Header.Set(k, v)
	}
	res, err := p.http.Do(req)
	must(t, err)
	defer res.Body.Close()
	data, err := io.ReadAll(res.Body)
	must(t, err)
	if res.StatusCode != http.StatusForbidden || res.Header.Get("Content-Type") != "text/plain; charset=utf-8" {
		checkContract(t, method, path, res, data)
	}
	return answer{t: t, status: res.StatusCode, header: res.Header, body: data}
}

func checkContract(t *testing.T, method, path string, res *http.Response, data []byte) {
	t.Helper()
	router, err := contract()
	must(t, err)
	req := httptest.NewRequest(method, base+path, nil)
	route, params, err := router.FindRoute(req)
	if err != nil {
		t.Fatalf("%s %s is not in openapi.yaml: %v", method, path, err)
	}
	in := &openapi3filter.ResponseValidationInput{
		RequestValidationInput: &openapi3filter.RequestValidationInput{Request: req, PathParams: params, Route: route},
		Status:                 res.StatusCode, Header: res.Header,
		Options: &openapi3filter.Options{IncludeResponseStatus: true},
	}
	in.SetBodyBytes(data)
	if err := openapi3filter.ValidateResponse(context.Background(), in); err != nil {
		t.Fatalf("%s %s does not match openapi.yaml: %v\n%s", method, path, err, data)
	}
}

type fakeSynth struct {
	mu    sync.Mutex
	texts []string
	err   error
}

func (f *fakeSynth) Synthesize(_ context.Context, text string) ([]byte, error) {
	time.Sleep(50 * time.Millisecond)
	f.mu.Lock()
	defer f.mu.Unlock()
	f.texts = append(f.texts, text)
	return silence(50), f.err
}

// silence is n MPEG-2 frames of 24 ms at 24 kHz and 32 kbit/s, the format Google sends.
func silence(n int) []byte {
	frame := make([]byte, 96)
	copy(frame, []byte{0xFF, 0xF3, 0x44, 0xC4})
	return bytes.Repeat(frame, n)
}

type memoryFiles struct {
	mu   sync.Mutex
	data map[string][]byte
	err  error
}

func (f *memoryFiles) Put(_ context.Context, key string, b []byte) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.err != nil {
		return f.err
	}
	f.data[key] = b
	return nil
}

func (f *memoryFiles) Link(_ context.Context, key string, _ time.Duration) (string, error) {
	return "https://files.example/" + key, nil
}

func (f *memoryFiles) Remove(_ context.Context, key string) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	delete(f.data, key)
	return nil
}

func (f *memoryFiles) count() int {
	f.mu.Lock()
	defer f.mu.Unlock()
	return len(f.data)
}
