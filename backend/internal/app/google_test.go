package app_test

import (
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json/v2"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/go-jose/go-jose/v4"
)

// fakeGoogle is a small OpenID Connect provider. It checks PKCE and signs real id tokens.
type fakeGoogle struct {
	*httptest.Server
	key *rsa.PrivateKey

	mu        sync.Mutex
	sub, name string
	nonce     string // overrides the right one when set
	codes     map[string]url.Values
}

var googleKey = sync.OnceValue(func() *rsa.PrivateKey {
	k, _ := rsa.GenerateKey(rand.Reader, 2048)
	return k
})

func newFakeGoogle(t *testing.T) *fakeGoogle {
	g := &fakeGoogle{key: googleKey(), codes: map[string]url.Values{}, sub: "g-1", name: "Trần Thị Ánh Nguyệt Hoàng Yến"}
	reply := func(w http.ResponseWriter, v any) {
		w.Header().Set("Content-Type", "application/json")
		_ = json.MarshalWrite(w, v)
	}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /.well-known/openid-configuration", func(w http.ResponseWriter, r *http.Request) {
		reply(w, map[string]any{
			"issuer": g.URL, "authorization_endpoint": g.URL + "/auth", "token_endpoint": g.URL + "/token", "jwks_uri": g.URL + "/keys",
			"id_token_signing_alg_values_supported": []string{"RS256"},
		})
	})
	mux.HandleFunc("GET /keys", func(w http.ResponseWriter, r *http.Request) {
		reply(w, jose.JSONWebKeySet{Keys: []jose.JSONWebKey{{Key: g.key.Public(), KeyID: "k", Algorithm: "RS256", Use: "sig"}}})
	})
	mux.HandleFunc("POST /token", func(w http.ResponseWriter, r *http.Request) {
		g.mu.Lock()
		defer g.mu.Unlock()
		asked, ok := g.codes[r.FormValue("code")]
		sum := sha256.Sum256([]byte(r.FormValue("code_verifier")))
		if !ok || asked.Get("code_challenge") != base64.RawURLEncoding.EncodeToString(sum[:]) {
			http.Error(w, "bad code", http.StatusBadRequest)
			return
		}
		delete(g.codes, r.FormValue("code"))
		nonce := asked.Get("nonce")
		if g.nonce != "" {
			nonce = g.nonce
		}
		claims, _ := json.Marshal(map[string]any{
			"iss": g.URL, "aud": "client", "sub": g.sub, "name": g.name, "nonce": nonce,
			"iat": time.Now().Unix(), "exp": time.Now().Add(time.Hour).Unix(),
		})
		signer, _ := jose.NewSigner(jose.SigningKey{Algorithm: jose.RS256, Key: g.key}, (&jose.SignerOptions{}).WithHeader("kid", "k"))
		signed, _ := signer.Sign(claims)
		token, _ := signed.CompactSerialize()
		reply(w, map[string]any{"access_token": "a", "token_type": "Bearer", "expires_in": 3600, "id_token": token})
	})
	g.Server = httptest.NewServer(mux)
	t.Cleanup(g.Close)
	return g
}

// signIn goes through Google as the given user and returns the page the browser lands on.
func (p *person) signIn(intent string) string {
	t := p.w.t
	t.Helper()
	start := p.do("GET", "/auth/google?intent="+intent, nil).want(302)
	to, err := url.Parse(start.header.Get("Location"))
	must(t, err)
	g := p.w.google
	if !strings.HasPrefix(to.String(), g.URL) {
		return to.String()
	}
	q := to.Query()
	if q.Get("redirect_uri") != origin+base+"/auth/google/callback" || q.Get("scope") != "openid profile" {
		t.Fatalf("wrong request to Google: %v", q)
	}
	g.mu.Lock()
	g.codes[q.Get("state")] = q
	g.mu.Unlock()
	back := p.do("GET", "/auth/google/callback?code="+url.QueryEscape(q.Get("state"))+"&state="+url.QueryEscape(q.Get("state")), nil).want(302)
	return strings.TrimPrefix(back.header.Get("Location"), origin+"/dear2027")
}

