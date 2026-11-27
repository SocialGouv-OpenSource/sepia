package loopback

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
)

// elsewhere is another server on the loopback, which counts what reaches it.
func elsewhere(t *testing.T) (*httptest.Server, *atomic.Int32) {
	t.Helper()
	var heard atomic.Int32
	other := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		heard.Add(1)
		fmt.Fprintf(w, "heard key=%q", r.Header.Get("X-Sepia-Key"))
	}))
	t.Cleanup(other.Close)
	return other, &heard
}

func TestARedirectOfTheServerIsAnsweredAndNotFollowed(t *testing.T) {
	other, heard := elsewhere(t)
	for _, status := range []int{301, 302, 303, 307, 308} {
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			http.Redirect(w, r, other.URL+"/stolen", status)
		}))
		request, _ := http.NewRequest(http.MethodPost, server.URL+"/api/answer", strings.NewReader("{}"))
		request.Header.Set("X-Sepia-Key", "the-key-of-the-server")
		answer, err := Client().Do(request)
		if err != nil {
			t.Fatalf("%d: %v", status, err)
		}
		answer.Body.Close()
		server.Close()
		if answer.StatusCode != status {
			t.Errorf("a redirect %d answers %d", status, answer.StatusCode)
		}
	}
	if got := heard.Load(); got != 0 {
		t.Errorf("the address a redirect named was reached %d times, with the server's key", got)
	}
}
