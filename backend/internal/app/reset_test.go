package app_test

import (
	"context"
	"encoding/json/v2"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"regexp"
	"slices"
	"strings"
	"sync"
	"testing"

	"github.com/tdatIT/dear2027/backend/internal/account"
	"github.com/tdatIT/dear2027/backend/internal/app"
	"github.com/tdatIT/dear2027/backend/internal/config"
	"github.com/tdatIT/dear2027/backend/internal/mail"
	"github.com/tdatIT/dear2027/backend/internal/security"
	"github.com/tdatIT/dear2027/backend/internal/store"
)

type fakeMail struct {
	mu   sync.Mutex
	sent []mail.Message
	err  error
}

func (f *fakeMail) Send(_ context.Context, m mail.Message) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.sent = append(f.sent, m)
	return f.err
}

func forgot(email string) object {
	return object{"email": email, "captcha_token": "good"}
}

var resetLink = regexp.MustCompile(regexp.QuoteMeta(origin+"/dear2027/dat-lai-mat-khau#") + `([\w-]{43})\s`)

// mails waits for the emails on their way and returns all of them.
func (w *world) mails() []mail.Message {
	w.app.Finish()
	w.mail.mu.Lock()
	defer w.mail.mu.Unlock()
	return slices.Clone(w.mail.sent)
}

// resetToken asks for a link and takes the token out of the email.
func (w *world) resetToken(username string) string {
	w.t.Helper()
	before := len(w.mails())
	w.person().do("POST", "/auth/password/forgot", forgot(username+"@example.com")).want(204)
	sent := w.mails()
	if len(sent) != before+1 {
		w.t.Fatalf("%d emails, want %d", len(sent), before+1)
	}
	found := resetLink.FindStringSubmatch(sent[before].Text)
	if found == nil {
		w.t.Fatalf("no link in %q", sent[before].Text)
	}
	return found[1]
}

func (p *person) reset(token, password string) answer {
	p.w.t.Helper()
	return p.do("POST", "/auth/password/reset", object{"token": token, "new_password": password})
}

func TestForgottenPassword(t *testing.T) {
	w := newWorld(t)
	owner, _ := w.owner("minhanh")
	other, _ := w.owner("hoa")
	older, token := w.resetToken("minhanh"), w.resetToken("minhanh")
	kept := w.resetToken("hoa")

	m := w.mails()[1]
	if m.To != "minhanh@example.com" || !strings.Contains(m.HTML, "#"+token+`"`) || !strings.Contains(m.Text, "minhanh") || m.Key == w.mails()[0].Key {
		t.Fatalf("%+v", m)
	}
	if n := w.count("SELECT count(*) FROM password_resets WHERE token_hash = $1", []byte(token)); n != 0 {
		t.Fatal("the token itself is stored")
	}

	p := w.person()
	p.reset(token, "ngan").want(422, "validation_failed")
	p.reset("khong-co", "matkhaumoi").want(410, "reset_link_invalid")
	owner.do("GET", "/me", nil).want(200)
	p.reset(token, "matkhaumoi").want(204)
	p.do("GET", "/me", nil).want(401)
	owner.do("GET", "/me", nil).want(401)
	other.do("GET", "/me", nil).want(200)
	p.do("POST", "/auth/login", object{"username": "minhanh", "password": "nammoi2027"}).want(401, "invalid_credentials")
	p.do("POST", "/auth/login", object{"username": "minhanh", "password": "matkhaumoi"}).want(200)

	p.reset(token, "matkhaumoi2").want(410, "reset_link_invalid")
	p.reset(older, "matkhaumoi2").want(410, "reset_link_invalid")
	p.reset(kept, "matkhaumoi2").want(204)
}

