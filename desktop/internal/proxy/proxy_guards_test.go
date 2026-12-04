package proxy

import (
	"bufio"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
)

// ownHeaders are the headers of every answer the proxy makes itself, as gui/server.ts sets them;
// a view of the desktop's own has viewCSP for its policy.
var ownHeaders = map[string]string{
	"Content-Security-Policy":      "default-src 'none'; frame-ancestors 'none'",
	"X-Content-Type-Options":       "nosniff",
	"Referrer-Policy":              "no-referrer",
	"Cache-Control":                "no-store",
	"Cross-Origin-Resource-Policy": "same-origin",
	"X-Frame-Options":              "DENY",
}

func hasOwnHeaders(t *testing.T, what string, answer *httptest.ResponseRecorder, policy string) {
	t.Helper()
	for name, want := range ownHeaders {
		if name == "Content-Security-Policy" {
			want = policy
		}
		if got := answer.Header().Values(name); len(got) != 1 || got[0] != want {
			t.Errorf("%s: %s is %q, where %q", what, name, got, want)
		}
	}
}

// refusal is the `{error}` of a refusal of the proxy's own.
// refusedStatus is the status a refusal of the server's answer names, as its parameter says it.
func refusedStatus(answer *httptest.ResponseRecorder) string {
	var got struct{ Params struct{ Status json.Number } }
	json.Unmarshal(answer.Body.Bytes(), &got)
	return got.Params.Status.String()
}

// refusal is the code of what a refusal says; its body holds the code and the code's parameters, nothing else.
func refusal(answer *httptest.ResponseRecorder) string {
	var got map[string]json.RawMessage
	json.Unmarshal(answer.Body.Bytes(), &got)
	var code string
	if json.Unmarshal(got["error"], &code) != nil || got["params"] == nil || len(got) != 2 {
		return ""
	}
	return code
}

func TestEveryAnswerOfTheProxysOwnCarriesTheServersSixHeaders(t *testing.T) {
	p, _ := readyProxy(t)
	own := "default-src 'none'; frame-ancestors 'none'"
	hasOwnHeaders(t, "a trade", ask(p, "POST", KeyRoute, fmt.Sprintf(`{"code":%q}`, p.Code()), map[string]string{"Content-Type": "application/json"}), own)
	hasOwnHeaders(t, "a refused code", ask(p, "POST", KeyRoute, `{"code":"x"}`, map[string]string{"Content-Type": "application/json"}), own)
	hasOwnHeaders(t, "a refusal", ask(p, "GET", "/nothing", "", nil), own)
	hasOwnHeaders(t, "the style", ask(p, "GET", StyleRoute, "", nil), own)
	// The views' policy is written out: no script, the desktop's stylesheet alone, in no frame.
	view := "default-src 'none'; style-src 'self'; frame-ancestors 'none'"
	hasOwnHeaders(t, "the starting view", ask(New("system", "system", "en"), "GET", "/", "", nil), view)
	refused := httptest.NewRequest("GET", "http://wails/", nil)
	refused.Host = "evil"
	recorder := httptest.NewRecorder()
	p.ServeHTTP(recorder, refused)
	hasOwnHeaders(t, "the refused view", recorder, view)
}

func TestAnEmptyCodeNeverTrades(t *testing.T) {
	p, _ := readyProxy(t)
	empty := func() int {
		return ask(p, "POST", KeyRoute, `{"code":""}`, map[string]string{"Content-Type": "application/json"}).Code
	}
	if status := empty(); status != 403 {
		t.Errorf("an empty code before any code was given answers %d", status)
	}
	traded(t, p)
	if status := empty(); status != 403 {
		t.Errorf("an empty code once the code outstanding was traded answers %d", status)
	}
}

// failingBody gives its bytes, then fails, as a page that goes away mid-request.
type failingBody struct {
	data  string
	given bool
}

func (b *failingBody) Read(into []byte) (int, error) {
	if !b.given {
		b.given = true
		return copy(into, b.data), nil
	}
	return 0, errors.New("the page went away")
}

