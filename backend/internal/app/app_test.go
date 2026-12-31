package app_test

import (
	"context"
	"errors"
	"fmt"
	"maps"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"sync"
	"testing"

	"github.com/tdatIT/dear2027/backend/internal/account"
	"github.com/tdatIT/dear2027/backend/internal/config"
	"github.com/tdatIT/dear2027/backend/internal/security"
	"github.com/tdatIT/dear2027/backend/internal/store"
)

type object = map[string]any

type profileView struct {
	Slug            string `json:"slug"`
	URL             string `json:"url"`
	DisplayName     string `json:"display_name"`
	Greeting        string `json:"greeting"`
	WishesPublic    bool   `json:"wishes_public"`
	QuestionsPublic bool   `json:"questions_public"`
}

type meView struct {
	Login    string      `json:"login"`
	Username string      `json:"username"`
	Profile  profileView `json:"profile"`
}

type messageView struct {
	ID         string  `json:"id"`
	Body       string  `json:"body"`
	Anonymous  bool    `json:"anonymous"`
	SenderName *string `json:"sender_name"`
	IsPublic   bool    `json:"is_public"`
	Visible    bool    `json:"visible"`
	Reported   bool    `json:"reported"`
	Blocked    bool    `json:"blocked"`
	Answer     string  `json:"answer"`
}

type pageView struct {
	Items  []messageView `json:"items"`
	Next   string        `json:"next_cursor"`
	Counts struct {
		Wishes    int `json:"wishes"`
		Questions int `json:"questions"`
	} `json:"counts"`
}

func registration(username string) object {
	return object{"username": username, "email": username + "@example.com", "password": "nammoi2027", "display_name": "Minh Ánh", "captcha_token": "good"}
}

// owner registers and returns the browser and the link.
func (w *world) owner(username string) (p *person, slug string) {
	w.t.Helper()
	p = w.person()
	var out struct {
		Me meView `json:"me"`
	}
	p.do("POST", "/auth/register", registration(username)).want(201).into(&out)
	return p, out.Me.Profile.Slug
}

func wish(body string) object {
	return object{"kind": "wish", "body": body, "anonymous": true, "captcha_token": "good"}
}

func question(body string) object {
	return object{"kind": "question", "body": body, "anonymous": true, "captcha_token": "good"}
}

func (p *person) inbox(query string) (out pageView) {
	p.w.t.Helper()
	p.do("GET", "/me/messages"+query, nil).want(200).into(&out)
	return out
}

func (p *person) public(slug, kind string) (out pageView) {
	p.w.t.Helper()
	p.do("GET", "/profiles/"+slug+"/messages?kind="+kind, nil).want(200).into(&out)
	return out
}

func (w *world) count(sql string, args ...any) (n int) {
	w.t.Helper()
	must(w.t, w.pool.QueryRow(context.Background(), sql, args...).Scan(&n))
	return n
}

func (w *world) exec(sql string, args ...any) {
	w.t.Helper()
	_, err := w.pool.Exec(context.Background(), sql, args...)
	must(w.t, err)
}

