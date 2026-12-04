// Package proxy is what the window's requests go through on their way to the one server of the
// user's interface the desktop supervises. The page is the window's main frame, at
// `wails://wails/`; Wails hands every request of that frame to this handler.
//
// The proxy has three states. While the server starts (starting) and once it has ended (ended),
// `/` is a view of the desktop's own, with no script. Once the server has printed its address
// and the desktop has traded its code (ready), `/` is the server's document, read whole and
// given the theme the desktop keeps, and the page's files and API reach the server. The server's
// origin and key are installed at each entry into ready and dropped at ended.
//
// The page never holds the server's key: it trades a one-time code the desktop gives it (`Code`)
// at /api/key for a token of its own, answered here and never forwarded, and the proxy puts the
// key in. Only the files of the page and the routes of its API (routes.json, held against
// gui/server.ts) reach the server, rebuilt from the cleaned path. The proxy serves one page at a
// time: a page that trades a code is the window's page, and the one before it loses its token
// and its streams.
package proxy

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/subtle"
	"embed"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"html"
	"io"
	"net/http"
	"path"
	"regexp"
	"strings"
	"sync"
	"time"

	"sepia/carrier/instance"
	"sepia/desktop/internal/loopback"
)

//go:embed routes.json
var routesFile []byte

//go:embed views
var views embed.FS

// Routes are the routes the proxy forwards: the files of the page (`page`, PAGE of gui/server.ts
// but `/`), by GET, and the routes of its API (`api`, ROUTES but /api/key, answered here, and
// /api/threads, which the page never asks for), by POST with the page's token. `mostBody` bounds
// the bytes of a body the proxy reads whole before it forwards it: the server's largest bound
// (COMMAND_BODY_LIMIT, in UTF-16 units) at three bytes of UTF-8 a unit, so the proxy refuses no
// body the server takes.
type Routes struct {
	Page     []string `json:"page"`
	API      []string `json:"api"`
	MostBody int64    `json:"mostBody"`
}

// routes is routes.json, read once.
var routes = func() Routes {
	read, err := readRoutes(routesFile)
	if err != nil {
		panic(err.Error())
	}
	return read
}()

// readRoutes reads a file of routes: its three fields and no other, none empty.
func readRoutes(raw []byte) (Routes, error) {
	var read Routes
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&read); err != nil || len(read.Page) == 0 || len(read.API) == 0 || read.MostBody <= 0 {
		return Routes{}, fmt.Errorf("routes.json does not read: %v", err)
	}
	return read, nil
}

// RoutesOf is routes.json as the proxy reads it.
func RoutesOf() Routes { return routes }

// The window's origin, and the paths the proxy answers itself.
const (
	Host       = "wails"
	PageOrigin = "wails://wails"
	KeyRoute   = "/api/key"
	StyleRoute = "/sepia-desktop.css"
)

// Anchor is the start of the root of a document (gui/page/index.html and the views) the theme and
// the choice of language are written in the place of, once: an attribute of its own, first on the tag, so that the document's
// language, or any other attribute of its root, plays no part.
const Anchor = `<html data-theme-anchor`

const (
	// MostDocument bounds the server's document the proxy reads whole: the server reads its own
	// at most 512 000 bytes.
	MostDocument = 1 << 20
	keyHeader    = "X-Sepia-Key"
	// keyBody bounds the body of a trade: `{"code": …}`.
	keyBody = 4096
	// viewCSP is the policy of the desktop's own views: no script, its stylesheet alone.
	viewCSP = "default-src 'none'; style-src 'self'; frame-ancestors 'none'"
	// documentWaits bounds the read of the server's document.
	documentWaits = 30 * time.Second
)

// serverOrigin is the origin of a server the desktop started, as gui/server.ts prints it.
var serverOrigin = regexp.MustCompile(`^http://127\.0\.0\.1:[0-9]{1,5}$`)

// streamRoutes are the routes whose answer is a stream: one of each per page. Wails never cancels
// a request the page left, and the server takes at most MAX_PAGES streams of a kind: the proxy
// ends the one before.
var streamRoutes = map[string]bool{"/api/events": true, "/api/attention": true}

// State is where the proxy stands in the life of the server.
type State int

const (
	// Starting: no server is ready; `/` is the starting view.
	Starting State = iota
	// Ready: the server's origin and key are installed.
	Ready
	// Ended: the server has ended; `/` is the ended view, and nothing is forwarded.
	Ended
)

// page is the page the proxy serves: its token, and its live streams.
type page struct {
	token   string
	streams map[string]*stream
}

// stream is a live stream of the page, ended by its cancel.
type stream struct{ cancel context.CancelFunc }