func TestATradeIsOnePostOfJSONHoldingTheCodeAlone(t *testing.T) {
	p, _ := readyProxy(t)
	json := map[string]string{"Content-Type": "application/json"}
	padded := func(code string, size int) string {
		body := fmt.Sprintf(`{"code":%q}`, code)
		return body + strings.Repeat(" ", size-len(body))
	}
	for _, variant := range []struct {
		name   string
		send   func(code string) *httptest.ResponseRecorder
		status int
		error  string
	}{
		{"by GET", func(code string) *httptest.ResponseRecorder {
			return ask(p, "GET", KeyRoute, fmt.Sprintf(`{"code":%q}`, code), json)
		}, 405, "request.post"},
		{"as text", func(code string) *httptest.ResponseRecorder {
			return ask(p, "POST", KeyRoute, fmt.Sprintf(`{"code":%q}`, code), map[string]string{"Content-Type": "text/plain"})
		}, 415, "request.jsonRequired"},
		{"with another key", func(code string) *httptest.ResponseRecorder {
			return ask(p, "POST", KeyRoute, fmt.Sprintf(`{"code":%q,"other":1}`, code), json)
		}, 400, "key.codeRequired"},
		{"with a code that is no text", func(string) *httptest.ResponseRecorder {
			return ask(p, "POST", KeyRoute, `{"code":1}`, json)
		}, 400, "key.codeRequired"},
		{"past its bound", func(code string) *httptest.ResponseRecorder {
			return ask(p, "POST", KeyRoute, padded(code, keyBody+1), json)
		}, 413, "request.tooLarge"},
		{"whose read fails", func(code string) *httptest.ResponseRecorder {
			request := httptest.NewRequest("POST", "http://wails"+KeyRoute, &failingBody{data: fmt.Sprintf(`{"code":%q}`, code)})
			request.Host = Host
			request.Header.Set("Content-Type", "application/json")
			recorder := httptest.NewRecorder()
			p.ServeHTTP(recorder, request)
			return recorder
		}, 400, "request.unreadable"},
	} {
		code := p.Code()
		answer := variant.send(code)
		if answer.Code != variant.status || refusal(answer) != variant.error {
			t.Errorf("a trade %s answers %d %s", variant.name, answer.Code, answer.Body)
		}
		// The variant alone was refused: the code it carried still trades.
		if again := ask(p, "POST", KeyRoute, fmt.Sprintf(`{"code":%q}`, code), json); again.Code != 200 {
			t.Errorf("after a trade %s, its code answers %d", variant.name, again.Code)
		}
	}
	if whole := ask(p, "POST", KeyRoute, padded(p.Code(), keyBody), json); whole.Code != 200 {
		t.Errorf("a trade of its bound answers %d %s", whole.Code, whole.Body)
	}
}

func TestTwoTokenHeadersAreNoToken(t *testing.T) {
	p, fake := readyProxy(t)
	token := traded(t, p)
	heard := len(fake.heardPaths())
	for _, second := range []string{token, "another"} {
		request := httptest.NewRequest("POST", "http://wails/api/answer", strings.NewReader("{}"))
		request.Host = Host
		request.Header.Set("Content-Type", "application/json")
		request.Header.Add(keyHeader, token)
		request.Header.Add(keyHeader, second)
		recorder := httptest.NewRecorder()
		p.ServeHTTP(recorder, request)
		if recorder.Code != 403 {
			t.Errorf("the token, then %q, answers %d", second, recorder.Code)
		}
	}
	if len(fake.heardPaths()) != heard {
		t.Errorf("a request with two tokens reached the server: %v", fake.heardPaths()[heard:])
	}
}

func TestTwoCallsOfOneRouteInFlightAreBothAnswered(t *testing.T) {
	p, fake := readyProxy(t)
	front := window(t, p)
	token := traded(t, p)
	fake.mu.Lock()
	fake.hold = make(chan struct{})
	hold := fake.hold
	fake.mu.Unlock()
	var once sync.Once
	release := func() { once.Do(func() { close(hold) }) }
	// Released before the servers close, which wait for the calls they hold.
	t.Cleanup(release)
	bodies := make([]string, 2)
	var done sync.WaitGroup
	for call := range bodies {
		done.Add(1)
		go func() {
			defer done.Done()
			answer, err := openStream(t, front, "/api/answer", token)
			if err != nil {
				bodies[call] = err.Error()
				return
			}
			defer answer.Body.Close()
			read, _ := io.ReadAll(answer.Body)
			bodies[call] = fmt.Sprintf("%d %s", answer.StatusCode, read)
		}()
	}
	waitFor(t, func() bool {
		count := 0
		for _, path := range fake.heardPaths() {
			if path == "/api/answer" {
				count++
			}
		}
		return count == 2
	}, "the server hears both calls")
	if live := p.Live("/api/answer"); live != 2 {
		t.Errorf("%d handlers of /api/answer live, where both calls are", live)
	}
	release()
	done.Wait()
	for call, body := range bodies {
		if body != "200 served /api/answer" {
			t.Errorf("call %d is answered %q", call+1, body)
		}
	}
}

