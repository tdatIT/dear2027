// Package config reads the server's settings from environment variables.
package config

import (
	"cmp"
	"errors"
	"fmt"
	"net/url"
	"os"
	"strconv"
	"strings"
)

type Config struct {
	Production   bool
	Addr         string
	DatabaseURL  string
	PublicOrigin string // scheme and host of the web app, for example https://web.4tlab.com
	BasePath     string // where the web app lives on that host, for example /dear2027
	AppSecret    string // key for hashes of sender ids and addresses
	ProxySecret  string // shared with the Cloudflare Worker, which is the only allowed caller in production

	TurnstileSiteKey string
	TurnstileSecret  string

	GoogleIssuer       string // another one only in local tests
	GoogleClientID     string
	GoogleClientSecret string

	TTSCredentialsFile string
	TTSVoice           string
	TTSDailyPerUser    int
	TTSMonthlyChars    int

	R2Endpoint  string // host only, for example <account>.r2.cloudflarestorage.com
	R2AccessKey string
	R2SecretKey string
	R2Bucket    string

	// Emails for forgotten passwords. An empty key switches them off.
	ResendAPIKey string
	ResendURL    string // empty means Resend; another one only in local tests
	MailFrom     string

	// AvatarStoreURL is where the Worker keeps and shows profile pictures. Empty switches uploads off.
	AvatarStoreURL string

	// Basic auth for /api/metrics. An empty password switches the page off.
	MetricsUsername string
	MetricsPassword string
}

func (c Config) GoogleEnabled() bool { return c.GoogleClientID != "" && c.GoogleClientSecret != "" }

func (c Config) TTSEnabled() bool {
	return c.TTSCredentialsFile != "" && c.R2Endpoint != "" && c.R2AccessKey != "" && c.R2SecretKey != "" && c.R2Bucket != ""
}

// SecureCookies is false only when developing over plain http.
func (c Config) SecureCookies() bool { return strings.HasPrefix(c.PublicOrigin, "https://") }

// WebURL makes a link into the web app from a path that starts with a slash.
func (c Config) WebURL(path string) string { return c.PublicOrigin + c.BasePath + path }

// AvatarURL is the public link of a stored picture, or nothing.
func (c Config) AvatarURL(key *string) *string {
	if key == nil || c.AvatarStoreURL == "" {
		return nil
	}
	return new(c.AvatarStoreURL + "/" + *key)
}

func (c Config) APIPath() string { return c.BasePath + "/api/v1" }

func FromEnv() (Config, error) {
	c := Config{
		Production:         os.Getenv("APP_ENV") == "production",
		Addr:               cmp.Or(os.Getenv("ADDR"), ":8080"),
		DatabaseURL:        os.Getenv("DATABASE_URL"),
		PublicOrigin:       strings.TrimRight(cmp.Or(os.Getenv("PUBLIC_ORIGIN"), "http://localhost:5173"), "/"),
		BasePath:           strings.TrimRight(cmp.Or(os.Getenv("BASE_PATH"), "/dear2027"), "/"),
		AppSecret:          os.Getenv("APP_SECRET"),
		ProxySecret:        os.Getenv("PROXY_SECRET"),
		TurnstileSiteKey:   os.Getenv("TURNSTILE_SITE_KEY"),
		TurnstileSecret:    os.Getenv("TURNSTILE_SECRET"),
		GoogleIssuer:       cmp.Or(os.Getenv("GOOGLE_ISSUER"), "https://accounts.google.com"),
		GoogleClientID:     os.Getenv("GOOGLE_CLIENT_ID"),
		GoogleClientSecret: os.Getenv("GOOGLE_CLIENT_SECRET"),
		TTSCredentialsFile: os.Getenv("TTS_CREDENTIALS_FILE"),
		TTSVoice:           cmp.Or(os.Getenv("TTS_VOICE"), "vi-VN-Chirp3-HD-Aoede"),
		R2Endpoint:         os.Getenv("R2_ENDPOINT"),
		R2AccessKey:        os.Getenv("R2_ACCESS_KEY_ID"),
		R2SecretKey:        os.Getenv("R2_SECRET_ACCESS_KEY"),
		R2Bucket:           os.Getenv("R2_AUDIO_BUCKET"),
		ResendAPIKey:       os.Getenv("RESEND_API_KEY"),
		ResendURL:          os.Getenv("RESEND_URL"),
		MailFrom:           cmp.Or(os.Getenv("MAIL_FROM"), "Dear2027 <no-reply@mail.4tlab.com>"),
		AvatarStoreURL:     strings.TrimRight(os.Getenv("AVATAR_STORE_URL"), "/"),
		MetricsUsername:    cmp.Or(os.Getenv("METRICS_USERNAME"), "prometheus"),
		MetricsPassword:    os.Getenv("METRICS_PASSWORD"),
	}
	var errs []error
	number := func(name string, fallback int) int {
		v := os.Getenv(name)
		if v == "" {
			return fallback
		}
		n, err := strconv.Atoi(v)
		if err != nil || n < 0 {
			errs = append(errs, fmt.Errorf("%s must be a whole number", name))
		}
		return n
	}
	c.TTSDailyPerUser = number("TTS_DAILY_PER_USER", 50)
	c.TTSMonthlyChars = number("TTS_MONTHLY_CHARS", 900_000)

	if c.DatabaseURL == "" {
		errs = append(errs, errors.New("DATABASE_URL is required"))
	}
	if u, err := url.Parse(c.PublicOrigin); err != nil || u.Host == "" || u.Path != "" {
		errs = append(errs, errors.New("PUBLIC_ORIGIN must be a scheme and host without a path"))
	}
	if c.Production {
		for name, bad := range map[string]bool{
			"PUBLIC_ORIGIN must start with https://":        !c.SecureCookies(),
			"APP_SECRET needs at least 32 characters":       len(c.AppSecret) < 32,
			"PROXY_SECRET needs at least 32 characters":     len(c.ProxySecret) < 32,
			"METRICS_PASSWORD needs at least 24 characters": c.MetricsPassword != "" && len(c.MetricsPassword) < 24,
			"GOOGLE_ISSUER is only for local tests":         c.GoogleIssuer != "https://accounts.google.com",
			"RESEND_URL is only for local tests":            c.ResendURL != "",
			"TURNSTILE_SITE_KEY and _SECRET are required":   c.TurnstileSiteKey == "" || c.TurnstileSecret == "",
		} {
			if bad {
				errs = append(errs, errors.New(name))
			}
		}
	}
	c.AppSecret = cmp.Or(c.AppSecret, "development-only-secret")
	return c, errors.Join(errs...)
}
