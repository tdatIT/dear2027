package app_test

import (
	"bytes"
	"errors"
	"image"
	"image/jpeg"
	"image/png"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/tdatIT/dear2027/backend/internal/api"
	"github.com/tdatIT/dear2027/backend/internal/avatar"
)

func picture(t *testing.T, side int) []byte {
	t.Helper()
	var b bytes.Buffer
	must(t, png.Encode(&b, image.NewNRGBA(image.Rect(0, 0, side, side))))
	return b.Bytes()
}

func TestAvatar(t *testing.T) {
	w := newWorld(t)
	w.person().do("PUT", "/me/avatar", picture(t, 8)).want(401)
	if len(w.avatars.data) != 0 {
		t.Fatal("stored a picture for a visitor")
	}
	p, _ := w.owner("minhanh")

	var one, two, none api.Profile
	p.do("PUT", "/me/avatar", picture(t, 1024)).want(200).into(&one)
	if one.AvatarUrl == nil || !strings.HasPrefix(*one.AvatarUrl, origin+"/dear2027/avatar/") || w.avatars.count() != 1 {
		t.Fatalf("avatar %v, %d stored", one.AvatarUrl, w.avatars.count())
	}
	for _, data := range w.avatars.data {
		got, err := jpeg.Decode(bytes.NewReader(data))
		must(t, err)
		if r, _, _, _ := got.At(0, 0).RGBA(); r>>8 < 250 {
			t.Fatal("transparent parts should turn white")
		}
	}
	var public api.PublicProfile
	w.person().do("GET", "/profiles/"+one.Slug, nil).want(200).into(&public)
	if public.AvatarUrl == nil || *public.AvatarUrl != *one.AvatarUrl {
		t.Fatalf("public avatar %v", public.AvatarUrl)
	}

	// What the camera hides in the file must not survive.
	var plain bytes.Buffer
	must(t, jpeg.Encode(&plain, image.NewRGBA(image.Rect(0, 0, 8, 8)), nil))
	secretive := append([]byte{0xFF, 0xD8, 0xFF, 0xE1, 0, 14}, "Exif\x00\x00GPS-10"...)
	secretive = append(secretive, plain.Bytes()[2:]...)
	p.do("PUT", "/me/avatar", secretive).want(200).into(&two)
	if *two.AvatarUrl == *one.AvatarUrl {
		t.Fatal("a new picture needs a new link")
	}
	must(t, w.app.Moderation.Clean(t.Context(), w.app.Files))
	if w.avatars.count() != 1 {
		t.Fatalf("%d stored after replacing", w.avatars.count())
	}
	for key, data := range w.avatars.data {
		if !strings.HasSuffix(*two.AvatarUrl, "/"+key) || bytes.Contains(data, []byte("GPS-10")) {
			t.Fatal("wrong picture kept, or its hidden data")
		}
	}

	p.do("DELETE", "/me/avatar", nil).want(200).into(&none)
	if none.AvatarUrl != nil {
		t.Fatal("avatar still there")
	}
	must(t, w.app.Moderation.Clean(t.Context(), w.app.Files))
	if w.avatars.count() != 0 {
		t.Fatal("removed picture still stored")
	}

	p.do("PUT", "/me/avatar", picture(t, 8)).want(200)
	_, err := w.pool.Exec(t.Context(), "DELETE FROM users")
	must(t, err)
	must(t, w.app.Moderation.Clean(t.Context(), w.app.Files))
	if w.avatars.count() != 0 {
		t.Fatal("picture outlived its account")
	}
}

func TestAvatarRefused(t *testing.T) {
	w := newWorld(t)
	p, _ := w.owner("minhanh")
	for name, body := range map[string][]byte{
		"not a picture": []byte("<svg xmlns='http://www.w3.org/2000/svg'/>"),
		"too wide":      picture(t, 1025),
		"cut off":       picture(t, 512)[:60],
		"over 2 MB":     append(picture(t, 8), make([]byte, 2<<20)...),
		"empty":         {},
	} {
		if a := p.do("PUT", "/me/avatar", body); a.status != 422 {
			t.Errorf("%s: status %d", name, a.status)
		}
	}
	w.avatars.err = errors.New("down")
	p.do("PUT", "/me/avatar", picture(t, 8)).want(502)
	var me api.Me
	p.do("GET", "/me", nil).want(200).into(&me)
	if me.Profile.AvatarUrl != nil || w.avatars.count() != 0 {
		t.Fatal("a failed upload changed the profile")
	}
	w.avatars.err = nil
	for range 14 {
		p.do("PUT", "/me/avatar", picture(t, 8)).want(200)
	}
	p.do("PUT", "/me/avatar", picture(t, 8)).want(429)
}

func TestAvatarStore(t *testing.T) {
	var got []string
	server := httptest.NewServer(http.HandlerFunc(func(rw http.ResponseWriter, r *http.Request) {
		got = append(got, r.Method+" "+r.URL.Path+" "+r.Header.Get("X-Dear-Proxy-Secret"))
		if r.Method == http.MethodPut {
			rw.WriteHeader(http.StatusNoContent)
			return
		}
		rw.WriteHeader(http.StatusForbidden)
	}))
	defer server.Close()
	s := avatar.Store{URL: server.URL + "/avatar", Secret: "hush"}
	must(t, s.Put(t.Context(), "a.jpg", []byte("x")))
	if err := s.Remove(t.Context(), "a.jpg"); err == nil {
		t.Fatal("a refused call must be an error")
	}
	if strings.Join(got, ",") != "PUT /avatar/a.jpg hush,DELETE /avatar/a.jpg hush" {
		t.Fatal(got)
	}
}