func TestRegisterAndSignIn(t *testing.T) {
	w := newWorld(t)
	p, slug := w.owner("minhanh")
	if slug != "minhanh" {
		t.Fatal(slug)
	}
	var me meView
	p.do("GET", "/me", nil).want(200).into(&me)
	if me.Username != "minhanh" || me.Profile.URL != origin+"/dear2027/u/"+slug || me.Profile.WishesPublic || me.Profile.QuestionsPublic {
		t.Fatalf("%+v", me)
	}

	q := w.person()
	q.do("POST", "/auth/register", registration("minhanh")).want(409, "username_taken")
	var free struct {
		Available  bool   `json:"available"`
		Suggestion string `json:"suggestion"`
	}
	q.do("GET", "/auth/username-availability?username=minhanh", nil).want(200).into(&free)
	if free.Available || free.Suggestion != "minhanh2027" {
		t.Fatalf("%+v", free)
	}
	q.do("GET", "/auth/username-availability?username=minhanh2027", nil).want(200).into(&free)
	if !free.Available {
		t.Fatalf("%+v", free)
	}
	for _, name := range []string{"Minh", "minh.", ".minh", "..."} {
		q.do("GET", "/auth/username-availability?username="+name, nil).want(422, "validation_failed")
	}
	// A dot or an underscore in the username still makes a link that opens.
	dotted, link := w.owner("minh.anh_27")
	w.person().do("GET", "/profiles/"+link, nil).want(200)
	// The name step of the wizard does not touch a link made from a username.
	dotted.do("PATCH", "/me/profile", object{"display_name": "Tên Khác"}).want(200).into(&me.Profile)
	if link != "minh.anh_27" || me.Profile.Slug != link {
		t.Fatal(link, me.Profile.Slug)
	}
	bad := registration("minhanh3")
	bad["captcha_token"] = "bad"
	q.do("POST", "/auth/register", bad).want(403, "captcha_failed")
	bad = registration("x")
	bad["password"], bad["display_name"], bad["email"] = "short", "  ", "minhanh@example"
	for _, field := range []string{"username", "email", "password", "display_name"} {
		if a := q.do("POST", "/auth/register", bad).want(422, "validation_failed"); !strings.Contains(string(a.body), `"`+field+`"`) {
			t.Fatalf("%s missing in %s", field, a.body)
		}
	}

	missing := registration("minhanh3")
	delete(missing, "email")
	q.do("POST", "/auth/register", missing).want(422, "validation_failed")
	if n := w.count("SELECT count(*) FROM users WHERE username = 'minhanh' AND email = 'minhanh@example.com'"); n != 1 {
		t.Fatal("the email was not stored")
	}
	if a := q.do("GET", "/profiles/"+slug, nil).want(200); strings.Contains(string(a.body), "@") {
		t.Fatalf("the public profile shows the email: %s", a.body)
	}

	// A wrong name and a wrong password look the same.
	a := q.do("POST", "/auth/login", object{"username": "minhanh", "password": "wrong-one"}).want(401, "invalid_credentials")
	b := q.do("POST", "/auth/login", object{"username": "nobody", "password": "wrong-one"}).want(401, "invalid_credentials")
	if string(a.body) != string(b.body) {
		t.Fatal("answers differ")
	}
	in := q.do("POST", "/auth/login", object{"username": " MinhAnh ", "password": "nammoi2027"}).want(200)
	if c := in.header.Get("Set-Cookie"); !strings.Contains(c, "Path=/dear2027;") || !strings.Contains(c, "HttpOnly") || !strings.Contains(c, "SameSite=Lax") {
		t.Fatal(c)
	}
	q.do("POST", "/auth/logout", nil).want(204)
	q.do("GET", "/me", nil).want(401, "unauthenticated")
	p.do("GET", "/me", nil).want(200)
}

func TestLoginLock(t *testing.T) {
	w := newWorld(t)
	owner, _ := w.owner("minhanh")
	p := w.person()
	for range 5 {
		p.do("POST", "/auth/login", object{"username": "minhanh", "password": "wrong"}).want(401)
	}
	if a := p.do("POST", "/auth/login", object{"username": "minhanh", "password": "nammoi2027"}).want(429, "rate_limited"); a.header.Get("Retry-After") == "" {
		t.Fatal("no Retry-After")
	}
	// The owner, on another network, is not locked out.
	owner.do("POST", "/auth/login", object{"username": "minhanh", "password": "nammoi2027"}).want(200)
	if n := w.count("SELECT count(*) FROM rate_limits WHERE key LIKE '%minhanh%' OR key LIKE '%10.0.%'"); n != 0 {
		t.Fatal("a counter names a person")
	}
}

func TestResetIsOff(t *testing.T) {
	w := newWorld(t)
	p := w.person()
	a := p.do("POST", "/auth/register", registration("minhanh")).want(201)
	if strings.Contains(string(a.body), "recovery") {
		t.Fatalf("a recovery code in %s", a.body)
	}
	// Not through do: the path is no longer in openapi.yaml.
	req := httptest.NewRequest("POST", base+"/auth/reset", strings.NewReader("{}"))
	req.Header.Set("X-Dear-Proxy-Secret", secret)
	req.Header.Set("X-Dear-Client-IP", "10.1.0.1")
	req.Header.Set("Origin", origin)
	res := httptest.NewRecorder()
	w.app.ServeHTTP(res, req)
	if res.Code != http.StatusNotFound {
		t.Fatal(res.Code, res.Body)
	}
	w.person().do("POST", "/auth/login", object{"username": "minhanh", "password": "nammoi2027"}).want(200)
}

