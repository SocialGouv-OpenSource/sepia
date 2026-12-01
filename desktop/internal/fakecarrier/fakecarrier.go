// Package fakecarrier is what the tests of the desktop start in the place of the carrier: a test
// binary that calls Main from its TestMain acts as `sepia self gui --desktop` (a server of the
// user's interface, as far as the desktop sees one) or as `sepia self quit`, told how by its
// environment. Nothing but tests imports it.
//
// FAKE_GUI says how the server behaves: "" (an address at once), "late" (an address after
// 1.5 s), "never" (no address), "twice" (its first address said twice), "exits" (ends with 1 and
// a French text before any address), "bad-key" (its trade fails), "stubborn" (SIGTERM ignored). FAKE_DIR is the folder it must
// be started in, FAKE_NOTE a file it writes its pid to, FAKE_ENV a file it writes its environment
// and the identity of its descriptor 3 to, FAKE_LINES a file it appends each line of its input
// to, FAKE_ATWORK the number its attention snapshot says; FAKE_SAYS, in "exits", a file whose bytes
// it writes before its own words. A line `exit\t<n>` of its input ends it
// with n; `orphan` leaves a process in its group (its pid in FAKE_GRANDCHILD) and ends it with 1;
// `detach` leaves a process of a session of its own that holds its outputs open (its pid in
// FAKE_GRANDCHILD) and ends it with 1.
// SIGTERM ends it with 143, as gui/shutdown.ts does.
//
// FAKE_QUIT_LOG is a file `self quit` appends a line to; FAKE_QUIT_MARK a file it makes, which a
// test watches to let its lock go.
package fakecarrier

import (
	"bufio"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"
)

// FakeKey starts the key the fake server gives for its code, which ends with its pid: two
// servers have two keys.
const FakeKey = "the-key-of-the-fake-server-"

// Main acts as the carrier when the test binary is started as one, and ends the process; it
// returns at once otherwise.
func Main() {
	if os.Getenv("FAKE_CARRIER") != "1" {
		return
	}
	args := strings.Join(os.Args[1:], " ")
	switch args {
	case "self gui --desktop":
		server(os.Getenv("FAKE_GUI"))
	case "self quit":
		if log := os.Getenv("FAKE_QUIT_LOG"); log != "" {
			file, _ := os.OpenFile(log, os.O_WRONLY|os.O_APPEND|os.O_CREATE, 0o600)
			fmt.Fprintln(file, "self quit")
			file.Close()
		}
		if mark := os.Getenv("FAKE_QUIT_MARK"); mark != "" {
			os.WriteFile(mark, []byte("quit\n"), 0o600)
		}
		fmt.Println("terminé : /un/dossier")
		os.Exit(0)
	}
	fmt.Fprintf(os.Stderr, "the fake carrier is not told %q\n", args)
	os.Exit(2)
}

// Code is a code as the server makes one.
func Code() string {
	raw := make([]byte, 32)
	rand.Read(raw)
	return base64.RawURLEncoding.EncodeToString(raw)
}

