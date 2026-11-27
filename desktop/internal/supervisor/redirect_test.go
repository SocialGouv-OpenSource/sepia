package supervisor

import (
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"
)

func TestTheSnapshotFollowsNoRedirectWithTheKey(t *testing.T) {
	var heard atomic.Int32
	other := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		heard.Add(1)
		w.Write([]byte(`{"type":"snapshot","atWork":0}` + "\n"))
	}))
	defer other.Close()
	for _, status := range []int{301, 302, 303, 307, 308} {
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			http.Redirect(w, r, other.URL+"/api/attention", status)
		}))
		atWork, err := ReadAtWork(server.URL, "the-key-of-the-server", 5*time.Second)
		server.Close()
		if err == nil {
			t.Errorf("a redirect %d reads %d sessions at work", status, atWork)
		}
	}
	if got := heard.Load(); got != 0 {
		t.Errorf("the key went to the address of a redirect %d times", got)
	}
}
