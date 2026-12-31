// Package text cleans and measures what people type.
package text

import (
	"regexp"
	"strings"
	"unicode"
	"unicode/utf8"

	"golang.org/x/text/unicode/norm"
)

// A dot at either end is refused: the username ends the public link, and apps drop a final dot from links.
var username = regexp.MustCompile(`^[a-z0-9_][a-z0-9._]{1,47}[a-z0-9_]$`)

func ValidUsername(s string) bool { return username.MatchString(s) }

var email = regexp.MustCompile(`^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$`)

// ValidEmail catches typing mistakes. Only a message sent there can tell whether the address exists.
func ValidEmail(s string) bool { return Len(s) <= 254 && email.MatchString(s) }

// Line cleans a name or other one-line text.
func Line(s string) string { return strings.Join(strings.Fields(clean(s)), " ") }

// Block cleans a message. Line breaks stay, at most one empty line in a row.
func Block(s string) string {
	s = clean(strings.ReplaceAll(s, "\r\n", "\n"))
	for strings.Contains(s, "\n\n\n") {
		s = strings.ReplaceAll(s, "\n\n\n", "\n\n")
	}
	return strings.TrimSpace(s)
}

func clean(s string) string {
	return norm.NFC.String(strings.Map(func(r rune) rune {
		switch {
		case r == '\n' || r == '\t':
			return r
		case unicode.IsControl(r), r == utf8.RuneError,
			r == '\u200b', r == '\ufeff',
			r >= '\u202a' && r <= '\u202e', r >= '\u2066' && r <= '\u2069': // can make text read backwards
			return -1
		}
		return r
	}, s))
}

func Len(s string) int { return utf8.RuneCountInString(s) }

// Truncate keeps the first n characters.
func Truncate(s string, n int) string {
	if r := []rune(s); len(r) > n {
		return strings.TrimSpace(string(r[:n]))
	}
	return s
}

var notSlug = regexp.MustCompile(`[^a-z0-9]+`)

// Slug turns a display name into the readable half of a link: "Minh Ánh" gives "minh-anh".
func Slug(name string) string {
	s := strings.Map(func(r rune) rune {
		if unicode.Is(unicode.Mn, r) {
			return -1
		}
		return r
	}, norm.NFD.String(strings.ToLower(name)))
	s = strings.ReplaceAll(s, "đ", "d")
	s = strings.Trim(notSlug.ReplaceAllString(s, "-"), "-")
	if s == "" {
		return "ban"
	}
	return s
}
