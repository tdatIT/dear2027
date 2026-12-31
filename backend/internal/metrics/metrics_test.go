package metrics

import (
	"testing"
	"time"
)

func TestActiveUsers(t *testing.T) {
	m := New(nil)
	m.Seen("a")
	m.Seen("b")
	m.Seen("a")
	if n := m.countActive(time.Now()); n != 2 {
		t.Fatal(n)
	}
	if n := m.countActive(time.Now().Add(activeWindow + time.Second)); n != 0 {
		t.Fatal(n)
	}
}