func TestARestartRetiresThePage(t *testing.T) {
	p, fake := readyProxy(t)
	front := window(t, p)
	token := traded(t, p)
	stream, err := openStream(t, front, "/api/attention", token)
	if err != nil || stream.StatusCode != 200 {
		t.Fatalf("the stream: %v %v", stream, err)
	}
	defer stream.Body.Close()
	bufio.NewReader(stream.Body).ReadString('\n')
	p.Starting()
	waitFor(t, func() bool { return fake.live("/api/attention") == 0 && p.Live("/api/attention") == 0 }, "the page's stream ends at the restart")
	if answer := ask(p, "POST", "/api/answer", "{}", api(token)); answer.Code != 403 {
		t.Errorf("the page's token answers %d once the proxy restarts", answer.Code)
	}
}

// tradingBody is a page's body during whose read another page trades a code.
type tradingBody struct {
	during func()
	given  bool
}

func (b *tradingBody) Read(into []byte) (int, error) {
	if b.given {
		return 0, io.EOF
	}
	b.given = true
	b.during()
	return copy(into, "{}"), io.EOF
}

func TestAPageRetiredWhileItsBodyIsReadIsNotForwarded(t *testing.T) {
	p, fake := readyProxy(t)
	token := traded(t, p)
	heard := len(fake.heardPaths())
	request := httptest.NewRequest("POST", "http://wails/api/answer", &tradingBody{during: func() { traded(t, p) }})
	request.Host = Host
	for name, value := range api(token) {
		request.Header.Set(name, value)
	}
	recorder := httptest.NewRecorder()
	p.ServeHTTP(recorder, request)
	if recorder.Code != 503 || len(fake.heardPaths()) != heard {
		t.Errorf("a call of a page another page's trade retired answers %d, and reaches the server with its key: %v", recorder.Code, fake.heardPaths()[heard:])
	}
}

func TestCodesAndTokensAre32RandomBytes(t *testing.T) {
	p, _ := readyProxy(t)
	code := p.Code()
	answer := ask(p, "POST", KeyRoute, fmt.Sprintf(`{"code":%q}`, code), map[string]string{"Content-Type": "application/json"})
	var got struct{ Key string }
	json.Unmarshal(answer.Body.Bytes(), &got)
	for name, secret := range map[string]string{"the code": code, "the token": got.Key} {
		if raw, err := base64.RawURLEncoding.DecodeString(secret); err != nil || len(raw) != 32 {
			t.Errorf("%s is %q: %d bytes, %v", name, secret, len(raw), err)
		}
	}
}

func TestTheStyleIsGivenByGetAlone(t *testing.T) {
	p, _ := readyProxy(t)
	if answer := ask(p, "POST", StyleRoute, "{}", map[string]string{"Content-Type": "application/json"}); answer.Code != 405 || refusal(answer) != "request.get" {
		t.Errorf("a POST of the style answers %d %s", answer.Code, answer.Body)
	}
}

func TestAKeyWithALineEndIsNoKey(t *testing.T) {
	for _, key := range []string{"a\r\nX-Other: 1", "a\nb", "a\rb"} {
		if err := New("system", "system", "en").Ready("http://127.0.0.1:1", key); err == nil {
			t.Errorf("the key %q is taken", key)
		}
	}
}

func TestTheRoutesReadInTheirShapeAlone(t *testing.T) {
	if read, err := readRoutes(routesFile); err != nil || len(read.Page) == 0 {
		t.Fatalf("routes.json reads %v, %v", read, err)
	}
	for name, raw := range map[string]string{
		"another field":  `{"page":["/a.js"],"api":["/api/x"],"mostBody":1,"other":1}`,
		"no page":        `{"page":[],"api":["/api/x"],"mostBody":1}`,
		"no api":         `{"page":["/a.js"],"api":[],"mostBody":1}`,
		"no bound":       `{"page":["/a.js"],"api":["/api/x"],"mostBody":0}`,
		"no JSON at all": `routes`,
	} {
		if _, err := readRoutes([]byte(raw)); err == nil {
			t.Errorf("a file of routes with %s reads", name)
		}
	}
}

// goneServer is the address of a server that no longer listens.
func goneServer(t *testing.T) string {
	t.Helper()
	server := httptest.NewServer(http.NotFoundHandler())
	server.Close()
	return server.URL
}

func TestAServerThatIsGoneIsSaid(t *testing.T) {
	p := New("system", "system", "en")
	if err := p.Ready(goneServer(t), serverKey); err != nil {
		t.Fatal(err)
	}
	token := traded(t, p)
	if document := ask(p, "GET", "/", "", nil); document.Code != 502 || !strings.Contains(document.Body.String(), "could not be read") {
		t.Errorf("the document of a server that is gone is %d %s", document.Code, document.Body)
	}
	if call := ask(p, "POST", "/api/answer", "{}", api(token)); call.Code != 502 || refusal(call) != "proxy.silent" {
		t.Errorf("a call to a server that is gone is %d %s", call.Code, call.Body)
	}
}

