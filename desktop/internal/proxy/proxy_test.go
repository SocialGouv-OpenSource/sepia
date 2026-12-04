package proxy

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

const serverKey = "the-key-of-the-server"

// heard is a request as the fake server saw it.
type heard struct {
	method, path, rawQuery, rawPath string
	header                          http.Header
	host                            string
	// body is the request's body, read by the server but on a stream.
	body string
}

// fakeServer stands in for gui/server.ts: it sets the server's six headers on every answer, records
// each request, refuses one without its own Host and Origin, serves a document, and answers the two
// streams, of which it takes at most 8 of a kind at once, as the server does. While hold is set, an
// answer of /api/answer waits for hold to close.
type fakeServer struct {
	*httptest.Server
	mu       sync.Mutex
	requests []heard
	document string
	status   int
	streams  map[string]int
	key      string
	hold     chan struct{}
}

// serverPolicy is the policy the fake server sets on every answer, as gui/server.ts sets its own.
const serverPolicy = "default-src 'none'; script-src 'self'"

func newFakeServer(t *testing.T, key string) *fakeServer {
	t.Helper()
	fake := &fakeServer{document: "<!doctype html>\n<html data-theme-anchor lang=\"fr\">\n<head></head><body>page</body></html>\n", status: 200, streams: map[string]int{}, key: key}
	fake.Server = httptest.NewServer(http.HandlerFunc(fake.serve))
	t.Cleanup(fake.Close)
	return fake
}

func (fake *fakeServer) serve(w http.ResponseWriter, r *http.Request) {
	var body []byte
	if !streamRoutes[r.URL.Path] {
		body, _ = io.ReadAll(r.Body)
	}
	w.Header().Set("Content-Security-Policy", serverPolicy)
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Referrer-Policy", "no-referrer")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Cross-Origin-Resource-Policy", "same-origin")
	w.Header().Set("X-Frame-Options", "DENY")
	fake.mu.Lock()
	fake.requests = append(fake.requests, heard{r.Method, r.URL.Path, r.URL.RawQuery, r.URL.RawPath, r.Header.Clone(), r.Host, string(body)})
	hold := fake.hold
	fake.mu.Unlock()
	if r.Host != strings.TrimPrefix(fake.URL, "http://") || len(r.Header.Values("Origin")) > 1 || r.Header.Get("Origin") != "" && r.Header.Get("Origin") != fake.URL {
		http.Error(w, "refused", http.StatusForbidden)
		return
	}
	if strings.HasPrefix(r.URL.Path, "/api/") && (len(r.Header.Values(keyHeader)) != 1 || r.Header.Get(keyHeader) != fake.key) {
		http.Error(w, "refused", http.StatusForbidden)
		return
	}
	switch {
	case r.URL.Path == "/":
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.WriteHeader(fake.status)
		io.WriteString(w, fake.document)
	case streamRoutes[r.URL.Path]:
		fake.mu.Lock()
		if fake.streams[r.URL.Path] >= 8 {
			fake.mu.Unlock()
			http.Error(w, "too many", http.StatusTooManyRequests)
			return
		}
		fake.streams[r.URL.Path]++
		fake.mu.Unlock()
		defer func() { fake.mu.Lock(); fake.streams[r.URL.Path]--; fake.mu.Unlock() }()
		w.Header().Set("Content-Type", "application/x-ndjson")
		w.WriteHeader(200)
		for {
			if _, err := io.WriteString(w, "{\"type\":\"heartbeat\"}\n"); err != nil {
				return
			}
			w.(http.Flusher).Flush()
			select {
			case <-r.Context().Done():
				return
			case <-time.After(20 * time.Millisecond):
			}
		}
	default:
		if hold != nil && r.URL.Path == "/api/answer" {
			select {
			case <-hold:
			case <-r.Context().Done():
				return
			}
		}
		w.Header().Set("Content-Type", "text/plain")
		io.WriteString(w, "served "+r.URL.Path)
	}
}

func (fake *fakeServer) heardPaths() []string {
	fake.mu.Lock()
	defer fake.mu.Unlock()
	var paths []string
	for _, request := range fake.requests {
		paths = append(paths, request.path)
	}
	return paths
}

func (fake *fakeServer) last() heard {
	fake.mu.Lock()
	defer fake.mu.Unlock()
	return fake.requests[len(fake.requests)-1]
}

