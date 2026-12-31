package httpx

import (
	"net/http"
	"strconv"
	"uuid"
)

type Page struct {
	Limit  int
	Cursor string // id of the last message on the previous page
}

func ParsePage(r *http.Request) (Page, error) {
	p := Page{Limit: 20, Cursor: r.URL.Query().Get("cursor")}
	if v := r.URL.Query().Get("limit"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 1 || n > 50 {
			return p, Invalid(map[string]string{"limit": "Chọn từ 1 đến 50."})
		}
		p.Limit = n
	}
	if p.Cursor != "" {
		if _, err := uuid.Parse(p.Cursor); err != nil {
			return p, InvalidCursor()
		}
	}
	return p, nil
}