func TestForgottenPasswordOfSeveralAccounts(t *testing.T) {
	w := newWorld(t)
	first, _ := w.owner("minhanh")
	second, _ := w.owner("hoa")
	w.owner("nguoikhac")
	w.exec("UPDATE users SET email = 'Chung@example.com' WHERE username IN ('minhanh', 'hoa')")
	w.person().do("POST", "/auth/password/forgot", forgot("chung@example.com")).want(204)
	sent := w.mails()
	if len(sent) != 1 || sent[0].To != "Chung@example.com" || strings.Contains(sent[0].Text, "nguoikhac") {
		t.Fatalf("%+v", sent)
	}
	_, part, _ := strings.Cut(sent[0].Text, "Username: hoa\n")
	token := resetLink.FindStringSubmatch(part)[1]
	if n := len(resetLink.FindAllString(sent[0].Text, -1)); n != 2 {
		t.Fatalf("%d links", n)
	}
	p := w.person()
	p.reset(token, "matkhaumoi").want(204)
	p.do("POST", "/auth/login", object{"username": "hoa", "password": "matkhaumoi"}).want(200)
	second.do("GET", "/me", nil).want(401)
	first.do("GET", "/me", nil).want(200)
	other := resetLink.FindStringSubmatch(sent[0].Text)[1]
	p.reset(other, "matkhaumoi2").want(204)
	p.do("POST", "/auth/login", object{"username": "minhanh", "password": "matkhaumoi2"}).want(200)
}

func TestResetLinkWorksOnceAtTheSameTime(t *testing.T) {
	w := newWorld(t)
	w.owner("minhanh")
	token := w.resetToken("minhanh")
	statuses := make([]int, 6)
	var wg sync.WaitGroup
	for i := range statuses {
		p := w.person()
		wg.Go(func() { statuses[i] = p.reset(token, "matkhaumoi").status })
	}
	wg.Wait()
	slices.Sort(statuses)
	if !slices.Equal(statuses, []int{204, 410, 410, 410, 410, 410}) {
		t.Fatal(statuses)
	}
}

func TestResetLinkEnds(t *testing.T) {
	w := newWorld(t)
	owner, _ := w.owner("minhanh")
	p := w.person()

	expired := w.resetToken("minhanh")
	if n := w.count("SELECT count(*) FROM password_resets WHERE expires_at BETWEEN now() + interval '29 minutes' AND now() + interval '30 minutes'"); n != 1 {
		t.Fatal("the link does not last 30 minutes")
	}
	w.exec("UPDATE password_resets SET expires_at = now() - interval '1 second'")
	p.reset(expired, "matkhaumoi").want(410, "reset_link_invalid")
	must(t, w.app.Moderation.Clean(t.Context(), nil))
	if n := w.count("SELECT count(*) FROM password_resets"); n != 0 {
		t.Fatal("an expired link was kept")
	}

	// Changing the password in another way ends the links too.
	token := w.resetToken("minhanh")
	owner.do("PUT", "/me/password", object{"current_password": "nammoi2027", "new_password": "matkhaumoi"}).want(204)
	p.reset(token, "matkhaumoi2").want(410, "reset_link_invalid")
	token = w.resetToken("minhanh")
	accounts := &account.Service{Pool: w.pool, Queries: store.New(w.pool), Passwords: security.NewPasswords(1)}
	_, err := accounts.ResetPassword(t.Context(), "minhanh")
	must(t, err)
	p.reset(token, "matkhaumoi2").want(410, "reset_link_invalid")
}

func TestForgottenPasswordTellsNothing(t *testing.T) {
	w := newWorld(t)
	w.owner("minhanh")
	w.owner("cuu")
	accounts := &account.Service{Pool: w.pool, Queries: store.New(w.pool), Passwords: security.NewPasswords(1)}
	_, err := accounts.NewAdminPassword(t.Context())
	must(t, err)
	w.exec("UPDATE users SET email = 'admin@example.com' WHERE username = 'admin'")
	w.exec("UPDATE users SET email = NULL WHERE username = 'cuu'")
	w.exec("INSERT INTO users (google_sub, username, email) VALUES ('g', 'yen', 'yen@example.com')")
	for _, name := range []string{"khongco", "cuu", "admin", "yen"} {
		w.person().do("POST", "/auth/password/forgot", forgot(name+"@example.com")).want(204)
	}
	if n := len(w.mails()); n != 0 {
		t.Fatalf("%d emails", n)
	}
	// Letter case and spaces around it are typing habits, not another address.
	w.person().do("POST", "/auth/password/forgot", forgot(" MinhAnh@Example.com ")).want(204)
	// A failing mail service looks the same as well.
	w.mail.mu.Lock()
	w.mail.err = errors.New("down")
	w.mail.mu.Unlock()
	w.person().do("POST", "/auth/password/forgot", forgot("minhanh@example.com")).want(204)
	if n := len(w.mails()); n != 2 {
		t.Fatalf("%d emails", n)
	}
}