func TestProfile(t *testing.T) {
	w := newWorld(t)
	p, slug := w.owner("minhanh")
	greeting := strings.Repeat("ế", 90) // 270 bytes
	var got profileView
	p.do("PATCH", "/me/profile", object{"greeting": greeting, "avatar_color": "jade", "wishes_public": true}).want(200).into(&got)
	if got.Greeting != greeting || !got.WishesPublic || got.Slug != slug {
		t.Fatalf("%+v", got)
	}
	p.do("PATCH", "/me/profile", object{"greeting": greeting + "a"}).want(422)
	p.do("PATCH", "/me/profile", object{"avatar_color": "pink"}).want(422)
	p.do("PATCH", "/me/profile", object{"greeting": ""}).want(200).into(&got)
	if got.Greeting != "" || !got.WishesPublic {
		t.Fatalf("%+v", got)
	}
	// Links from before usernames became links keep working.
	w.exec("UPDATE profiles SET slug = 'minh-anh-7k2f' WHERE slug = $1", slug)
	w.person().do("GET", "/profiles/minh-anh-7k2f", nil).want(200)
	p.do("PATCH", "/me/profile", object{"display_name": "Tên Khác"}).want(200).into(&got)
	if got.Slug != "minh-anh-7k2f" {
		t.Fatal(got.Slug)
	}
	w.person().do("GET", "/profiles/khong-co", nil).want(404, "not_found")
}

func TestAnonymousMessageKeepsNoName(t *testing.T) {
	w := newWorld(t)
	owner, slug := w.owner("minhanh")
	sender := w.person()
	m := wish("Chúc ngủ đủ giấc")
	m["sender_name"] = "Tên Thật"
	sender.do("POST", "/profiles/"+slug+"/messages", m).want(204)
	if n := w.count("SELECT count(*) FROM messages m WHERE m::text LIKE '%Tên Thật%'"); n != 0 {
		t.Fatal("the name was stored")
	}
	named := object{"kind": "wish", "body": "<b>Đi Đà Lạt</b>", "anonymous": false, "sender_name": "Hà", "captcha_token": "good"}
	sender.do("POST", "/profiles/"+slug+"/messages", named).want(204)
	delete(named, "sender_name")
	sender.do("POST", "/profiles/"+slug+"/messages", named).want(422)

	page := owner.do("GET", "/me/messages", nil).want(200)
	if strings.Contains(string(page.body), "sender_key") || strings.Contains(string(page.body), "sender_net") {
		t.Fatal("technical ids in the inbox")
	}
	var got pageView
	page.into(&got)
	if len(got.Items) != 2 || got.Counts.Wishes != 2 || got.Items[0].Body != "<b>Đi Đà Lạt</b>" || *got.Items[0].SenderName != "Hà" || got.Items[1].SenderName != nil {
		t.Fatalf("%+v", got)
	}
}

func TestSendLimits(t *testing.T) {
	w := newWorld(t)
	_, slug := w.owner("minhanh")
	p := w.person()
	path := "/profiles/" + slug + "/messages"
	p.do("POST", path, wish(" \n ")).want(422)
	p.do("POST", path, wish(strings.Repeat("ữ", 281))).want(422)
	p.do("POST", path, wish(strings.Repeat("ữ", 280))).want(204) // 840 bytes, 280 characters
	bad := wish("a")
	bad["captcha_token"] = ""
	p.do("POST", path, bad).want(403, "captcha_failed")
	p.do("POST", "/profiles/khong-co/messages", wish("a")).want(404)
	for range 18 {
		p.do("POST", path, wish("a")).want(204)
	}
	p.do("POST", path, wish("a")).want(429, "rate_limited")
	w.person().do("POST", path, wish("a")).want(204)
}