func (fake *fakeServer) live(route string) int {
	fake.mu.Lock()
	defer fake.mu.Unlock()
	return fake.streams[route]
}

// readyProxy is a proxy in front of a fake server, ready.
func readyProxy(t *testing.T) (*Proxy, *fakeServer) {
	t.Helper()
	fake := newFakeServer(t, serverKey)
	p := New("dark", "system", "en")
	if err := p.Ready(fake.URL, serverKey); err != nil {
		t.Fatal(err)
	}
	return p, fake
}

// ask is a request of the window's page, answered by the proxy.
func ask(p http.Handler, method, target string, body string, header map[string]string) *httptest.ResponseRecorder {
	request := httptest.NewRequest(method, "http://wails"+target, strings.NewReader(body))
	request.Host = Host
	for name, value := range header {
		request.Header.Set(name, value)
	}
	recorder := httptest.NewRecorder()
	p.ServeHTTP(recorder, request)
	return recorder
}

// traded is the token of a page that traded a fresh code.
func traded(t *testing.T, p *Proxy) string {
	t.Helper()
	code := p.Code()
	answer := ask(p, "POST", KeyRoute, fmt.Sprintf(`{"code":%q}`, code), map[string]string{"Content-Type": "application/json"})
	if answer.Code != 200 {
		t.Fatalf("the trade of a fresh code answers %d: %s", answer.Code, answer.Body)
	}
	var got struct{ Key string }
	json.Unmarshal(answer.Body.Bytes(), &got)
	if got.Key == "" || got.Key == serverKey {
		t.Fatalf("the trade answers %q", answer.Body)
	}
	return got.Key
}

func api(token string) map[string]string {
	return map[string]string{"Content-Type": "application/json", keyHeader: token}
}

func TestEveryRouteOfTheFileReachesTheServerAndNoOther(t *testing.T) {
	p, fake := readyProxy(t)
	token := traded(t, p)
	for _, route := range RoutesOf().Page {
		if answer := ask(p, "GET", route, "", nil); answer.Code != 200 || fake.last().path != route {
			t.Errorf("GET %s answers %d, the server heard %s", route, answer.Code, fake.last().path)
		}
		if answer := ask(p, "POST", route, "{}", api(token)); answer.Code != 405 {
			t.Errorf("POST %s answers %d", route, answer.Code)
		}
	}
	for _, route := range RoutesOf().API {
		if streamRoutes[route] {
			continue
		}
		if answer := ask(p, "POST", route, "{}", api(token)); answer.Code != 200 || fake.last().path != route {
			t.Errorf("POST %s answers %d, the server heard %s", route, answer.Code, fake.last().path)
		}
		if answer := ask(p, "GET", route, "", api(token)); answer.Code != 405 {
			t.Errorf("GET %s answers %d", route, answer.Code)
		}
		heard := len(fake.heardPaths())
		if answer := ask(p, "POST", route, "{}", api("not-the-token")); answer.Code != 403 || len(fake.heardPaths()) != heard {
			t.Errorf("POST %s with another token answers %d, and reaches the server: %v", route, answer.Code, len(fake.heardPaths()) != heard)
		}
	}
	before := len(fake.heardPaths())
	for _, route := range []string{"/api/threads", "/api/other", "/listing2.js", "/gui/server.ts", "/extensions/shared/other.ts", "/index.html.js"} {
		if answer := ask(p, "POST", route, "{}", api(token)); answer.Code != 404 {
			t.Errorf("POST %s answers %d", route, answer.Code)
		}
		if answer := ask(p, "GET", route, "", nil); answer.Code != 404 {
			t.Errorf("GET %s answers %d", route, answer.Code)
		}
	}
	if after := fake.heardPaths(); len(after) != before {
		t.Errorf("a route outside the file reached the server: %v", after[before:])
	}
}