// Proxy stands in front of the one server, for one page at a time.
type Proxy struct {
	client *http.Client

	mu          sync.Mutex
	state       State
	origin, key string
	// code is the one-time code outstanding, "" when none is.
	code string
	// current is the page that traded the last code, nil before and once retired.
	current *page
	// theme is the theme written into the next document, language the choice of language.
	theme, language string
	// system is the language « Système » means in the window: the desktop's, resolved once at its
	// start (SystemLanguage), never WebKit's navigator.languages.
	system string
	// live counts the forward handlers that have not returned, by route.
	live map[string]int
}

// New is a proxy in the starting state, which writes theme, the choice of language and the
// language of the system into the documents it serves; a theme or a choice out of shape, "" among
// them, is "system", and a language of the system that is neither en nor fr is en.
func New(theme, language, system string) *Proxy {
	if !validTheme(theme) {
		theme = "system"
	}
	if !validLanguage(language) {
		language = "system"
	}
	if system != "en" && system != "fr" {
		system = "en"
	}
	return &Proxy{
		client:   loopback.Client(),
		theme:    theme,
		language: language,
		system:   system,
		live:     map[string]int{},
	}
}

// SystemLanguage is the language « Système » means for the desktop started in environment, as the
// carrier, the server and pi resolve it (instance.LanguageOf): WebKitGTK's navigator.languages reads
// neither LANGUAGE nor LC_MESSAGES, and gives en-US for a locale the machine lacks. LanguageOf
// refuses no "system"; were it to, that is said on said and the language is English, the base every
// text has.
func SystemLanguage(environment []string, said io.Writer) string {
	language, err := instance.LanguageOf("system", environment)
	if err != nil {
		fmt.Fprintln(said, instance.Text("en", "desktop.systemLanguageFailed", map[string]any{"error": err}))
		return "en"
	}
	return language
}

func validTheme(theme string) bool { return theme == "system" || theme == "light" || theme == "dark" }

// validLanguage says whether a choice of language is one of the closed list
// (carrier/instance/language.go).
func validLanguage(choice string) bool { return choice == "system" || choice == "en" || choice == "fr" }

