// Package loopback is the HTTP client every request of the desktop to the server it started goes
// through: the proxy's forwards and document, the trade of the server's code, the snapshot D2 reads.
package loopback

import "net/http"

// Client reaches the server the desktop started, and nothing else: no proxy of the environment,
// and no redirect followed. A request to the server carries its key, its code or its Origin, and
// net/http keeps those on a redirect to any address; a 3xx is answered to the caller as it came,
// which none of the server's routes gives.
func Client() *http.Client {
	return &http.Client{
		Transport:     &http.Transport{Proxy: nil, DisableCompression: true},
		CheckRedirect: answerTheRedirect,
	}
}

func answerTheRedirect(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
