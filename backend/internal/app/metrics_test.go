package app_test

import (
	"io"
	"net/http"
	"strings"
	"testing"

	"github.com/tdatIT/dear2027/backend/internal/config"
)

const metricsPassword = "a-long-password-for-prometheus"

func (w *world) metrics(username, password string) (int, string) {
	w.t.Helper()
	req, err := http.NewRequest(http.MethodGet, w.server.URL+"/dear2027/api/metrics", nil)
	must(w.t, err)
	if username != "" {
		req.SetBasicAuth(username, password)
	}
	res, err := http.DefaultClient.Do(req)
	must(w.t, err)
	defer res.Body.Close()
	body, err := io.ReadAll(res.Body)
	must(w.t, err)
	return res.StatusCode, string(body)
}

func TestMetrics(t *testing.T) {
	w := newWorld(t, func(c *config.Config) { c.MetricsUsername, c.MetricsPassword = "prometheus", metricsPassword })
	owner, slug := w.owner("minhanh")
	owner.do("GET", "/me", nil).want(200)
	w.person().do("GET", "/profiles/"+slug, nil).want(200)
	w.person().do("GET", "/profiles/nobody", nil).want(404)

	for _, login := range [][2]string{{"", ""}, {"prometheus", "wrong"}, {"admin", metricsPassword}} {
		if status, body := w.metrics(login[0], login[1]); status != 401 || strings.Contains(body, "dear2027_") {
			t.Fatalf("%v got %d", login, status)
		}
	}
	status, body := w.metrics("prometheus", metricsPassword)
	if status != 200 {
		t.Fatal(status)
	}
	for _, line := range []string{
		"dear2027_active_users ",
		"dear2027_http_requests_in_flight 0",
		`dear2027_http_requests_total{method="GET",route="/dear2027/api/v1/profiles/{slug}",status="200"} 1`,
		`dear2027_http_requests_total{method="GET",route="/dear2027/api/v1/profiles/{slug}",status="404"} 1`,
		`dear2027_http_request_errors_total{class="4xx",method="GET",route="/dear2027/api/v1/profiles/{slug}"} 1`,
		`dear2027_http_request_duration_seconds_count{method="GET",route="/dear2027/api/v1/profiles/{slug}"} 2`,
		`dear2027_db_connections{state="in_use"} `,
		`dear2027_db_connections{state="idle"} `,
		"dear2027_db_connections_max ",
		"go_goroutines ",
	} {
		if !strings.Contains(body, "\n"+line) {
			t.Errorf("missing %s", line)
		}
	}
	if strings.Contains(body, slug) || strings.Contains(body, "nobody") {
		t.Error("the metrics hold a person's link")
	}
}

func TestMetricsOffWithoutPassword(t *testing.T) {
	w := newWorld(t)
	if status, _ := w.metrics("prometheus", ""); status != 404 {
		t.Fatal(status)
	}
}