func TestACodeIsGivenOnlyWhileReadyAndOneAtATime(t *testing.T) {
	fake := newFakeServer(t, serverKey)
	p := New("system", "system", "en")
	if code := p.Code(); code != "" {
		t.Fatalf("a starting proxy gives the code %q", code)
	}
	p.Ready(fake.URL, serverKey)
	first, second := p.Code(), p.Code()
	if first == "" || second == "" || first == second {
		t.Fatalf("codes %q and %q", first, second)
	}
	trade := func(code string) int {
		return ask(p, "POST", KeyRoute, fmt.Sprintf(`{"code":%q}`, code), map[string]string{"Content-Type": "application/json"}).Code
	}
	if status := trade(first); status != 403 {
		t.Errorf("a code a later one voided trades: %d", status)
	}
	if status := trade(second); status != 200 {
		t.Errorf("the code outstanding answers %d", status)
	}
	if status := trade(second); status != 403 {
		t.Errorf("a code trades twice: %d", status)
	}
	third := p.Code()
	p.End()
	if status := trade(third); status != 403 {
		t.Errorf("a code outstanding at the end trades: %d", status)
	}
	if code := p.Code(); code != "" {
		t.Errorf("an ended proxy gives the code %q", code)
	}
}

func TestTheKeyIsAnsweredHereUnderEverySpelling(t *testing.T) {
	p, fake := readyProxy(t)
	for _, spelling := range []string{"/api/key", "/api//key", "/api/./key", "/x/../api/key", "//api/key"} {
		code := p.Code()
		answer := ask(p, "POST", spelling, fmt.Sprintf(`{"code":%q}`, code), map[string]string{"Content-Type": "application/json"})
		if answer.Code != 200 || strings.Contains(answer.Body.String(), serverKey) {
			t.Errorf("%s answers %d %s", spelling, answer.Code, answer.Body)
		}
	}
	for _, path := range fake.heardPaths() {
		if strings.Contains(path, "key") {
			t.Errorf("the server heard %s", path)
		}
	}
}

func TestAnotherHostOrOriginIsRefused(t *testing.T) {
	p, fake := readyProxy(t)
	for name, header := range map[string]map[string]string{"another origin": {"Origin": "http://127.0.0.1:1"}, "the server's origin": {"Origin": fake.URL}, "a null origin": {"Origin": "null"}} {
		if answer := ask(p, "GET", "/app.js", "", header); answer.Code != 403 {
			t.Errorf("%s answers %d", name, answer.Code)
		}
	}
	twice := httptest.NewRequest("GET", "http://wails/app.js", nil)
	twice.Host = Host
	twice.Header.Add("Origin", PageOrigin)
	twice.Header.Add("Origin", PageOrigin)
	recorder := httptest.NewRecorder()
	p.ServeHTTP(recorder, twice)
	if recorder.Code != 403 {
		t.Errorf("two origins answer %d", recorder.Code)
	}
	if answer := ask(p, "GET", "/app.js", "", map[string]string{"Origin": PageOrigin}); answer.Code != 200 {
		t.Errorf("the window's origin answers %d", answer.Code)
	}
	for _, host := range []string{"127.0.0.1", "wails:80", "evil", ""} {
		for _, target := range []string{"/", "/app.js"} {
			request := httptest.NewRequest("GET", "http://wails"+target, nil)
			request.Host = host
			recorder := httptest.NewRecorder()
			p.ServeHTTP(recorder, request)
			if recorder.Code != 403 {
				t.Errorf("host %q on %s answers %d", host, target, recorder.Code)
			}
			if target == "/" && !strings.HasPrefix(recorder.Header().Get("Content-Type"), "text/html") {
				t.Errorf("a refusal on / is %q", recorder.Header().Get("Content-Type"))
			}
		}
	}
}