func TestPublicNeedsAllThreeConditions(t *testing.T) {
	w := newWorld(t)
	owner, slug := w.owner("minhanh")
	owner.do("PATCH", "/me/profile", object{"wishes_public": true}).want(200)
	visitor := w.person()
	visitor.do("POST", "/profiles/"+slug+"/messages", wish("một")).want(204)
	visitor.do("POST", "/profiles/"+slug+"/messages", question("hai?")).want(204)
	if len(visitor.public(slug, "wish").Items) != 0 {
		t.Fatal("a new message is public")
	}
	var m messageView
	id := owner.inbox("?kind=wish").Items[0].ID
	ask := owner.inbox("?kind=question").Items[0].ID
	owner.do("PATCH", "/me/messages/"+id, object{"is_public": true}).want(200).into(&m)
	if !m.IsPublic || !m.Visible || len(visitor.public(slug, "wish").Items) != 1 {
		t.Fatalf("%+v", m)
	}
	// Chosen, but its switch is off.
	owner.do("PATCH", "/me/messages/"+ask, object{"is_public": true}).want(200).into(&m)
	if !m.IsPublic || m.Visible || len(visitor.public(slug, "question").Items) != 0 {
		t.Fatalf("%+v", m)
	}
	owner.do("PUT", "/me/messages/"+ask+"/answer", object{"answer": " Học  bơi "}).want(200)
	owner.do("PATCH", "/me/profile", object{"questions_public": true}).want(200)
	if got := visitor.public(slug, "question").Items; len(got) != 1 || got[0].Answer != "Học bơi" {
		t.Fatalf("%+v", got)
	}
	owner.do("PUT", "/me/messages/"+id+"/answer", object{"answer": "x"}).want(409, "not_a_question")
	owner.do("PUT", "/me/messages/"+ask+"/answer", object{"answer": strings.Repeat("a", 91)}).want(422)

	// The switch hides everything at once.
	owner.do("PATCH", "/me/profile", object{"wishes_public": false}).want(200)
	if len(visitor.public(slug, "wish").Items) != 0 {
		t.Fatal("still public after the switch")
	}
	owner.do("PATCH", "/me/profile", object{"wishes_public": true}).want(200)

	// A report hides it, and it cannot be shown again.
	owner.do("POST", "/me/messages/"+id+"/report", object{"reason": "nothing"}).want(422)
	owner.do("POST", "/me/messages/"+id+"/report", object{"reason": "spam", "note": "quảng cáo"}).want(200).into(&m)
	if !m.Reported || m.Visible || len(visitor.public(slug, "wish").Items) != 0 {
		t.Fatalf("%+v", m)
	}
	owner.do("PATCH", "/me/messages/"+id, object{"is_public": true}).want(409, "message_reported")

	// Dismissing it gives the choice back but publishes nothing.
	open, err := w.app.Moderation.Queries.ListOpenReports(t.Context())
	must(t, err)
	must(t, w.app.Moderation.Dismiss(t.Context(), open[0].ID))
	if len(visitor.public(slug, "wish").Items) != 0 {
		t.Fatal("dismissing published it")
	}
	owner.do("PATCH", "/me/messages/"+id, object{"is_public": true}).want(200)

	owner.do("DELETE", "/me/messages/"+id, nil).want(204)
	owner.do("DELETE", "/me/messages/"+id, nil).want(404)
}

func TestOwnershipAndSession(t *testing.T) {
	w := newWorld(t)
	owner, slug := w.owner("minhanh")
	other, _ := w.owner("khac")
	w.person().do("POST", "/profiles/"+slug+"/messages", question("bí mật?")).want(204)
	id := owner.inbox("").Items[0].ID
	if len(other.inbox("").Items) != 0 {
		t.Fatal("someone else's inbox")
	}
	for _, p := range []*person{other, w.person()} {
		status := 404
		if p != other {
			status = 401
		}
		p.do("PATCH", "/me/messages/"+id, object{"is_public": true}).want(status)
		p.do("DELETE", "/me/messages/"+id, nil).want(status)
		p.do("PUT", "/me/messages/"+id+"/answer", object{"answer": "a"}).want(status)
		p.do("POST", "/me/messages/"+id+"/audio", nil).want(status)
		p.do("POST", "/me/messages/"+id+"/block", nil).want(status)
		p.do("DELETE", "/me/messages/"+id+"/block", nil).want(status)
		p.do("POST", "/me/messages/"+id+"/report", object{"reason": "spam"}).want(status)
	}
	owner.do("PATCH", "/me/messages/not-an-id", object{"is_public": true}).want(404)
	if m := owner.inbox("").Items[0]; m.Reported || m.Blocked || m.IsPublic || m.Answer != "" {
		t.Fatalf("changed by a stranger: %+v", m)
	}
}

