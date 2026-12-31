// Package metrics measures the server for Prometheus and writes one log line per request.
// Neither holds an address, a link, an account or anything a person wrote.
package metrics

import (
	"crypto/sha256"
	"crypto/subtle"
	"hash/maphash"
	"log/slog"
	"net/http"
	"slices"
	"strconv"
	"sync"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/prometheus/client_golang/prometheus"
	"github.com/prometheus/client_golang/prometheus/collectors"
	"github.com/prometheus/client_golang/prometheus/promhttp"
)

const (
	// activeWindow is how long someone counts as online after their last request.
	activeWindow = 5 * time.Minute
	// maxActive keeps made-up callers from filling the memory. The gauge stops there.
	maxActive = 50_000
)

type Metrics struct {
	registry *prometheus.Registry
	inFlight prometheus.Gauge
	requests *prometheus.CounterVec
	errors   *prometheus.CounterVec
	latency  *prometheus.HistogramVec

	seed   maphash.Seed
	mu     sync.Mutex
	active map[uint64]time.Time // last request of each caller
}

func New(pool *pgxpool.Pool) *Metrics {
	m := &Metrics{
		registry: prometheus.NewRegistry(),
		inFlight: prometheus.NewGauge(prometheus.GaugeOpts{
			Name: "dear2027_http_requests_in_flight", Help: "Requests being answered right now.",
		}),
		requests: prometheus.NewCounterVec(prometheus.CounterOpts{
			Name: "dear2027_http_requests_total", Help: "Requests answered, by status code.",
		}, []string{"method", "route", "status"}),
		errors: prometheus.NewCounterVec(prometheus.CounterOpts{
			Name: "dear2027_http_request_errors_total", Help: "Requests answered with an error: 4xx (the caller's) or 5xx (ours).",
		}, []string{"method", "route", "class"}),
		latency: prometheus.NewHistogramVec(prometheus.HistogramOpts{
			Name: "dear2027_http_request_duration_seconds", Help: "Time to answer a request.",
			Buckets: []float64{.005, .01, .025, .05, .1, .25, .5, 1, 2.5, 5, 10, 30},
		}, []string{"method", "route"}),
		seed: maphash.MakeSeed(), active: map[uint64]time.Time{},
	}
	for _, class := range []string{"4xx", "5xx"} {
		m.errors.WithLabelValues("GET", "none", class) // so that the series exists before the first error
	}
	m.registry.MustRegister(
		m.inFlight, m.requests, m.errors, m.latency,
		prometheus.NewGaugeFunc(prometheus.GaugeOpts{
			Name: "dear2027_active_users", Help: "Concurrent users: different people with a request in the last 5 minutes.",
		}, func() float64 { return float64(m.countActive(time.Now())) }),
		database{pool},
		collectors.NewGoCollector(), // goroutines and Go memory
		collectors.NewProcessCollector(collectors.ProcessCollectorOpts{}), // CPU and RAM
	)
	return m
}

// Observe measures and logs every request except the paths given, which only machines call.
func (m *Metrics) Observe(skip ...string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if slices.Contains(skip, r.URL.Path) {
				next.ServeHTTP(w, r)
				return
			}
			start := time.Now()
			m.inFlight.Inc()
			defer m.inFlight.Dec()
			ww := middleware.NewWrapResponseWriter(w, r.ProtoMajor)
			next.ServeHTTP(ww, r)
			m.record(r, ww, time.Since(start))
		})
	}
}