func TestThePathIsRebuiltAndOnlyTwoHeadersGoOn(t *testing.T) {
	p, fake := readyProxy(t)
	token := traded(t, p)
	request := httptest.NewRequest("POST", "http://wails/api/%61nswer?x=1", strings.NewReader("{}"))
	request.Host = Host
	for name, value := range map[string]string{"Content-Type": "application/json", "Accept": "application/x-ndjson", keyHeader: token, "Cookie": "a=b", "Referer": "wails://wails/", "Sec-Fetch-Site": "same-origin", "X-Other": "1", "Authorization": "x"} {
		request.Header.Set(name, value)
	}
	recorder := httptest.NewRecorder()
	p.ServeHTTP(recorder, request)
	if recorder.Code != 200 {
		t.Fatalf("answered %d: %s", recorder.Code, recorder.Body)
	}
	got := fake.last()
	if got.path != "/api/answer" || got.rawQuery != "" || got.rawPath != "" {
		t.Errorf("the server heard %q ? %q (raw %q)", got.path, got.rawQuery, got.rawPath)
	}
	for _, name := range []string{"Cookie", "Referer", "Sec-Fetch-Site", "X-Other", "Authorization"} {
		if got.header.Get(name) != "" {
			t.Errorf("%s went on: %q", name, got.header.Get(name))
		}
	}
	if got.header.Get("Content-Type") != "application/json" || got.header.Get("Accept") != "application/x-ndjson" {
		t.Errorf("the type and accept went on as %q, %q", got.header.Get("Content-Type"), got.header.Get("Accept"))
	}
	if values := got.header.Values(keyHeader); len(values) != 1 || values[0] != serverKey {
		t.Errorf("the server's key went on as %q", values)
	}
	if values := got.header.Values("Origin"); len(values) != 1 || values[0] != fake.URL {
		t.Errorf("the server's origin went on as %q", values)
	}
	if got.host != strings.TrimPrefix(fake.URL, "http://") {
		t.Errorf("the host went on as %q", got.host)
	}
	if file := ask(p, "GET", "/app.js", "", map[string]string{keyHeader: token}); file.Code != 200 || fake.last().header.Get(keyHeader) != "" {
		t.Errorf("a file of the page carried the key: %q", fake.last().header.Get(keyHeader))
	}
}

func TestOnlyTheDocumentMayEndInASlash(t *testing.T) {
	p, fake := readyProxy(t)
	token := traded(t, p)
	before := len(fake.heardPaths())
	for _, target := range []string{"/api/answer/", "/app.js/", "/x/", "/index.html", "/x/index.html", "//"} {
		if answer := ask(p, "POST", target, "{}", api(token)); answer.Code != 403 {
			t.Errorf("POST %s answers %d", target, answer.Code)
		}
		if answer := ask(p, "GET", target, "", nil); answer.Code != 403 {
			t.Errorf("GET %s answers %d", target, answer.Code)
		}
	}
	if after := fake.heardPaths(); len(after) != before {
		t.Errorf("the server heard %v", after[before:])
	}
}

func TestTheDocumentOfEachStateIsAViewOrTheServersThemed(t *testing.T) {
	fake := newFakeServer(t, serverKey)
	p := New("dark", "system", "en")
	view := func(state string) *httptest.ResponseRecorder {
		answer := ask(p, "GET", "/", "", nil)
		if !strings.HasPrefix(answer.Header().Get("Content-Type"), "text/html") || strings.Contains(strings.ToLower(answer.Body.String()), "<script") {
			t.Errorf("%s: / is %q with a script, or no HTML: %s", state, answer.Header().Get("Content-Type"), answer.Body)
		}
		if answer.Header().Get("Cache-Control") != "no-store" {
			t.Errorf("%s: / may be stored", state)
		}
		return answer
	}
	starting := view("starting")
	if starting.Code != 200 || !strings.Contains(starting.Body.String(), "Sepia is starting") || starting.Header().Get("Content-Security-Policy") != viewCSP || !strings.Contains(starting.Body.String(), `data-theme="dark"`) {
		t.Errorf("starting: %d %q %s", starting.Code, starting.Header().Get("Content-Security-Policy"), starting.Body)
	}
	p.Ready(fake.URL, serverKey)
	ready := ask(p, "GET", "/", "", nil)
	if ready.Code != 200 || strings.Count(ready.Body.String(), `<html data-theme="dark" data-language="system" data-language-system="en" lang="fr">`) != 1 || strings.Count(ready.Body.String(), "<html") != 1 {
		t.Errorf("ready: %d %s", ready.Code, ready.Body)
	}
	if ready.Header().Get("Content-Security-Policy") != serverPolicy {
		t.Errorf("the server's policy became %q", ready.Header().Get("Content-Security-Policy"))
	}
	if ready.Header().Get("Content-Length") != "" {
		t.Errorf("the server's length went on: %q", ready.Header().Get("Content-Length"))
	}
	p.SetTheme("light")
	if again := ask(p, "GET", "/", "", nil); !strings.Contains(again.Body.String(), `data-theme="light"`) {
		t.Errorf("the theme kept is not the next document's: %s", again.Body)
	}
	for name, document := range map[string]string{"no anchor": "<html><body>x</body></html>", "the language alone": "<html lang=\"fr\"><body>x</body></html>", "the anchor after the language": "<html lang=\"fr\" data-theme-anchor><body>x</body></html>", "two anchors": "<html data-theme-anchor lang=\"fr\"><html data-theme-anchor lang=\"fr\">", "a document too long": "<html data-theme-anchor lang=\"fr\">" + strings.Repeat("x", MostDocument)} {
		fake.document = document
		if answer := view(name); answer.Code != 502 || !strings.Contains(answer.Body.String(), "could not be read") {
			t.Errorf("%s: %d %s", name, answer.Code, answer.Body)
		}
	}
	fake.document, fake.status = "<html data-theme-anchor lang=\"fr\">", 404
	if answer := view("a 404 of the server"); answer.Code != 502 {
		t.Errorf("a 404 of the server is %d", answer.Code)
	}
	p.End()
	if ended := view("ended"); ended.Code != 200 || !strings.Contains(ended.Body.String(), "interface stopped") {
		t.Errorf("ended: %d %s", ended.Code, ended.Body)
	}
	if posted := ask(p, "POST", "/", "{}", nil); posted.Code != 405 || !strings.HasPrefix(posted.Header().Get("Content-Type"), "text/html") {
		t.Errorf("a POST of / is %d %q", posted.Code, posted.Header().Get("Content-Type"))
	}
}