func TestOriginAndProxy(t *testing.T) {
	w := newWorld(t)
	p := w.person()
	for _, bad := range []string{"https://evil.example", "null", ""} {
		p.head = map[string]string{"Origin": bad}
		p.do("POST", "/auth/logout", nil).want(403, "origin_not_allowed")
	}
	p.head = map[string]string{"X-Dear-Proxy-Secret": "guess"}
	p.do("GET", "/config", nil).want(403)
	p.head = map[string]string{"X-Dear-Client-IP": ""}
	p.do("GET", "/config", nil).want(403)
	p.head = nil
	p.do("GET", "/config", nil).want(200)
}

func TestBlock(t *testing.T) {
	w := newWorld(t)
	owner, slug := w.owner("minhanh")
	path := "/profiles/" + slug + "/messages"
	sender := w.person()
	sender.do("POST", path, wish("ẩn danh")).want(204)
	named := object{"kind": "wish", "body": "có tên", "anonymous": false, "sender_name": "Hà", "captcha_token": "good"}
	sender.do("POST", path, named).want(204)

	var m messageView
	id := owner.inbox("").Items[1].ID
	owner.do("POST", "/me/messages/"+id+"/block", nil).want(200).into(&m)
	owner.do("POST", "/me/messages/"+id+"/block", nil).want(200)
	got := owner.inbox("").Items
	if !m.Blocked || got[0].Blocked {
		t.Fatal("blocking must not reveal which other messages share the sender")
	}
	sender.do("POST", path, wish("lại")).want(403, "sender_blocked")

	// Clearing cookies does not help on the first day; a stranger elsewhere is fine.
	fresh := w.person()
	fresh.ip = sender.ip
	fresh.do("POST", path, wish("cookie mới")).want(403, "sender_blocked")
	w.person().do("POST", path, wish("người khác")).want(204)
	w.exec("UPDATE blocks SET created_at = now() - interval '2 days'")
	fresh.do("POST", path, wish("cùng mạng, hôm sau")).want(204)
	sender.do("POST", path, wish("vẫn chặn")).want(403)

	owner.do("DELETE", "/me/messages/"+id+"/block", nil).want(200)
	sender.do("POST", path, wish("bỏ chặn")).want(204)
}

func TestSenderIDsAreErased(t *testing.T) {
	w := newWorld(t)
	owner, slug := w.owner("minhanh")
	sender := w.person()
	sender.do("POST", "/profiles/"+slug+"/messages", wish("cũ")).want(204)
	w.person().do("POST", "/profiles/"+slug+"/messages", wish("mới")).want(204)
	id := owner.inbox("").Items[1].ID
	w.exec("UPDATE messages SET created_at = now() - interval '29 days' WHERE id = $1", id)
	owner.do("POST", "/me/messages/"+id+"/block", nil).want(200)
	// Deleting the message must not make the ids in the block live longer.
	must(t, w.app.Moderation.Clean(t.Context(), nil))
	if w.count("SELECT count(*) FROM blocks") != 1 || w.count("SELECT count(sender_key) FROM messages") != 2 {
		t.Fatal("erased too early")
	}
	w.exec("UPDATE messages SET created_at = created_at - interval '2 days' WHERE id = $1", id)
	w.exec("UPDATE blocks SET expires_at = expires_at - interval '2 days'")
	must(t, w.app.Moderation.Clean(t.Context(), nil))
	if w.count("SELECT count(*) FROM blocks") != 0 || w.count("SELECT count(sender_key) + count(sender_net) FROM messages") != 2 {
		t.Fatal("ids kept for more than 30 days")
	}
	owner.do("POST", "/me/messages/"+id+"/block", nil).want(409, "sender_unknown")
}