// Ready installs the origin and key of a server that has started: the one step every start goes
// through, the first as each restart. The proxy must be starting.
func (p *Proxy) Ready(origin, key string) error {
	if !serverOrigin.MatchString(origin) || key == "" || strings.ContainsAny(key, "\r\n") {
		return instance.Error("desktop.serverRefused", map[string]any{"origin": fmt.Sprintf("%q", origin)})
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.state != Starting {
		return instance.Error("desktop.proxyState", nil)
	}
	p.state, p.origin, p.key, p.code = Ready, origin, key, ""
	p.retire()
	return nil
}

// End drops the origin and key of a server that has ended, retires the page's token and its
// streams, and voids the code outstanding: nothing is forwarded until the next Ready.
func (p *Proxy) End() {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.state, p.origin, p.key, p.code = Ended, "", "", ""
	p.retire()
}

// Starting is a restart: the proxy waits for the next server.
func (p *Proxy) Starting() {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.state, p.origin, p.key, p.code = Starting, "", "", ""
	p.retire()
}

// State is where the proxy stands.
func (p *Proxy) State() State {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.state
}

// SetTheme keeps a theme for the next document.
func (p *Proxy) SetTheme(theme string) error {
	if !validTheme(theme) {
		return instance.Error("desktop.themeRefused", nil)
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	p.theme = theme
	return nil
}

// SetLanguage keeps a choice of language for the next document.
func (p *Proxy) SetLanguage(choice string) error {
	if !validLanguage(choice) {
		return instance.Error("desktop.languageRefused", nil)
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	p.language = choice
	return nil
}

// SpokenLanguage is the current effective choice, for native texts and the next server start.
func (p *Proxy) SpokenLanguage() string {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.language == "en" || p.language == "fr" {
		return p.language
	}
	return p.system
}

// Live is the number of forward handlers of a route that have not returned.
func (p *Proxy) Live(route string) int {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.live[route]
}

// secret is 32 random bytes in base64url, as the server's own codes are.
func secret() string {
	raw := make([]byte, 32)
	if _, err := rand.Read(raw); err != nil {
		panic(err)
	}
	return base64.RawURLEncoding.EncodeToString(raw)
}

// Code is a fresh one-time code for the page, "" while no server is ready: a code made before it
// no longer trades.
func (p *Proxy) Code() string {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.state != Ready {
		p.code = ""
		return ""
	}
	p.code = secret()
	return p.code
}

// retire takes the page's token away and ends its streams; p.mu is held.
func (p *Proxy) retire() {
	if p.current == nil {
		return
	}
	for route, open := range p.current.streams {
		open.cancel()
		delete(p.current.streams, route)
	}
	p.current = nil
}

// headers are the headers of every answer the proxy makes itself, as the server sets them.
func headers(w http.ResponseWriter) {
	w.Header().Set("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Referrer-Policy", "no-referrer")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Cross-Origin-Resource-Policy", "same-origin")
	w.Header().Set("X-Frame-Options", "DENY")
}

// refuse answers an error the page reads, `{error, params}`: the code of what it says and the
// code's parameters, which the page draws in its own words (gui/said.ts, gui/page/said.js); on
// `/`, a view.
func (p *Proxy) refuse(w http.ResponseWriter, document bool, status int, code string, params ...map[string]any) {
	if document {
		p.view(w, status, "refused.html")
		return
	}
	said := map[string]any{}
	if len(params) > 0 {
		said = params[0]
	}
	headers(w)
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	body, _ := json.Marshal(map[string]any{"error": code, "params": said})
	w.Write(body)
}

// themed writes the theme, the choice of language and the language of the system into a document
// whose anchor stands once; ok is false otherwise.
func themed(document []byte, theme, language, system string) ([]byte, bool) {
	if bytes.Count(document, []byte(Anchor)) != 1 {
		return nil, false
	}
	return bytes.Replace(document, []byte(Anchor), []byte(`<html data-theme="`+theme+`" data-language="`+language+`" data-language-system="`+system+`"`), 1), true
}

// view answers one of the desktop's own views: text/html, no script, never a 404 (Wails puts its
// own page in the place of a 404 on `/`).
func (p *Proxy) view(w http.ResponseWriter, status int, name string) {
	p.mu.Lock()
	theme, language, system := p.theme, p.language, p.system
	p.mu.Unlock()
	raw, err := views.ReadFile("views/" + name)
	if err != nil {
		panic(err)
	}
	spoken := language
	if spoken == "system" {
		spoken = system
	}
	key := map[string]string{"starting.html": "desktop.starting", "broken.html": "desktop.broken", "ended.html": "desktop.ended", "refused.html": "desktop.refused"}[name]
	raw = bytes.ReplaceAll(raw, []byte("{{message}}"), []byte(html.EscapeString(instance.Text(spoken, key, nil))))
	raw = bytes.ReplaceAll(raw, []byte(`lang="en"`), []byte(`lang="`+spoken+`"`))
	body, ok := themed(raw, theme, language, system)
	if !ok {
		panic("the view " + name + " has no anchor")
	}
	headers(w)
	w.Header().Set("Content-Security-Policy", viewCSP)
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.WriteHeader(status)
	w.Write(body)
}

func (p *Proxy) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	document := r.URL.Path == "/"
	if r.Host != Host {
		p.refuse(w, document, http.StatusForbidden, "request.denied")
		return
	}
	// WebKit sends no Origin on a request of the page's own origin but a module's, and its own
	// on another origin's: anything else is another page's.
	if origins := r.Header.Values("Origin"); len(origins) > 1 || len(origins) == 1 && origins[0] != PageOrigin {
		p.refuse(w, document, http.StatusForbidden, "request.denied")
		return
	}
	// Wails puts its runtime into an HTML answer whose path ends in `/` or `/index.html`: the
	// document is the one path that may carry it.
	if !document && (r.URL.Path == "" || strings.HasSuffix(r.URL.Path, "/") || strings.HasSuffix(r.URL.Path, "/index.html")) {
		p.refuse(w, false, http.StatusForbidden, "proxy.address")
		return
	}
	route := path.Clean("/" + r.URL.Path)
	switch {
	case route == KeyRoute:
		p.trade(w, r)
	case document:
		if r.Method != http.MethodGet {
			p.refuse(w, true, http.StatusMethodNotAllowed, "request.get")
			return
		}
		p.document(w)
	case route == StyleRoute:
		if r.Method != http.MethodGet {
			p.refuse(w, false, http.StatusMethodNotAllowed, "request.get")
			return
		}
		style, _ := views.ReadFile("views/sepia-desktop.css")
		headers(w)
		w.Header().Set("Content-Type", "text/css; charset=utf-8")
		w.WriteHeader(http.StatusOK)
		w.Write(style)
	case contains(routes.Page, route):
		if r.Method != http.MethodGet {
			p.refuse(w, false, http.StatusMethodNotAllowed, "request.get")
			return
		}
		p.forward(w, r, nil, route)
	case contains(routes.API, route):
		if r.Method != http.MethodPost {
			p.refuse(w, false, http.StatusMethodNotAllowed, "request.post")
			return
		}
		held := p.pageOf(r)
		if held == nil {
			p.refuse(w, false, http.StatusForbidden, "request.denied")
			return
		}
		p.forward(w, r, held, route)
	default:
		p.refuse(w, false, http.StatusNotFound, "address.notFound")
	}
}

func contains(list []string, word string) bool {
	for _, item := range list {
		if item == word {
			return true
		}
	}
	return false
}

// document answers `/`: the view of the state, or the server's document given the theme and the
// choice of language.
func (p *Proxy) document(w http.ResponseWriter) {
	p.mu.Lock()
	state, origin, theme, language, system := p.state, p.origin, p.theme, p.language, p.system
	p.mu.Unlock()
	switch state {
	case Starting:
		p.view(w, http.StatusOK, "starting.html")
		return
	case Ended:
		p.view(w, http.StatusOK, "ended.html")
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), documentWaits)
	defer cancel()
	up, err := http.NewRequestWithContext(ctx, http.MethodGet, origin+"/", nil)
	if err != nil {
		p.view(w, http.StatusBadGateway, "broken.html")
		return
	}
	answer, err := p.client.Do(up)
	if err != nil {
		p.view(w, http.StatusBadGateway, "broken.html")
		return
	}
	defer answer.Body.Close()
	if !ofTheServersHandler(answer) {
		p.view(w, http.StatusBadGateway, "broken.html")
		return
	}
	read, err := io.ReadAll(io.LimitReader(answer.Body, MostDocument+1))
	if answer.StatusCode != http.StatusOK || err != nil || len(read) > MostDocument {
		p.view(w, http.StatusBadGateway, "broken.html")
		return
	}
	body, ok := themed(read, theme, language, system)
	if !ok {
		p.view(w, http.StatusBadGateway, "broken.html")
		return
	}
	// The server's own headers stand, its policy first: the document is the page's, and nothing
	// of what it forbids is loosened here.
	for name, values := range answer.Header {
		if !contains(hopByHop, http.CanonicalHeaderKey(name)) {
			w.Header()[name] = values
		}
	}
	w.WriteHeader(http.StatusOK)
	w.Write(body)
}

// ofTheServersHandler says whether an answer is one a handler of gui/server.ts made: the handler
// sets its policy on every answer before anything else. An answer without it is made by node's own
// parser before any handler (431 for headers past its bound, 400, 408), with no header but
// `Connection: close`, or by a process that is not the server.
func ofTheServersHandler(answer *http.Response) bool {
	return answer.Header.Get("Content-Security-Policy") != ""
}

// sameSecret compares a secret in constant time; an empty one is none.
func sameSecret(supplied, expected string) bool {
	return expected != "" && subtle.ConstantTimeCompare([]byte(supplied), []byte(expected)) == 1
}

// pageOf is the page whose token a request carries, once; nil for any other request.
func (p *Proxy) pageOf(r *http.Request) *page {
	values := r.Header.Values(keyHeader)
	if len(values) != 1 {
		return nil
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.current == nil || !sameSecret(values[0], p.current.token) {
		return nil
	}
	return p.current
}

// trade answers the page's /api/key: the one-time code, once, for a fresh token. The server's
// key is never in the answer, and the request never reaches the server.
func (p *Proxy) trade(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		p.refuse(w, false, http.StatusMethodNotAllowed, "request.post")
		return
	}
	if r.Header.Get("Content-Type") != "application/json" {
		p.refuse(w, false, http.StatusUnsupportedMediaType, "request.jsonRequired")
		return
	}
	body, err := io.ReadAll(io.LimitReader(r.Body, keyBody+1))
	if err != nil {
		p.refuse(w, false, http.StatusBadRequest, "request.unreadable")
		return
	}
	if len(body) > keyBody {
		p.refuse(w, false, http.StatusRequestEntityTooLarge, "request.tooLarge")
		return
	}
	var asked map[string]any
	if json.Unmarshal(body, &asked) != nil || len(asked) != 1 {
		p.refuse(w, false, http.StatusBadRequest, "key.codeRequired")
		return
	}
	code, ok := asked["code"].(string)
	if !ok {
		p.refuse(w, false, http.StatusBadRequest, "key.codeRequired")
		return
	}
	p.mu.Lock()
	if !sameSecret(code, p.code) {
		p.mu.Unlock()
		p.refuse(w, false, http.StatusForbidden, "proxy.codeSpent")
		return
	}
	p.code = ""
	p.retire()
	p.current = &page{token: secret(), streams: map[string]*stream{}}
	token := p.current.token
	p.mu.Unlock()
	headers(w)
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	answer, _ := json.Marshal(map[string]string{"key": token})
	w.WriteHeader(http.StatusOK)
	w.Write(answer)
}

// forwarded are the headers of the page's request handed to the server: what its routes read. The
// server's Host, Origin and key are the proxy's to set; nothing else of the request goes on (no
// Sec-Fetch-*, no cookie, no referrer).
var forwarded = []string{"Content-Type", "Accept"}

// hopByHop are headers of one connection, not of the answer, and the length Wails sets anew.
var hopByHop = []string{"Connection", "Keep-Alive", "Transfer-Encoding", "Upgrade", "Proxy-Connection", "Te", "Trailer", "Content-Length"}

// forward hands a request to the ready server: the route rebuilt from the cleaned path, the query
// and the raw path dropped, the page's body read whole, the server's own Origin, and its key on
// the API (held is the page the request's token names, nil for a file of the page).
func (p *Proxy) forward(w http.ResponseWriter, r *http.Request, held *page, route string) {
	// The page's body is read whole before the server is asked, as a handler reads it before it
	// answers: once the answer starts, the host may take the body away (net/http's server closes
	// it at the answer's first write), and a transport handed the page's body still reads it for
	// its end while the answer streams, then closes the connection the answer comes on.
	var body io.Reader
	if r.Method == http.MethodPost {
		whole, err := io.ReadAll(io.LimitReader(r.Body, routes.MostBody+1))
		if err != nil {
			p.refuse(w, false, http.StatusBadRequest, "request.unreadable")
			return
		}
		if int64(len(whole)) > routes.MostBody {
			p.refuse(w, false, http.StatusRequestEntityTooLarge, "request.tooLarge")
			return
		}
		body = bytes.NewReader(whole)
	}
	ctx, cancel := context.WithCancel(r.Context())
	defer cancel()
	mine := &stream{cancel: cancel}
	p.mu.Lock()
	if p.state != Ready || held != nil && p.current != held {
		p.mu.Unlock()
		p.refuse(w, false, http.StatusServiceUnavailable, "proxy.notReady")
		return
	}
	origin, key := p.origin, p.key
	if held != nil && streamRoutes[route] {
		if previous := held.streams[route]; previous != nil {
			previous.cancel()
		}
		held.streams[route] = mine
	}
	p.live[route]++
	p.mu.Unlock()
	defer func() {
		p.mu.Lock()
		p.live[route]--
		if held != nil && held.streams[route] == mine {
			delete(held.streams, route)
		}
		p.mu.Unlock()
	}()
	up, err := http.NewRequestWithContext(ctx, r.Method, origin+route, body)
	if err != nil {
		p.refuse(w, false, http.StatusBadGateway, "proxy.unreachable")
		return
	}
	for _, name := range forwarded {
		if values := r.Header.Values(name); len(values) > 0 {
			up.Header[name] = append([]string(nil), values...)
		}
	}
	up.Header.Set("Origin", origin)
	if held != nil {
		up.Header.Set(keyHeader, key)
	}
	answer, err := p.client.Do(up)
	if err != nil {
		if errors.Is(ctx.Err(), context.Canceled) {
			return
		}
		p.refuse(w, false, http.StatusBadGateway, "proxy.silent")
		return
	}
	defer answer.Body.Close()
	// None of the server's routes redirects: a redirect is not handed to the page, whose fetch
	// follows one by default.
	if answer.StatusCode >= 300 && answer.StatusCode < 400 {
		p.refuse(w, false, http.StatusBadGateway, "proxy.redirect")
		return
	}
	// An answer no handler of the server made carries none of its headers and no `{error}`: the
	// proxy answers in its place, with its status when it is an error.
	if !ofTheServersHandler(answer) {
		status := answer.StatusCode
		if status < 400 || status > 599 {
			status = http.StatusBadGateway
		}
		p.refuse(w, false, status, "proxy.refused", map[string]any{"status": answer.StatusCode})
		return
	}
	for name, values := range answer.Header {
		if !contains(hopByHop, http.CanonicalHeaderKey(name)) {
			w.Header()[name] = values
		}
	}
	w.WriteHeader(answer.StatusCode)
	flusher, _ := w.(http.Flusher)
	chunk := make([]byte, 64*1024)
	for {
		n, readErr := answer.Body.Read(chunk)
		if n > 0 {
			if _, err := w.Write(chunk[:n]); err != nil {
				return
			}
			if flusher != nil {
				flusher.Flush()
			}
		}
		if readErr != nil {
			return
		}
	}
}