func TestTheRealDocumentIsThemedOnce(t *testing.T) {
	index, err := os.ReadFile(filepath.Join("..", "..", "..", "gui", "page", "index.html"))
	if err != nil {
		t.Fatal(err)
	}
	p, fake := readyProxy(t)
	fake.document = string(index)
	answer := ask(p, "GET", "/", "", nil)
	if answer.Code != 200 || answer.Body.String() != strings.Replace(string(index), Anchor, `<html data-theme="dark" data-language="system" data-language-system="en"`, 1) {
		t.Errorf("the page's document answers %d: %.300s", answer.Code, answer.Body)
	}
}

func TestEveryAnswerOfTheProxysOwnIsNotStored(t *testing.T) {
	p, _ := readyProxy(t)
	for name, answer := range map[string]*httptest.ResponseRecorder{
		"the style":  ask(p, "GET", StyleRoute, "", nil),
		"a trade":    ask(p, "POST", KeyRoute, fmt.Sprintf(`{"code":%q}`, p.Code()), map[string]string{"Content-Type": "application/json"}),
		"a refusal":  ask(p, "GET", "/nothing", "", nil),
		"a bad code": ask(p, "POST", KeyRoute, `{"code":"x"}`, map[string]string{"Content-Type": "application/json"}),
	} {
		if answer.Header().Get("Cache-Control") != "no-store" {
			t.Errorf("%s may be stored", name)
		}
	}
	if style := ask(p, "GET", StyleRoute, "", nil); style.Code != 200 || style.Header().Get("Content-Type") != "text/css; charset=utf-8" {
		t.Errorf("the style answers %d %q", style.Code, style.Header().Get("Content-Type"))
	}
}

func TestATradeRetiresThePageBefore(t *testing.T) {
	p, _ := readyProxy(t)
	first := traded(t, p)
	if answer := ask(p, "POST", "/api/answer", "{}", api(first)); answer.Code != 200 {
		t.Fatalf("the first page's token answers %d", answer.Code)
	}
	second := traded(t, p)
	if answer := ask(p, "POST", "/api/answer", "{}", api(first)); answer.Code != 403 {
		t.Errorf("a retired token answers %d", answer.Code)
	}
	if answer := ask(p, "POST", "/api/answer", "{}", api(second)); answer.Code != 200 {
		t.Errorf("the second page's token answers %d", answer.Code)
	}
}

// window is a front of the proxy over HTTP, as Wails is one: the page's requests carry the host
// `wails`, and a stream the page left is never closed by the front.
func window(t *testing.T, p *Proxy) *httptest.Server {
	front := httptest.NewServer(p)
	t.Cleanup(front.Close)
	return front
}

func openStream(t *testing.T, front *httptest.Server, route, token string) (*http.Response, error) {
	request, _ := http.NewRequest("POST", front.URL+route, strings.NewReader("{}"))
	request.Host = Host
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set(keyHeader, token)
	return front.Client().Do(request)
}