func TestForgottenPasswordLimits(t *testing.T) {
	w := newWorld(t)
	w.owner("minhanh")
	w.owner("hoa")
	p := w.person()
	bad := forgot("minhanh@example.com")
	bad["captcha_token"] = "bad"
	p.do("POST", "/auth/password/forgot", bad).want(403, "captcha_failed")
	p.do("POST", "/auth/password/forgot", forgot("minhanh")).want(422, "validation_failed")
	for range 4 {
		p.do("POST", "/auth/password/forgot", forgot("minhanh@example.com")).want(204)
	}
	p.do("POST", "/auth/password/forgot", forgot("minhanh@example.com")).want(429, "rate_limited")
	// Other networks still get an answer, but one address gets at most five emails an hour.
	for range 3 {
		w.person().do("POST", "/auth/password/forgot", forgot("minhanh@example.com")).want(204)
	}
	if n := len(w.mails()); n != 5 {
		t.Fatalf("%d emails, want 5", n)
	}
	w.exec("UPDATE rate_limits SET count = 90 WHERE key = 'reset-mails'")
	w.person().do("POST", "/auth/password/forgot", forgot("hoa@example.com")).want(204)
	if n := len(w.mails()); n != 5 {
		t.Fatal("went past the daily number of emails")
	}
}

func TestForgottenPasswordOff(t *testing.T) {
	w := newWorld(t)
	off, err := app.New(config.Config{PublicOrigin: origin, BasePath: "/dear2027", AppSecret: "test", ProxySecret: secret}, w.pool, app.Outside{})
	must(t, err)
	server := httptest.NewServer(off)
	defer server.Close()
	enabled := func() bool {
		var c struct {
			On bool `json:"password_reset_enabled"`
		}
		w.person().do("GET", "/config", nil).want(200).into(&c)
		return c.On
	}
	if !enabled() {
		t.Fatal("off with a mail service")
	}
	w.server = server
	if enabled() {
		t.Fatal("on without a mail service")
	}
	w.person().do("POST", "/auth/password/forgot", forgot("minhanh@example.com")).want(404)
}

func TestResend(t *testing.T) {
	t.Parallel()
	var calls []http.Header
	var body map[string]any
	answers := []func(http.ResponseWriter){}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls = append(calls, r.Header)
		data, _ := io.ReadAll(r.Body)
		_ = json.Unmarshal(data, &body)
		if r.Method != "POST" || r.URL.Path != "/emails" {
			t.Errorf("%s %s", r.Method, r.URL.Path)
		}
		answers[len(calls)-1](w)
	}))
	defer server.Close()
	reply := func(status int, name string) func(http.ResponseWriter) {
		return func(w http.ResponseWriter) {
			w.WriteHeader(status)
			_, _ = io.WriteString(w, `{"id":"1","name":"`+name+`","message":"about to@example.com"}`)
		}
	}
	r := &mail.Resend{Key: "re_test", From: "Dear2027 <no-reply@example.com>", URL: server.URL}
	m := mail.Message{To: "to@example.com", Subject: "s", Text: "t", HTML: "<p>h</p>", Key: "k"}

	answers = append(answers, reply(503, ""), reply(200, ""))
	must(t, r.Send(t.Context(), m))
	if len(calls) != 2 {
		t.Fatalf("%d calls", len(calls))
	}
	for _, h := range calls {
		if h.Get("Authorization") != "Bearer re_test" || h.Get("Idempotency-Key") != "k" || h.Get("User-Agent") != "dear2027/1.0" {
			t.Fatalf("%v", h)
		}
	}
	if body["from"] != r.From || body["to"].([]any)[0] != m.To || body["subject"] != "s" || body["text"] != "t" || body["html"] != "<p>h</p>" {
		t.Fatalf("%v", body)
	}
	answers = append(answers, reply(429, "daily_quota_exceeded"))
	err := r.Send(t.Context(), m)
	if err == nil || !strings.Contains(err.Error(), "daily_quota_exceeded") || strings.Contains(err.Error(), "@") || len(calls) != 3 {
		t.Fatal(err, len(calls))
	}
}