func (m *Metrics) record(r *http.Request, w middleware.WrapResponseWriter, took time.Duration) {
	status := w.Status()
	if status == 0 {
		status = http.StatusOK
	}
	// The pattern, never the path: a path holds a person's link, and there is no end of different ones.
	route := chi.RouteContext(r.Context()).RoutePattern()
	if route == "" || status == http.StatusNotFound && route[len(route)-1] == '*' {
		route = "unknown"
	}
	method := r.Method
	switch method {
	case "GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS":
	default:
		method = "other"
	}
	m.requests.WithLabelValues(method, route, strconv.Itoa(status)).Inc()
	m.latency.WithLabelValues(method, route).Observe(took.Seconds())
	level := slog.LevelInfo
	switch {
	case status >= 500:
		m.errors.WithLabelValues(method, route, "5xx").Inc()
		level = slog.LevelError
	case status >= 400:
		m.errors.WithLabelValues(method, route, "4xx").Inc()
		level = slog.LevelWarn
	}
	slog.LogAttrs(r.Context(), level, "request",
		slog.String("method", method), slog.String("route", route), slog.Int("status", status),
		slog.Float64("duration_ms", float64(took.Microseconds())/1000), slog.Int("bytes", w.BytesWritten()),
	)
}

// Seen counts the caller as online. who is hashed with a key that is lost at every restart.
func (m *Metrics) Seen(who string) {
	key, now := maphash.String(m.seed, who), time.Now()
	m.mu.Lock()
	defer m.mu.Unlock()
	if _, known := m.active[key]; known || len(m.active) < maxActive {
		m.active[key] = now
	}
}

// Forget drops callers who have left, so that the memory shrinks even when nobody reads the metrics.
func (m *Metrics) Forget() { m.countActive(time.Now()) }

func (m *Metrics) countActive(now time.Time) int {
	m.mu.Lock()
	defer m.mu.Unlock()
	for key, last := range m.active {
		if now.Sub(last) > activeWindow {
			delete(m.active, key)
		}
	}
	return len(m.active)
}

// Handler answers Prometheus behind basic auth.
func (m *Metrics) Handler(username, password string) http.Handler {
	pages := promhttp.HandlerFor(m.registry, promhttp.HandlerOpts{})
	same := func(a, b string) int {
		x, y := sha256.Sum256([]byte(a)), sha256.Sum256([]byte(b))
		return subtle.ConstantTimeCompare(x[:], y[:])
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		u, p, _ := r.BasicAuth()
		if same(u, username)&same(p, password) != 1 {
			w.Header().Set("WWW-Authenticate", `Basic realm="metrics", charset="UTF-8"`)
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}
		pages.ServeHTTP(w, r)
	})
}

// database reports the connection pool.
type database struct{ pool *pgxpool.Pool }

var (
	dbConnections = prometheus.NewDesc("dear2027_db_connections", "Open database connections, by what they are doing.", []string{"state"}, nil)
	dbMax         = prometheus.NewDesc("dear2027_db_connections_max", "Most database connections the pool may open.", nil, nil)
	dbWaits       = prometheus.NewDesc("dear2027_db_connection_waits_total", "Times a request had to wait for a free connection.", nil, nil)
	dbWaitSeconds = prometheus.NewDesc("dear2027_db_connection_wait_seconds_total", "Time spent waiting for a free connection.", nil, nil)
)

func (database) Describe(out chan<- *prometheus.Desc) {
	out <- dbConnections
	out <- dbMax
	out <- dbWaits
	out <- dbWaitSeconds
}

func (d database) Collect(out chan<- prometheus.Metric) {
	s := d.pool.Stat()
	gauge, counter := prometheus.GaugeValue, prometheus.CounterValue
	out <- prometheus.MustNewConstMetric(dbConnections, gauge, float64(s.AcquiredConns()), "in_use")
	out <- prometheus.MustNewConstMetric(dbConnections, gauge, float64(s.IdleConns()), "idle")
	out <- prometheus.MustNewConstMetric(dbConnections, gauge, float64(s.ConstructingConns()), "opening")
	out <- prometheus.MustNewConstMetric(dbMax, gauge, float64(s.MaxConns()))
	out <- prometheus.MustNewConstMetric(dbWaits, counter, float64(s.EmptyAcquireCount()))
	out <- prometheus.MustNewConstMetric(dbWaitSeconds, counter, s.EmptyAcquireWaitTime().Seconds())
}