func TestTenReopeningsGiveNo429(t *testing.T) {
	p, fake := readyProxy(t)
	front := window(t, p)
	var left []*http.Response
	defer func() {
		for _, answer := range left {
			answer.Body.Close()
		}
	}()
	current := map[string]*bufio.Reader{}
	for reopening := 1; reopening <= 10; reopening++ {
		token := traded(t, p)
		for _, route := range []string{"/api/attention", "/api/events"} {
			answer, err := openStream(t, front, route, token)
			if err != nil || answer.StatusCode != 200 {
				t.Fatalf("reopening %d: %s answers %v %v", reopening, route, answer, err)
			}
			// The page that reloads leaves its streams; only the proxy ends them.
			left = append(left, answer)
			current[route] = bufio.NewReader(answer.Body)
			if _, err := current[route].ReadString('\n'); err != nil {
				t.Fatalf("reopening %d: %s gives no first line: %v", reopening, route, err)
			}
		}
	}
	// The streams of the pages before end, and the current page's stand: the server holds one
	// stream of each kind, the proxy one handler of each, and the current page still reads its own.
	settled := func() bool {
		return fake.live("/api/attention") <= 1 && fake.live("/api/events") <= 1 && p.Live("/api/attention") <= 1 && p.Live("/api/events") <= 1
	}
	deadline := time.Now().Add(5 * time.Second)
	for !settled() && time.Now().Before(deadline) {
		time.Sleep(10 * time.Millisecond)
	}
	for _, route := range []string{"/api/attention", "/api/events"} {
		if fake.live(route) != 1 || p.Live(route) != 1 {
			t.Errorf("%s: the server holds %d streams and the proxy %d handlers, where the current page's is the one left", route, fake.live(route), p.Live(route))
		}
		if _, err := current[route].ReadString('\n'); err != nil {
			t.Errorf("%s: the current page's stream ended: %v", route, err)
		}
	}
}

// hostBody is the page's body as net/http's server hands it to a handler: its bytes and its end in
// one read, its end again until the host takes the body away at the answer's first write, and an
// error after. A read past the end waits for the host's take, which makes certain the interleaving
// a loaded machine gives the race between that read and the answer.
type hostBody struct {
	data      []byte
	given     atomic.Bool
	taken     chan struct{}
	take      sync.Once
	afterward atomic.Int32
}

func (b *hostBody) Read(p []byte) (int, error) {
	if !b.given.Swap(true) {
		return copy(p, b.data), io.EOF
	}
	<-b.taken
	b.afterward.Add(1)
	return 0, http.ErrBodyReadAfterClose
}

func (b *hostBody) Close() error { return nil }

// takeAway is the host taking the body away.
func (b *hostBody) takeAway() { b.take.Do(func() { close(b.taken) }) }

// hostWriter is the host's answer to the page: what the handler writes reaches the page through a
// pipe, and the host takes the page's body away at the answer's first write, as net/http's server
// does.
type hostWriter struct {
	header http.Header
	body   *hostBody
	page   *io.PipeWriter
}

func (w *hostWriter) Header() http.Header { return w.header }
func (w *hostWriter) WriteHeader(int)     { w.body.takeAway() }
func (w *hostWriter) Write(b []byte) (int, error) {
	w.body.takeAway()
	return w.page.Write(b)
}
func (w *hostWriter) Flush() {}

func TestAStreamOutlivesTheHostTakingThePagesBodyAway(t *testing.T) {
	p, fake := readyProxy(t)
	token := traded(t, p)
	body := &hostBody{data: []byte("{}"), taken: make(chan struct{})}
	request := httptest.NewRequest("POST", "http://wails/api/attention", body)
	request.Host = Host
	request.ContentLength = int64(len(body.data))
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set(keyHeader, token)
	page, written := io.Pipe()
	returned := make(chan struct{})
	go func() {
		p.ServeHTTP(&hostWriter{header: http.Header{}, body: body, page: written}, request)
		written.Close()
		close(returned)
	}()
	done := make(chan struct{})
	defer func() {
		p.End()
		close(done)
		body.takeAway()
		page.Close()
		<-returned
	}()
	lines := make(chan error)
	go func() {
		read := bufio.NewReader(page)
		for {
			_, err := read.ReadString('\n')
			select {
			case lines <- err:
			case <-done:
				return
			}
			if err != nil {
				return
			}
		}
	}()
	for line := 1; line <= 5; line++ {
		select {
		case err := <-lines:
			if err != nil {
				t.Fatalf("the stream ends at its line %d once the host took the page's body away: %v", line, err)
			}
		case <-time.After(5 * time.Second):
			t.Fatalf("the stream gives no line %d within 5 s", line)
		}
	}
	if afterward := body.afterward.Load(); afterward != 0 {
		t.Errorf("the page's body is read %d times once the answer started", afterward)
	}
	if fake.live("/api/attention") != 1 || p.Live("/api/attention") != 1 {
		t.Errorf("the server holds %d attention streams and the proxy %d handlers, where the page's is live", fake.live("/api/attention"), p.Live("/api/attention"))
	}
}