func TestPaging(t *testing.T) {
	w := newWorld(t)
	owner, slug := w.owner("minhanh")
	owner.do("PATCH", "/me/profile", object{"wishes_public": true}).want(200)
	for i := range 7 {
		w.person().do("POST", "/profiles/"+slug+"/messages", wish(fmt.Sprint(i))).want(204)
	}
	w.exec("UPDATE messages SET is_public = body <> '3', created_at = date_trunc('day', now())") // equal times on purpose
	walk := func(p *person, path string) (seen []string) {
		cursor := ""
		for {
			var page pageView
			p.do("GET", path+cursor, nil).want(200).into(&page)
			for _, m := range page.Items {
				seen = append(seen, m.Body)
			}
			if page.Next == "" {
				slices.Sort(seen)
				return seen
			}
			cursor = "&cursor=" + page.Next
		}
	}
	if got := strings.Join(walk(owner, "/me/messages?limit=2"), ""); got != "0123456" {
		t.Fatal(got)
	}
	if got := strings.Join(walk(w.person(), "/profiles/"+slug+"/messages?kind=wish&limit=2"), ""); got != "012456" {
		t.Fatal(got)
	}
	var hidden string
	must(t, w.pool.QueryRow(t.Context(), "SELECT id FROM messages WHERE body = '3'").Scan(&hidden))
	w.person().do("GET", "/profiles/"+slug+"/messages?kind=wish&cursor="+hidden, nil).want(422, "invalid_cursor")
	owner.do("GET", "/me/messages?limit=51", nil).want(422)

	// The public page hides when a message arrived, so it must not hand out the real id, which holds that time.
	private := map[string]bool{}
	for _, m := range owner.inbox("").Items {
		private[m.ID] = true
	}
	page := w.person().public(slug, "wish")
	for _, m := range page.Items {
		if private[m.ID] {
			t.Fatal("the public page shows an inbox id")
		}
	}
	w.person().do("GET", "/profiles/"+slug+"/messages?kind=wish&cursor="+owner.inbox("").Items[0].ID, nil).want(422, "invalid_cursor")
}

func TestAudio(t *testing.T) {
	w := newWorld(t)
	owner, slug := w.owner("minhanh")
	ask := object{"kind": "question", "body": "Bạn muốn học gì?", "anonymous": false, "sender_name": "Linh", "captcha_token": "good"}
	for range 4 {
		w.person().do("POST", "/profiles/"+slug+"/messages", ask).want(204)
	}
	w.person().do("POST", "/profiles/"+slug+"/messages", wish("chúc")).want(204)
	items := owner.inbox("?kind=question").Items
	var wg sync.WaitGroup
	for range 4 { // several taps at once make one file
		wg.Go(func() { owner.do("POST", "/me/messages/"+items[0].ID+"/audio", nil) })
	}
	wg.Wait()
	var audio struct {
		URL      string `json:"url"`
		Duration int    `json:"duration_ms"`
	}
	owner.do("POST", "/me/messages/"+items[0].ID+"/audio", nil).want(200).into(&audio)
	if len(w.synth.texts) != 1 || w.synth.texts[0] != "Bạn muốn học gì?" || w.files.count() != 1 || audio.Duration != 1200 {
		t.Fatal(w.synth.texts, w.files.count(), audio)
	}
	if strings.Contains(audio.URL, items[0].ID) || strings.Contains(audio.URL, slug) {
		t.Fatal("the link names someone")
	}
	owner.do("POST", "/me/messages/"+owner.inbox("?kind=wish").Items[0].ID+"/audio", nil).want(409, "not_a_question")

	w.synth.err = errors.New("down")
	owner.do("POST", "/me/messages/"+items[1].ID+"/audio", nil).want(502, "tts_failed")
	w.synth.err = nil
	owner.do("POST", "/me/messages/"+items[1].ID+"/audio", nil).want(200)
	owner.do("POST", "/me/messages/"+items[2].ID+"/audio", nil).want(429, "tts_daily_limit")
	owner.do("POST", "/me/messages/"+items[0].ID+"/audio", nil).want(200) // hearing again is free

	owner.do("DELETE", "/me/messages/"+items[0].ID, nil).want(204)
	must(t, w.app.Moderation.Clean(t.Context(), w.app.Files))
	if w.files.count() != 1 {
		t.Fatal("audio outlived its message")
	}
	owner.do("DELETE", "/me", object{"password": "wrong"}).want(401)
	owner.do("DELETE", "/me", object{"password": "nammoi2027"}).want(204)
	must(t, w.app.Moderation.Clean(t.Context(), w.app.Files))
	left := w.count(`SELECT (SELECT count(*) FROM users) + (SELECT count(*) FROM sessions) + (SELECT count(*) FROM profiles)
		+ (SELECT count(*) FROM messages) + (SELECT count(*) FROM message_audio) + (SELECT count(*) FROM audio_deletions)`)
	if w.files.count() != 0 || left != 0 {
		t.Fatal("data left after deleting the account")
	}
	w.person().do("GET", "/profiles/"+slug, nil).want(404)
}

