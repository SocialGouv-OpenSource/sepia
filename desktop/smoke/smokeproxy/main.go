//go:build smoke

// smokeproxy is the test proxy of the desktop's smoke (scripts/desktop-smoke): it stands between
// the desktop and the real server of a run, so that the smoke can plant what the page in the
// window runs. The carrier's output is piped through it: each one-time address the server prints
// is printed again with its own port, and every request to that port goes to the server with the
// server's Host and Origin. On its way it plants, in the document, an inline script (which the
// page's CSP must refuse) and, after the page's own /desktop.js, the smoke's probe
// (scripts/desktop-smoke/probe.js); it hands the probe the smoke's commands and records the facts
// the probe reports, the route, size and status of every request, in a log of its own. A code
// never reaches the log: the address is written with its code cut.
//
//	smokeproxy <log> <probe.js> <commands>
package main

import (
	"bufio"
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httputil"
	"net/url"
	"os"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
)

var address = regexp.MustCompile(`^http://127\.0\.0\.1:([0-9]+)/#([A-Za-z0-9_-]+)$`)

// The probe's channel: a GET of a file of the page with this type asks for the next command, or,
// with a fact after `; f=`, reports one. Nothing else of a request reaches the server through the
// desktop's proxy.
const (
	channelRoute = "/bounds.js"
	channelType  = "application/x-sepia-smoke"
	// Inline is the script planted in the document: the page's CSP refuses it, and the probe says
	// whether it ran.
	Inline = `<script>window.__smokeInline=1;window.runtime&&window.runtime.LogError("smoke inline-ran")</script>`
)

// serversHeaders are the headers gui/server.ts sets on every answer (gui/security.ts), set here on
// the channel's answers: the desktop's proxy hands the page no answer without the server's policy.
func serversHeaders(w http.ResponseWriter) {
	w.Header().Set("Content-Security-Policy", "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'none'; font-src 'none'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Referrer-Policy", "no-referrer")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Cross-Origin-Resource-Policy", "same-origin")
	w.Header().Set("X-Frame-Options", "DENY")
}

type logger struct {
	mu   sync.Mutex
	file *os.File
}

func (l *logger) write(entry map[string]any) {
	entry["t"] = time.Now().UnixMilli()
	line, _ := json.Marshal(entry)
	l.mu.Lock()
	defer l.mu.Unlock()
	l.file.Write(append(line, '\n'))
}

// commands hands the probe the lines the smoke appends to a file, one at a time.
type commands struct {
	mu     sync.Mutex
	path   string
	offset int64
}

func (c *commands) next() string {
	c.mu.Lock()
	defer c.mu.Unlock()
	file, err := os.Open(c.path)
	if err != nil {
		return ""
	}
	defer file.Close()
	if _, err := file.Seek(c.offset, io.SeekStart); err != nil {
		return ""
	}
	line, err := bufio.NewReader(file).ReadString('\n')
	if err != nil {
		return ""
	}
	c.offset += int64(len(line))
	return strings.TrimSpace(line)
}

// counted counts the bytes read of a request's body.
type counted struct {
	io.ReadCloser
	n int64
}

func (c *counted) Read(p []byte) (int, error) {
	n, err := c.ReadCloser.Read(p)
	c.n += int64(n)
	return n, err
}

// recorder keeps the status and the bytes of an answer, and flushes as it is told.
type recorder struct {
	http.ResponseWriter
	status int
	n      int64
}

func (r *recorder) WriteHeader(status int) {
	r.status = status
	r.ResponseWriter.WriteHeader(status)
}

func (r *recorder) Write(p []byte) (int, error) {
	if r.status == 0 {
		r.status = http.StatusOK
	}
	n, err := r.ResponseWriter.Write(p)
	r.n += int64(n)
	return n, err
}

func (r *recorder) Flush() {
	if flusher, ok := r.ResponseWriter.(http.Flusher); ok {
		flusher.Flush()
	}
}

func main() {
	if len(os.Args) != 4 {
		fmt.Fprintln(os.Stderr, "smokeproxy <log> <probe.js> <commands>")
		os.Exit(2)
	}
	file, err := os.OpenFile(os.Args[1], os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o600)
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(2)
	}
	log := &logger{file: file}
	probe, err := os.ReadFile(os.Args[2])
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(2)
	}
	queue := &commands{path: os.Args[3]}

	var own string
	var upstream *url.URL
	var once sync.Once
	start := func(port string) {
		target, _ := url.Parse("http://127.0.0.1:" + port)
		upstream = target
		listener, err := net.Listen("tcp", "127.0.0.1:0")
		if err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(2)
		}
		own = "http://" + listener.Addr().String()
		log.write(map[string]any{"ev": "listen", "own": own, "server": target.String()})
		go http.Serve(listener, handler(log, probe, queue, own, target))
	}

	reader := bufio.NewReader(os.Stdin)
	for {
		line, err := reader.ReadString('\n')
		if trimmed := strings.TrimRight(line, "\r\n"); trimmed != "" {
			if found := address.FindStringSubmatch(trimmed); found != nil {
				once.Do(func() { start(found[1]) })
				if found[1] == upstream.Port() {
					log.write(map[string]any{"ev": "address", "address": own + "/#…"})
					fmt.Println(own + "/#" + found[2])
					continue
				}
			}
			fmt.Println(trimmed)
		}
		if err != nil {
			log.write(map[string]any{"ev": "end"})
			return
		}
	}
}