// brokenBody gives some bytes, then fails.
type brokenBody struct{ given bool }

func (b *brokenBody) Read(p []byte) (int, error) {
	if !b.given {
		b.given = true
		return copy(p, `{"x":`), nil
	}
	return 0, errors.New("the page went away")
}

func TestThePagesBodyIsReadWholeWithinItsBound(t *testing.T) {
	p, fake := readyProxy(t)
	token := traded(t, p)
	heard := len(fake.heardPaths())
	past := ask(p, "POST", "/api/answer", strings.Repeat("x", int(RoutesOf().MostBody)+1), api(token))
	if past.Code != 413 || len(fake.heardPaths()) != heard {
		t.Errorf("a body past the bound answers %d, and reaches the server: %v", past.Code, len(fake.heardPaths()) != heard)
	}
	request := httptest.NewRequest("POST", "http://wails/api/answer", &brokenBody{})
	request.Host = Host
	for name, value := range api(token) {
		request.Header.Set(name, value)
	}
	broken := httptest.NewRecorder()
	p.ServeHTTP(broken, request)
	if broken.Code != 400 || len(fake.heardPaths()) != heard {
		t.Errorf("a body that cannot be read answers %d, and reaches the server: %v", broken.Code, len(fake.heardPaths()) != heard)
	}
	if whole := ask(p, "POST", "/api/answer", `{"answer":"oui"}`, api(token)); whole.Code != 200 || fake.last().path != "/api/answer" || fake.last().body != `{"answer":"oui"}` {
		t.Errorf("a body within the bound answers %d, and the server is handed %q", whole.Code, fake.last().body)
	}
}

// heldWriter is a response writer that blocks every write once it has written, until it is closed,
// as a pipe WebKit stops reading blocks: then it fails, as such a pipe fails once WebKit lets it go.
type heldWriter struct {
	header  http.Header
	wrote   atomic.Bool
	blocked atomic.Bool
	closed  chan struct{}
}

func (w *heldWriter) Header() http.Header { return w.header }
func (w *heldWriter) WriteHeader(int)     {}
func (w *heldWriter) Write(b []byte) (int, error) {
	if w.wrote.Swap(true) {
		w.blocked.Store(true)
		<-w.closed
		return 0, errors.New("broken pipe")
	}
	return len(b), nil
}

func TestAReplacedStreamHandlerReturnsOnceItsWriterIsClosed(t *testing.T) {
	p, _ := readyProxy(t)
	token := traded(t, p)
	held := &heldWriter{header: http.Header{}, closed: make(chan struct{})}
	request := httptest.NewRequest("POST", "http://wails/api/events", strings.NewReader("{}"))
	request.Host = Host
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set(keyHeader, token)
	returned := make(chan struct{})
	go func() {
		p.ServeHTTP(held, request)
		close(returned)
	}()
	waitFor(t, func() bool { return held.blocked.Load() }, "the first stream is held in a write")
	front := window(t, p)
	second, err := openStream(t, front, "/api/events", token)
	if err != nil || second.StatusCode != 200 {
		t.Fatalf("the second stream: %v %v", second, err)
	}
	defer second.Body.Close()
	bufio.NewReader(second.Body).ReadString('\n')
	if live := p.Live("/api/events"); live != 2 {
		t.Errorf("%d handlers live, where the held one and the new one are", live)
	}
	close(held.closed)
	select {
	case <-returned:
	case <-time.After(5 * time.Second):
		t.Fatal("the replaced handler did not return once its writer was closed")
	}
	waitFor(t, func() bool { return p.Live("/api/events") == 1 }, "one handler live")
}

func waitFor(t *testing.T, condition func() bool, what string) {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for !condition() {
		if time.Now().After(deadline) {
			t.Fatalf("not within 5 s: %s", what)
		}
		time.Sleep(5 * time.Millisecond)
	}
}