func TestAudioMonthlyQuota(t *testing.T) {
	w := newWorld(t, func(c *config.Config) { c.TTSMonthlyChars = 15 })
	owner, slug := w.owner("minhanh")
	w.person().do("POST", "/profiles/"+slug+"/messages", question("mười ký tự")).want(204)
	w.person().do("POST", "/profiles/"+slug+"/messages", question("mười ký tự")).want(204)
	items := owner.inbox("").Items
	owner.do("POST", "/me/messages/"+items[0].ID+"/audio", nil).want(200)
	owner.do("POST", "/me/messages/"+items[1].ID+"/audio", nil).want(503, "tts_unavailable")
}

func TestHealthNeedsNoSecret(t *testing.T) {
	w := newWorld(t)
	res, err := http.Get(w.server.URL + "/healthz")
	must(t, err)
	defer res.Body.Close()
	if res.StatusCode != 200 {
		t.Fatal(res.Status)
	}
}

func TestAdmin(t *testing.T) {
	w := newWorld(t)
	owner, slug := w.owner("minhanh")
	visitor := w.person()
	visitor.do("POST", "/profiles/"+slug+"/messages", wish("tin xấu")).want(204)
	visitor.do("POST", "/profiles/"+slug+"/messages", question("ổn không?")).want(204)
	for _, kind := range []string{"wish", "question"} {
		id := owner.inbox("?kind=" + kind).Items[0].ID
		owner.do("POST", "/me/messages/"+id+"/report", object{"reason": "spam", "note": "quảng cáo"}).want(200)
	}

	accounts := &account.Service{Pool: w.pool, Queries: store.New(w.pool), Passwords: security.NewPasswords(1)}
	first, err := accounts.NewAdminPassword(t.Context())
	must(t, err)
	boss := w.person()
	var me struct {
		IsAdmin bool `json:"is_admin"`
		Profile struct {
			Onboarded bool `json:"onboarded"`
		} `json:"profile"`
	}
	boss.do("POST", "/auth/login", object{"username": "admin", "password": first}).want(200).into(&me)
	if !me.IsAdmin || !me.Profile.Onboarded {
		t.Fatalf("%+v", me)
	}
	owner.do("GET", "/me", nil).want(200).into(&me)
	if me.IsAdmin {
		t.Fatal("an ordinary account is an admin")
	}

	type overview struct {
		Users     int      `json:"users"`
		Wishes    int      `json:"wishes"`
		Questions int      `json:"questions"`
		Reports   []object `json:"reports"`
	}
	look := func() (out overview) {
		boss.do("GET", "/admin/overview", nil).want(200).into(&out)
		return out
	}
	got := look()
	if got.Users != 1 || got.Wishes != 1 || got.Questions != 1 || len(got.Reports) != 2 {
		t.Fatalf("%+v", got)
	}
	// Exactly these fields: nothing about the sender or the inbox.
	r := got.Reports[0]
	if keys := slices.Sorted(maps.Keys(r)); !slices.Equal(keys, []string{"body", "id", "kind", "note", "reason", "reported_at"}) {
		t.Fatalf("fields %v", keys)
	}
	if r["body"] != "tin xấu" || r["reason"] != "spam" || r["note"] != "quảng cáo" {
		t.Fatalf("%+v", r)
	}

	bad, fine := fmt.Sprintf("/admin/reports/%v", r["id"]), fmt.Sprintf("/admin/reports/%v", got.Reports[1]["id"])
	for p, status := range map[*person]int{visitor: 401, owner: 404} {
		p.do("GET", "/admin/overview", nil).want(status)
		p.do("POST", fine+"/dismiss", nil).want(status)
		p.do("DELETE", bad+"/message", nil).want(status)
	}
	if len(look().Reports) != 2 {
		t.Fatal("changed by someone who is not an admin")
	}

	boss.do("POST", fine+"/dismiss", nil).want(204)
	boss.do("DELETE", fine+"/message", nil).want(404) // already settled, so an old page cannot delete it
	boss.do("DELETE", bad+"/message", nil).want(204)
	boss.do("DELETE", bad+"/message", nil).want(404)
	if got = look(); len(got.Reports) != 0 || got.Wishes != 0 || got.Questions != 1 {
		t.Fatalf("%+v", got)
	}
	if m := owner.inbox("?kind=question").Items[0]; m.Reported || m.Visible {
		t.Fatalf("%+v", m)
	}

	// A new password ends the old one and every session.
	second, err := accounts.NewAdminPassword(t.Context())
	must(t, err)
	boss.do("GET", "/admin/overview", nil).want(401)
	boss.do("POST", "/auth/login", object{"username": "admin", "password": first}).want(401)
	boss.do("POST", "/auth/login", object{"username": "admin", "password": second}).want(200)
}