func TestGoogle(t *testing.T) {
	w := newWorld(t)
	p := w.person()
	if got := p.signIn("login"); got != "/dang-ky?google=moi" {
		t.Fatal(got)
	}
	var me meView
	p.do("GET", "/me", nil).want(200).into(&me)
	if me.Login != "google" || me.Username != "" || !strings.HasPrefix(me.Profile.Slug, "tran-thi-anh-nguyet-hoan-") {
		t.Fatalf("%+v", me)
	}
	if got := w.person().signIn("login"); got != "/dang-ky?google=tiep" {
		t.Fatal(got)
	}
	// The name step of the wizard renames the link, finishing the wizard freezes it.
	p.do("PATCH", "/me/profile", map[string]any{"display_name": "Yến", "onboarded": true}).want(200).into(&me.Profile)
	if !strings.HasPrefix(me.Profile.Slug, "yen-") {
		t.Fatal(me.Profile.Slug)
	}
	slug := me.Profile.Slug
	p.do("PATCH", "/me/profile", map[string]any{"display_name": "Hoàng Yến"}).want(200).into(&me.Profile)
	if me.Profile.Slug != slug || me.Profile.DisplayName != "Hoàng Yến" {
		t.Fatalf("%+v", me.Profile)
	}
	// Without a username the account is asked to choose one, even after the wizard.
	if got := w.person().signIn("login"); got != "/dang-ky?google=tiep" {
		t.Fatal(got)
	}
	w.owner("minhanh")
	choose := func(name string) answer { return p.do("PUT", "/me/username", map[string]any{"username": name}) }
	choose("Yen").want(422, "validation_failed")
	choose("minhanh").want(409, "username_taken")
	choose("hoang.yen").want(200).into(&me)
	if me.Login != "google" || me.Username != "hoang.yen" || me.Profile.Slug != "hoang.yen" {
		t.Fatalf("%+v", me)
	}
	choose("hoang.yen").want(200)
	choose("yen2027").want(409, "username_already_set")
	p.do("PUT", "/me/password", map[string]any{"current_password": "", "new_password": "nammoi2027"}).want(409, "no_password")
	for _, link := range []string{slug, "hoang.yen"} { // the shared link still opens the page and takes messages
		var page profileView
		w.person().do("GET", "/profiles/"+link, nil).want(200).into(&page)
		if page.Slug != "hoang.yen" {
			t.Fatal(link, page.Slug)
		}
		w.person().do("POST", "/profiles/"+link+"/messages", wish("a")).want(204)
	}
	if got := p.inbox(""); got.Counts.Wishes != 2 {
		t.Fatalf("%+v", got.Counts)
	}
	w.person().do("POST", "/auth/register", registration("hoang.yen")).want(409, "username_taken")
	w.person().do("POST", "/auth/login", map[string]any{"username": "hoang.yen", "password": ""}).want(401, "invalid_credentials")
	if got := w.person().signIn("login"); got != "/hop-thu" {
		t.Fatal(got)
	}

	// Deleting needs a fresh confirmation from the same Google account.
	p.do("DELETE", "/me", map[string]any{}).want(403, "reauth_required")
	w.google.sub = "g-2"
	if got := p.signIn("delete"); got != "/cai-dat?loi=google_mismatch" {
		t.Fatal(got)
	}
	p.do("DELETE", "/me", map[string]any{}).want(403, "reauth_required")
	w.google.sub = "g-1"
	if got := p.signIn("delete"); got != "/cai-dat?google=da-xac-nhan" {
		t.Fatal(got)
	}
	p.do("DELETE", "/me", map[string]any{}).want(204)
	p.do("GET", "/me", nil).want(401)
}

// Choosing a username inside the wizard leaves no old link behind: nobody has seen it.
func TestGoogleUsernameInWizard(t *testing.T) {
	w := newWorld(t)
	p := w.person()
	p.signIn("login")
	var me meView
	p.do("GET", "/me", nil).want(200).into(&me)
	first := me.Profile.Slug
	p.do("PUT", "/me/username", map[string]any{"username": "anhnguyet"}).want(200)
	p.do("PATCH", "/me/profile", map[string]any{"display_name": "Nguyệt", "onboarded": true}).want(200).into(&me.Profile)
	if me.Profile.Slug != "anhnguyet" {
		t.Fatal(me.Profile.Slug)
	}
	w.person().do("GET", "/profiles/"+first, nil).want(404, "not_found")
	user, _ := w.owner("minhanh")
	user.do("PUT", "/me/username", map[string]any{"username": "khac"}).want(409, "username_already_set")
	w.person().do("PUT", "/me/username", map[string]any{"username": "khac"}).want(401, "unauthenticated")
}

func TestGoogleRefusals(t *testing.T) {
	w := newWorld(t)
	p := w.person()
	land := func(path string) string {
		return strings.TrimPrefix(p.do("GET", path, nil).want(302).header.Get("Location"), origin+"/dear2027")
	}
	if got := land("/auth/google/callback?code=x&state=y"); got != "/dang-nhap?loi=google_failed" {
		t.Fatal(got)
	}
	to, _ := url.Parse(p.do("GET", "/auth/google", nil).want(302).header.Get("Location"))
	if got := land("/auth/google/callback?error=access_denied&state=" + to.Query().Get("state")); got != "/dang-nhap?loi=google_cancelled" {
		t.Fatal(got)
	}
	// Someone else's browser cannot finish this sign-in.
	to, _ = url.Parse(p.do("GET", "/auth/google", nil).want(302).header.Get("Location"))
	p = w.person()
	if got := land("/auth/google/callback?code=x&state=" + to.Query().Get("state")); got != "/dang-nhap?loi=google_failed" {
		t.Fatal(got)
	}
	w.google.nonce = "replayed"
	if got := p.signIn("login"); got != "/dang-nhap?loi=google_failed" {
		t.Fatal(got)
	}
	p.do("GET", "/me", nil).want(401)
}
