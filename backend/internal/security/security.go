// Package security holds password hashing, random tokens and keyed hashes.
package security

import (
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"errors"
	"fmt"
	"strings"
	"uuid"

	"golang.org/x/crypto/argon2"
)

// Argon2id settings from the OWASP password storage guide.
const (
	argonMemory  = 19 * 1024
	argonTime    = 2
	argonThreads = 1
	saltLen      = 16
	keyLen       = 32
)

// Passwords hashes and checks passwords, a few at a time so that a rush cannot use up the memory.
type Passwords struct {
	slots chan struct{}
	dummy string
}

func NewPasswords(concurrent int) *Passwords {
	p := &Passwords{slots: make(chan struct{}, concurrent)}
	p.dummy = encode(rand.Text())
	return p
}

func encode(password string) string {
	salt := make([]byte, saltLen)
	rand.Read(salt)
	key := argon2.IDKey([]byte(password), salt, argonTime, argonMemory, argonThreads, keyLen)
	return fmt.Sprintf("$argon2id$v=%d$m=%d,t=%d,p=%d$%s$%s", argon2.Version, argonMemory, argonTime, argonThreads,
		base64.RawStdEncoding.EncodeToString(salt), base64.RawStdEncoding.EncodeToString(key))
}

func (p *Passwords) acquire(ctx context.Context) error {
	select {
	case p.slots <- struct{}{}:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

func (p *Passwords) Hash(ctx context.Context, password string) (string, error) {
	if err := p.acquire(ctx); err != nil {
		return "", err
	}
	defer func() { <-p.slots }()
	return encode(password), nil
}

// Check compares a password with a stored hash. Pass an empty hash when the account does not exist:
// it takes just as long and always fails.
func (p *Passwords) Check(ctx context.Context, password, hash string) (bool, error) {
	exists := hash != ""
	if !exists {
		hash = p.dummy
	}
	if err := p.acquire(ctx); err != nil {
		return false, err
	}
	defer func() { <-p.slots }()

	parts := strings.Split(hash, "$")
	if len(parts) != 6 {
		return false, errors.New("malformed password hash")
	}
	var memory, time uint32
	var threads uint8
	if _, err := fmt.Sscanf(parts[3], "m=%d,t=%d,p=%d", &memory, &time, &threads); err != nil {
		return false, err
	}
	salt, err := base64.RawStdEncoding.DecodeString(parts[4])
	if err != nil {
		return false, err
	}
	want, err := base64.RawStdEncoding.DecodeString(parts[5])
	if err != nil {
		return false, err
	}
	got := argon2.IDKey([]byte(password), salt, time, memory, threads, uint32(len(want)))
	return subtle.ConstantTimeCompare(got, want) == 1 && exists, nil
}

// Token makes a random value for a cookie.
func Token() string {
	b := make([]byte, 32)
	rand.Read(b)
	return base64.RawURLEncoding.EncodeToString(b)
}

// HashToken is how a session token is stored. The token is random, so a plain hash is enough.
func HashToken(token string) []byte {
	h := sha256.Sum256([]byte(token))
	return h[:]
}

// readable leaves out 0, 1, I, L, O and U, which are easy to misread.
const readable = "23456789ABCDEFGHJKMNPQRSTVWXYZ"

// RandomText picks n characters that are easy to read and type.
func RandomText(n int) string {
	out := make([]byte, 0, n)
	buf := make([]byte, 1)
	limit := byte(256 - 256%len(readable))
	for len(out) < n {
		rand.Read(buf)
		if buf[0] < limit {
			out = append(out, readable[int(buf[0])%len(readable)])
		}
	}
	return string(out)
}

// Hasher makes keyed hashes, so that a leaked database alone cannot be matched to addresses.
type Hasher struct{ secret []byte }

func NewHasher(secret string) Hasher { return Hasher{secret: []byte(secret)} }

// Sum hashes a value for one purpose; the same value under another purpose gives another hash.
func (h Hasher) Sum(purpose, value string) []byte {
	m := hmac.New(sha256.New, h.secret)
	m.Write([]byte(purpose + "\x00" + value))
	return m.Sum(nil)
}

// Sign adds a signature to a value that travels in a cookie; Verify takes it off again.
func (h Hasher) Sign(value string) string {
	return base64.RawURLEncoding.EncodeToString([]byte(value)) + "." + base64.RawURLEncoding.EncodeToString(h.Sum("cookie", value))
}

func (h Hasher) Verify(signed string) (string, bool) {
	left, right, _ := strings.Cut(signed, ".")
	value, err1 := base64.RawURLEncoding.DecodeString(left)
	mac, err2 := base64.RawURLEncoding.DecodeString(right)
	if err1 != nil || err2 != nil || !hmac.Equal(mac, h.Sum("cookie", string(value))) {
		return "", false
	}
	return string(value), true
}

// HideID turns an id into another one that says nothing about it; ShowID turns it back.
// A UUID v7 holds the time it was made, and the public page does not tell when a message arrived.
func (h Hasher) HideID(id string) (string, error) {
	u, err := uuid.Parse(id)
	if err != nil {
		return "", err
	}
	h.idCipher().Encrypt(u[:], u[:])
	return u.String(), nil
}

func (h Hasher) ShowID(hidden string) (string, error) {
	u, err := uuid.Parse(hidden)
	if err != nil {
		return "", err
	}
	h.idCipher().Decrypt(u[:], u[:])
	return u.String(), nil
}

// A UUID is exactly one AES block, and every id is different, so no mode or nonce is needed.
func (h Hasher) idCipher() cipher.Block {
	b, err := aes.NewCipher(h.Sum("public-id", ""))
	if err != nil {
		panic(err) // only for a wrong key length
	}
	return b
}