// redirecting is a server that answers every request, with the server's six headers, by a redirect
// to another server, which counts what reaches it.
func redirecting(t *testing.T, status int) (string, *atomic.Int32) {
	t.Helper()
	var heard atomic.Int32
	other := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		heard.Add(1)
		w.Header().Set("Content-Security-Policy", serverPolicy)
		io.WriteString(w, `<html data-theme-anchor lang="fr">another server's page`)
	}))
	t.Cleanup(other.Close)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		for name, value := range ownHeaders {
			w.Header().Set(name, value)
		}
		http.Redirect(w, r, other.URL+"/stolen", status)
	}))
	t.Cleanup(server.Close)
	return server.URL, &heard
}

func TestARedirectOfTheServerIsNeitherFollowedNorHandedToThePage(t *testing.T) {
	for _, status := range []int{301, 302, 303, 307, 308} {
		origin, heard := redirecting(t, status)
		p := New("system", "system", "en")
		if err := p.Ready(origin, serverKey); err != nil {
			t.Fatal(err)
		}
		token := traded(t, p)
		for _, call := range []*httptest.ResponseRecorder{ask(p, "POST", "/api/answer", "{}", api(token)), ask(p, "GET", "/app.js", "", nil)} {
			if call.Code != 502 || call.Header().Get("Location") != "" || refusal(call) != "proxy.redirect" {
				t.Errorf("a redirect %d answers the page %d, Location %q: %s", status, call.Code, call.Header().Get("Location"), call.Body)
			}
		}
		if document := ask(p, "GET", "/", "", nil); document.Code != 502 || !strings.Contains(document.Body.String(), "could not be read") {
			t.Errorf("a redirect %d of the document answers %d %s", status, document.Code, document.Body)
		}
		if got := heard.Load(); got != 0 {
			t.Errorf("a redirect %d took the server's key elsewhere %d times", status, got)
		}
	}
}

// rawServer answers every connection with the same bytes, as node's own parser answers a request
// it refuses before any handler (`HTTP/1.1 431 …\r\nConnection: close\r\n\r\n`, and so 400 and
// 408, node 24).
func rawServer(t *testing.T, answer string) string {
	t.Helper()
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { listener.Close() })
	go func() {
		for {
			connection, err := listener.Accept()
			if err != nil {
				return
			}
			go func() {
				defer connection.Close()
				read := bufio.NewReader(connection)
				for {
					line, err := read.ReadString('\n')
					if err != nil || line == "\r\n" {
						break
					}
				}
				io.WriteString(connection, answer)
			}()
		}
	}()
	return "http://" + listener.Addr().String()
}

func TestAnAnswerNoHandlerOfTheServerMadeIsTheProxysOwn(t *testing.T) {
	for name, answer := range map[string]struct {
		raw    string
		status int
	}{
		"node's 431":               {"HTTP/1.1 431 Request Header Fields Too Large\r\nConnection: close\r\n\r\n", 431},
		"node's 400":               {"HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n", 400},
		"node's 408":               {"HTTP/1.1 408 Request Timeout\r\nConnection: close\r\n\r\n", 408},
		"a 200 without the policy": {"HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nContent-Length: 2\r\nConnection: close\r\n\r\nok", 502},
	} {
		p := New("system", "system", "en")
		if err := p.Ready(rawServer(t, answer.raw), serverKey); err != nil {
			t.Fatal(err)
		}
		token := traded(t, p)
		for what, call := range map[string]*httptest.ResponseRecorder{"a call": ask(p, "POST", "/api/answer", "{}", api(token)), "a file": ask(p, "GET", "/app.js", "", nil)} {
			if call.Code != answer.status || refusal(call) != "proxy.refused" || refusedStatus(call) != strings.Fields(answer.raw)[1] {
				t.Errorf("%s: %s answers %d %s", name, what, call.Code, call.Body)
			}
			hasOwnHeaders(t, name+": "+what, call, "default-src 'none'; frame-ancestors 'none'")
		}
	}
	document := "<!doctype html>\n<html data-theme-anchor lang=\"fr\"><body>page</body></html>\n"
	p := New("system", "system", "en")
	if err := p.Ready(rawServer(t, fmt.Sprintf("HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nContent-Length: %d\r\nConnection: close\r\n\r\n%s", len(document), document)), serverKey); err != nil {
		t.Fatal(err)
	}
	if answer := ask(p, "GET", "/", "", nil); answer.Code != 502 || answer.Header().Get("Content-Security-Policy") != viewCSP {
		t.Errorf("a document without the server's policy is served: %d %q %s", answer.Code, answer.Header().Get("Content-Security-Policy"), answer.Body)
	}
}