func server(mode string) {
	if mode == "stubborn" {
		signal.Ignore(syscall.SIGTERM)
	} else {
		signals := make(chan os.Signal, 1)
		signal.Notify(signals, syscall.SIGTERM)
		go func() {
			<-signals
			os.Exit(143)
		}()
	}
	if want := os.Getenv("FAKE_DIR"); want != "" {
		if here, _ := os.Getwd(); here != want {
			fmt.Fprintf(os.Stderr, "started in %s\n", here)
			os.Exit(4)
		}
	}
	if note := os.Getenv("FAKE_NOTE"); note != "" {
		os.WriteFile(note, []byte(fmt.Sprintf("%d\n", os.Getpid())), 0o600)
	}
	if file := os.Getenv("FAKE_ENV"); file != "" {
		var said strings.Builder
		for _, pair := range os.Environ() {
			said.WriteString(pair + "\n")
		}
		var held syscall.Stat_t
		if err := syscall.Fstat(3, &held); err == nil {
			fmt.Fprintf(&said, "fd3=%d:%d\n", held.Dev, held.Ino)
		}
		os.WriteFile(file, []byte(said.String()), 0o600)
	}
	go input()
	switch mode {
	case "exits":
		// FAKE_SAYS names a file whose bytes go to its output first: a journal of the test's.
		if says := os.Getenv("FAKE_SAYS"); says != "" {
			said, err := os.ReadFile(says)
			if err != nil {
				fmt.Fprintln(os.Stderr, err)
			}
			os.Stderr.Write(said)
		}
		fmt.Fprintln(os.Stderr, "le magasin de sepia ne s'ouvre pas : 100 % sûr")
		os.Exit(1)
	case "never":
		time.Sleep(time.Hour)
	case "late":
		time.Sleep(1500 * time.Millisecond)
	}
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(5)
	}
	origin := "http://" + listener.Addr().String()
	var mu sync.Mutex
	code := Code()
	key := FakeKey + strconv.Itoa(os.Getpid())
	if mode == "bad-key" {
		key = ""
	}
	say := func() { fmt.Printf("%s/#%s\n", origin, code) }
	say()
	if mode == "twice" {
		say()
	}
	http.Serve(listener, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Host != strings.TrimPrefix(origin, "http://") || r.Header.Get("Origin") != origin || r.Method != http.MethodPost {
			http.Error(w, "refused", http.StatusForbidden)
			return
		}
		if r.URL.Path != "/api/key" && r.Header.Get("X-Sepia-Key") != FakeKey+strconv.Itoa(os.Getpid()) {
			http.Error(w, "refused", http.StatusForbidden)
			return
		}
		switch r.URL.Path {
		case "/api/key":
			var asked struct{ Code string }
			json.NewDecoder(r.Body).Decode(&asked)
			mu.Lock()
			defer mu.Unlock()
			if asked.Code != code || key == "" {
				http.Error(w, "refused", http.StatusForbidden)
				return
			}
			code = Code()
			say()
			json.NewEncoder(w).Encode(map[string]string{"key": key})
		case "/api/attention":
			atWork, _ := strconv.Atoi(os.Getenv("FAKE_ATWORK"))
			fmt.Fprintf(w, "{\"type\":\"snapshot\",\"threads\":[],\"atWork\":%d}\n", atWork)
			w.(http.Flusher).Flush()
			<-r.Context().Done()
		default:
			http.Error(w, "unknown", http.StatusNotFound)
		}
	}))
}

// input reads the server's input: the folders the desktop hands it, and what a test tells it.
func input() {
	lines := bufio.NewScanner(os.Stdin)
	for lines.Scan() {
		line := lines.Text()
		switch {
		case strings.HasPrefix(line, "exit\t"):
			status, _ := strconv.Atoi(strings.TrimPrefix(line, "exit\t"))
			os.Exit(status)
		case line == "detach":
			holder := exec.Command("/bin/sleep", "300")
			holder.Stdout, holder.Stderr = os.Stdout, os.Stderr
			holder.SysProcAttr = &syscall.SysProcAttr{Setsid: true}
			holder.Start()
			os.WriteFile(os.Getenv("FAKE_GRANDCHILD"), []byte(strconv.Itoa(holder.Process.Pid)), 0o600)
			os.Exit(1)
		case line == "orphan":
			grandchild := exec.Command("/bin/sleep", "300")
			grandchild.Start()
			os.WriteFile(os.Getenv("FAKE_GRANDCHILD"), []byte(strconv.Itoa(grandchild.Process.Pid)), 0o600)
			os.Exit(1)
		default:
			if file := os.Getenv("FAKE_LINES"); file != "" {
				out, _ := os.OpenFile(file, os.O_WRONLY|os.O_APPEND|os.O_CREATE, 0o600)
				fmt.Fprintln(out, line)
				out.Close()
			}
		}
	}
}