func TestAccountsInOneBrowser(t *testing.T) {
	w := newWorld(t)
	w.owner("nam")
	w.owner("hoa")
	p := w.person()
	enter := func(username string) (id string) {
		var me struct {
			ID string `json:"id"`
		}
		p.do("POST", "/auth/login", object{"username": username, "password": "nammoi2027"}).want(200).into(&me)
		return me.ID
	}
	before := w.count("SELECT count(*) FROM sessions")
	nam := enter("nam")
	hoa := enter("hoa")
	if n := w.count("SELECT count(*) FROM sessions"); n != before+1 {
		t.Fatalf("the replaced session is still there: %d", n-before)
	}

	// A tab that still shows the first account must not touch the second one.
	p.head = map[string]string{"X-Dear-Account": nam}
	p.do("PATCH", "/me/profile", object{"display_name": "Nam"}).want(401, "account_changed")
	p.do("DELETE", "/me", object{"password": "nammoi2027"}).want(401, "account_changed")
	p.do("GET", "/me/messages", nil).want(401, "account_changed")
	p.head = map[string]string{"X-Dear-Account": hoa}
	p.do("PATCH", "/me/profile", object{"display_name": "Hoa"}).want(200)
}

func TestAdminNameTaken(t *testing.T) {
	w := newWorld(t)
	owner, _ := w.owner("admin")
	accounts := &account.Service{Pool: w.pool, Queries: store.New(w.pool), Passwords: security.NewPasswords(1)}
	if _, err := accounts.NewAdminPassword(t.Context()); err == nil {
		t.Fatal("took over an ordinary account")
	}
	owner.do("GET", "/admin/overview", nil).want(404)
	owner.do("POST", "/auth/login", object{"username": "admin", "password": "nammoi2027"}).want(200)
}

func TestResetPassword(t *testing.T) {
	w := newWorld(t)
	owner, _ := w.owner("minhanh")
	other, _ := w.owner("hoa")
	accounts := &account.Service{Pool: w.pool, Queries: store.New(w.pool), Passwords: security.NewPasswords(1)}
	password, err := accounts.ResetPassword(t.Context(), "minhanh")
	must(t, err)
	owner.do("GET", "/me", nil).want(401)
	owner.do("POST", "/auth/login", object{"username": "minhanh", "password": "nammoi2027"}).want(401, "invalid_credentials")
	owner.do("POST", "/auth/login", object{"username": "minhanh", "password": password}).want(200)
	other.do("GET", "/me", nil).want(200)

	admin, err := accounts.NewAdminPassword(t.Context())
	must(t, err)
	w.exec("INSERT INTO users (google_sub, username) VALUES ('g', 'yen')")
	for _, name := range []string{"khongco", "admin", "yen"} {
		if password, err := accounts.ResetPassword(t.Context(), name); err == nil || password != "" {
			t.Error(name, "got a password")
		}
	}
	w.person().do("POST", "/auth/login", object{"username": "admin", "password": admin}).want(200)
}

func TestChangePassword(t *testing.T) {
	w := newWorld(t)
	here, _ := w.owner("minhanh")
	there := w.person()
	login := func(p *person, password string) answer {
		return p.do("POST", "/auth/login", object{"username": "minhanh", "password": password})
	}
	login(there, "nammoi2027").want(200)
	change := func(current, next string) answer {
		return here.do("PUT", "/me/password", object{"current_password": current, "new_password": next})
	}
	change("nammoi2027", "ngan").want(422, "validation_failed")
	change("saisaisai", "matkhaumoi").want(401, "invalid_credentials")
	there.do("GET", "/me", nil).want(200)
	change("nammoi2027", "matkhaumoi").want(204)
	here.do("GET", "/me", nil).want(200)
	there.do("GET", "/me", nil).want(401)
	login(there, "nammoi2027").want(401, "invalid_credentials")
	login(there, "matkhaumoi").want(200)
	for range 5 {
		change("saisaisai", "matkhaumoi2").want(401)
	}
	change("matkhaumoi", "matkhaumoi2").want(429, "rate_limited")
	w.person().do("PUT", "/me/password", object{"current_password": "a", "new_password": "matkhaumoi"}).want(401, "unauthenticated")
}