// The defects the smoke may plant in the page, to see a scenario red on its own guard
// (SMOKE_DEFECT): the page without its listener of the middle button's click, without the style
// that hides WebKit's menu on a link, or a selector of the language that has the window keep nothing.
var defects = map[string]struct{ route, find, replace string }{
	"auxclick": {"/desktop.js", `addEventListener("auxclick", clicked, true);`, ""},
	"click":    {"/desktop.js", `addEventListener("click", clicked, true);`, ""},
	"menu":     {"/style.css", `--default-contextmenu: hide;`, ""},
	"language": {"/theme.js", `try { await setLanguage(choice); }`, `try { }`},
}

// defective is a file of the page with the defect the smoke asked for, where it applies.
func defective(body []byte, route string) []byte {
	defect, ok := defects[os.Getenv("SMOKE_DEFECT")]
	if !ok || defect.route != route {
		return body
	}
	if bytes.Count(body, []byte(defect.find)) != 1 {
		fmt.Fprintf(os.Stderr, "smokeproxy: the defect %q does not apply to %s\n", os.Getenv("SMOKE_DEFECT"), route)
		os.Exit(3)
	}
	fmt.Fprintf(os.Stderr, "smokeproxy: the defect %q is planted in %s\n", os.Getenv("SMOKE_DEFECT"), route)
	return bytes.Replace(body, []byte(defect.find), []byte(defect.replace), 1)
}

// broken is the file whose presence makes the document lose its anchor.
var broken = os.Getenv("SMOKE_RUN") + "/broken"

func handler(log *logger, probe []byte, queue *commands, own string, target *url.URL) http.Handler {
	proxy := &httputil.ReverseProxy{
		Rewrite: func(r *httputil.ProxyRequest) {
			r.SetURL(target)
			r.Out.URL.Path, r.Out.URL.RawPath = r.In.URL.Path, r.In.URL.RawPath
			if r.In.Header.Get("Origin") == own {
				r.Out.Header.Set("Origin", target.String())
			}
		},
		FlushInterval: -1,
		ModifyResponse: func(answer *http.Response) error {
			request := answer.Request
			log.write(map[string]any{"ev": "answer", "method": request.Method, "route": request.URL.Path, "status": answer.StatusCode})
			if request.Method != http.MethodGet || answer.StatusCode != http.StatusOK {
				return nil
			}
			var planted []byte
			fromCheckout := os.Getenv("SMOKE_CHECKOUT") != "" && slices.Contains(strings.Split(os.Getenv("SMOKE_FROM_CHECKOUT"), ","), request.URL.Path)
			switch request.URL.Path {
			case "/", "/desktop.js", "/style.css":
			case "/theme.js":
				if defects[os.Getenv("SMOKE_DEFECT")].route != "/theme.js" && !fromCheckout {
					return nil
				}
			default:
				if !fromCheckout {
					return nil
				}
			}
			body, err := io.ReadAll(answer.Body)
			answer.Body.Close()
			if err != nil {
				return err
			}
			// A file of the page as this checkout has it, in the place of the store's: a change of the
			// page seen in the window before a store carries it (SMOKE_FROM_CHECKOUT).
			if fromCheckout {
				if body, err = os.ReadFile(os.Getenv("SMOKE_CHECKOUT") + "/gui/page" + request.URL.Path); err != nil {
					return err
				}
				log.write(map[string]any{"ev": "from-checkout", "route": request.URL.Path})
			}
			switch request.URL.Path {
			case "/":
				planted = bytes.Replace(body, []byte("</head>"), []byte(Inline+"</head>"), 1)
				// A document whose anchor is not there: the desktop's proxy answers its 502 view.
				if _, err := os.Stat(broken); err == nil {
					planted = bytes.Replace(planted, []byte(`<html data-theme-anchor`), []byte(`<html class="smoke-broken"`), 1)
				}
			case "/desktop.js":
				planted = append(append(defective(body, "/desktop.js"), '\n'), probe...)
			case "/style.css":
				planted = defective(body, "/style.css")
			case "/theme.js":
				planted = defective(body, "/theme.js")
			default:
				planted = body
			}
			answer.Body = io.NopCloser(bytes.NewReader(planted))
			answer.ContentLength = int64(len(planted))
			answer.Header.Set("Content-Length", strconv.Itoa(len(planted)))
			log.write(map[string]any{"ev": "planted", "route": request.URL.Path})
			return nil
		},
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		accept := r.Header.Get("Accept")
		if r.Method == http.MethodGet && r.URL.Path == channelRoute && strings.HasPrefix(accept, channelType) {
			serversHeaders(w)
			if _, fact, ok := strings.Cut(accept, "; f="); ok {
				decoded, err := url.QueryUnescape(fact)
				var value any
				if err == nil && json.Unmarshal([]byte(decoded), &value) == nil {
					log.write(map[string]any{"ev": "fact", "fact": value})
				} else {
					log.write(map[string]any{"ev": "fact-unread", "length": len(fact)})
				}
				w.WriteHeader(http.StatusNoContent)
				return
			}
			w.Header().Set("Content-Type", "application/json")
			command := queue.next()
			if command == "" {
				command = "{}"
			}
			w.Write([]byte(command))
			return
		}
		body := &counted{ReadCloser: r.Body}
		r.Body = body
		answer := &recorder{ResponseWriter: w}
		began := time.Now()
		// ReverseProxy ends a stream whose page went away by a panic (http.ErrAbortHandler): the
		// end is written whatever way the request ends.
		defer func() {
			log.write(map[string]any{"ev": "request", "method": r.Method, "route": r.URL.Path, "in": body.n, "out": answer.n, "status": answer.status, "ms": time.Since(began).Milliseconds()})
		}()
		proxy.ServeHTTP(answer, r)
	})
}
