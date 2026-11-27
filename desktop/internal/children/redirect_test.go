package children

import (
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"
)

func TestTheTradeFollowsNoRedirectWithTheCode(t *testing.T) {
	var heard atomic.Int32
	other := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		heard.Add(1)
		w.Write([]byte(`{"key":"another-key"}`))
	}))
	defer other.Close()
	for _, status := range []int{301, 302, 303, 307, 308} {
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			http.Redirect(w, r, other.URL+"/api/key", status)
		}))
		key, err := trade(server.URL, "the-code", 5*time.Second)
		server.Close()
		if err == nil || key != "" {
			t.Errorf("a redirect %d trades the key %q", status, key)
		}
	}
	if got := heard.Load(); got != 0 {
		t.Errorf("the code went to the address of a redirect %d times", got)
	}
}