func TestEachReadyInstallsItsServerAndEndedDropsIt(t *testing.T) {
	first := newFakeServer(t, "first-key")
	second := newFakeServer(t, "second-key")
	p := New("system", "system", "en")
	if err := p.Ready(first.URL, "first-key"); err != nil {
		t.Fatal(err)
	}
	front := window(t, p)
	token := traded(t, p)
	stream, err := openStream(t, front, "/api/attention", token)
	if err != nil || stream.StatusCode != 200 {
		t.Fatalf("the stream: %v %v", stream, err)
	}
	defer stream.Body.Close()
	if answer := ask(p, "POST", "/api/answer", "{}", api(token)); answer.Code != 200 {
		t.Fatalf("the first server answers %d", answer.Code)
	}
	p.End()
	if answer := ask(p, "POST", "/api/answer", "{}", api(token)); answer.Code != 403 {
		t.Errorf("an ended proxy answers the page's token %d", answer.Code)
	}
	if answer := ask(p, "GET", "/app.js", "", nil); answer.Code != 503 {
		t.Errorf("an ended proxy answers a file %d", answer.Code)
	}
	waitFor(t, func() bool { return first.live("/api/attention") == 0 }, "the ended page's stream ends")
	if err := p.Ready(second.URL, "second-key"); err == nil {
		t.Error("an ended proxy takes a server without a restart")
	}
	p.Starting()
	if err := p.Ready(second.URL, "second-key"); err != nil {
		t.Fatal(err)
	}
	if answer := ask(p, "POST", "/api/answer", "{}", api(token)); answer.Code == 200 {
		t.Errorf("the token of the page before the restart answers %d", answer.Code)
	}
	before := len(first.heardPaths())
	renewed := traded(t, p)
	if answer := ask(p, "POST", "/api/answer", "{}", api(renewed)); answer.Code != 200 || second.last().header.Get(keyHeader) != "second-key" {
		t.Errorf("the restarted server answers %d with key %q", answer.Code, second.last().header.Get(keyHeader))
	}
	if len(first.heardPaths()) != before {
		t.Error("the server that ended is reached after the restart")
	}
}

func TestAStreamThePageOpensAgainEndsTheOneBefore(t *testing.T) {
	p, fake := readyProxy(t)
	front := window(t, p)
	token := traded(t, p)
	var left []*http.Response
	defer func() {
		for _, answer := range left {
			answer.Body.Close()
		}
	}()
	for opening := 1; opening <= 10; opening++ {
		answer, err := openStream(t, front, "/api/attention", token)
		if err != nil || answer.StatusCode != 200 {
			t.Fatalf("opening %d answers %v %v", opening, answer, err)
		}
		left = append(left, answer)
		bufio.NewReader(answer.Body).ReadString('\n')
	}
	waitFor(t, func() bool { return fake.live("/api/attention") <= 1 }, "the server holds no attention stream but the last the page opened")
}

func TestReadyTakesALoopbackServerAndAKey(t *testing.T) {
	for _, origin := range []string{"http://example.com:1", "http://127.0.0.1", "https://127.0.0.1:1", "http://127.0.0.1:1/", "http://127.0.0.2:1"} {
		if err := New("system", "system", "en").Ready(origin, serverKey); err == nil {
			t.Errorf("%s is taken", origin)
		}
	}
	if err := New("system", "system", "en").Ready("http://127.0.0.1:1", ""); err == nil {
		t.Error("a server without a key is taken")
	}
	if New("blue", "system", "en").theme != "system" {
		t.Error("a theme out of shape is kept")
	}
	if err := New("system", "system", "en").SetTheme("blue"); err == nil {
		t.Error("a theme out of shape is set")
	}
}

func TestAStreamOfAnotherPageIsNotTaken(t *testing.T) {
	p, _ := readyProxy(t)
	token := traded(t, p)
	_ = token
	request := httptest.NewRequest("POST", "http://wails/api/events", strings.NewReader("{}"))
	request.Host = Host
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set(keyHeader, "forged")
	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	recorder := httptest.NewRecorder()
	p.ServeHTTP(recorder, request.WithContext(ctx))
	if recorder.Code != 403 {
		t.Errorf("a forged token opens a stream: %d", recorder.Code)
	}
}
