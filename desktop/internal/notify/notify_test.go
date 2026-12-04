package notify

import (
	"bufio"
	"crypto/sha256"
	"encoding/hex"
	"os"
	"os/exec"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/godbus/dbus/v5"

	"sepia/desktop/internal/bridge"
)

// sent is a notification as the fake server heard it.
type sent struct {
	app      string
	replaces uint32
	icon     string
	summary  string
	body     string
	actions  []string
	hints    map[string]dbus.Variant
}

// fakeServer is the session's notification server, as far as the desktop sees it.
type fakeServer struct {
	mu   sync.Mutex
	next uint32
	sent []sent
}

func (server *fakeServer) Notify(app string, replaces uint32, icon, summary, body string, actions []string, hints map[string]dbus.Variant, expire int32) (uint32, *dbus.Error) {
	server.mu.Lock()
	defer server.mu.Unlock()
	server.sent = append(server.sent, sent{app, replaces, icon, summary, body, actions, hints})
	if replaces != 0 {
		return replaces, nil
	}
	server.next++
	return server.next, nil
}

func (server *fakeServer) heard() []sent {
	server.mu.Lock()
	defer server.mu.Unlock()
	return append([]sent(nil), server.sent...)
}

// privateBus starts a session bus of the test's own and answers its address.
func privateBus(t *testing.T) string {
	t.Helper()
	program, err := exec.LookPath("dbus-daemon")
	if err != nil {
		t.Fatalf("the tests of the notifier need dbus-daemon: %v", err)
	}
	// Abstract addresses are isolated by the network namespace. A private random temp
	// directory gives each bus a unique name, hashed to stay below the Unix 108-byte limit.
	sum := sha256.Sum256([]byte(t.TempDir()))
	address := "unix:abstract=sepia-notify-test-" + hex.EncodeToString(sum[:])
	daemon := exec.Command(program, "--session", "--nofork", "--nopidfile", "--address="+address, "--print-address=1")
	out, _ := daemon.StdoutPipe()
	if err := daemon.Start(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { daemon.Process.Kill(); daemon.Wait() })
	line, err := bufio.NewReader(out).ReadString('\n')
	if err != nil {
		t.Fatalf("the bus says no address: %v", err)
	}
	return strings.TrimSpace(line)
}

func connect(t *testing.T, address string) *dbus.Conn {
	t.Helper()
	conn, err := dbus.Connect(address)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { conn.Close() })
	return conn
}

// world is a bus with a notification server on it and a notifier, whose clicks are counted.
type world struct {
	server  *fakeServer
	owner   *dbus.Conn
	address string
	n       *Notifier
	clicks  chan string
}

func newWorld(t *testing.T) *world {
	t.Helper()
	address := privateBus(t)
	owner := connect(t, address)
	server := &fakeServer{}
	if err := owner.Export(server, Path, Interface); err != nil {
		t.Fatal(err)
	}
	if reply, err := owner.RequestName(Service, dbus.NameFlagDoNotQueue); err != nil || reply != dbus.RequestNameReplyPrimaryOwner {
		t.Fatalf("the fake server is not the owner: %v %v", reply, err)
	}
	clicks := make(chan string, 4)
	n, err := New(connect(t, address), func(thread string) { clicks <- thread }, func() string { return "fr" })
	if err != nil {
		t.Fatal(err)
	}
	return &world{server: server, owner: owner, address: address, n: n, clicks: clicks}
}

func note(t *testing.T, tag, title, body string) bridge.Note {
	t.Helper()
	checked, err := bridge.Notification(tag, title, body)
	if err != nil {
		t.Fatal(err)
	}
	return checked
}

func TestANotificationGoesOutAsTheApplicationAndReplacesThePreviousOfItsThread(t *testing.T) {
	w := newWorld(t)
	for _, each := range []bridge.Note{note(t, "sepia-a", "sepia · Fil 1 · x", "<b>&</b>"), note(t, "sepia-a", "sepia · Fil 1 · y", "b"), note(t, "sepia-b", "sepia · Fil 2 · z", "c")} {
		if err := w.n.Notify(each); err != nil {
			t.Fatal(err)
		}
	}
	heard := w.server.heard()
	if len(heard) != 3 {
		t.Fatalf("the server heard %d notifications", len(heard))
	}
	first := heard[0]
	if first.app != App || first.icon != Icon || first.summary != "sepia · Fil 1 · x" || first.body != "&lt;b&gt;&amp;&lt;/b&gt;" || first.replaces != 0 {
		t.Errorf("the first notification is %+v", first)
	}
	if entry, ok := first.hints["desktop-entry"]; !ok || entry.Value() != DesktopEntry {
		t.Errorf("the hints are %v", first.hints)
	}
	if len(first.actions) != 2 || first.actions[0] != DefaultAction {
		t.Errorf("the actions are %v", first.actions)
	}
	if heard[1].replaces != 1 || heard[2].replaces != 0 {
		t.Errorf("a later notice of a thread replaces %d, another thread's %d", heard[1].replaces, heard[2].replaces)
	}
}

func TestNotificationActionFollowsLiveLanguageAndKeepsItsIdentifier(t *testing.T) {
	w := newWorld(t)
	language := "en"
	w.n.language = func() string { return language }
	for _, lang := range []string{"en", "fr"} {
		language = lang
		if err := w.n.Notify(note(t, "sepia-a", "Title", "Body")); err != nil {
			t.Fatal(err)
		}
	}
	heard := w.server.heard()
	if len(heard) != 2 || heard[0].actions[0] != DefaultAction || heard[1].actions[0] != DefaultAction || heard[0].actions[1] != "Open" || heard[1].actions[1] != "Ouvrir" {
		t.Fatalf("actions: %+v", heard)
	}
}

func TestAClickOnANotificationBringsItsThreadForward(t *testing.T) {
	w := newWorld(t)
	w.n.Notify(note(t, "sepia-6f1c", "sepia · Fil 1 · x", "b"))
	w.owner.Emit(Path, Interface+".ActionInvoked", uint32(1), DefaultAction)
	select {
	case thread := <-w.clicks:
		if thread != "6f1c" {
			t.Errorf("the click brings %q forward", thread)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("a click of the server is not heard")
	}
}

func TestAClickSaidByAnotherProcessOfTheBusIsIgnored(t *testing.T) {
	w := newWorld(t)
	w.n.Notify(note(t, "sepia-6f1c", "sepia · Fil 1 · x", "b"))
	forger := connect(t, w.address)
	forger.Emit(Path, Interface+".ActionInvoked", uint32(1), DefaultAction)
	// A click of the server after the forged one is the first the notifier takes.
	time.Sleep(200 * time.Millisecond)
	w.owner.Emit(Path, Interface+".ActionInvoked", uint32(1), "other-action")
	w.owner.Emit(Path, Interface+".ActionInvoked", uint32(99), DefaultAction)
	w.owner.Emit(Path, Interface+".ActionInvoked", uint32(1), DefaultAction)
	select {
	case thread := <-w.clicks:
		select {
		case again := <-w.clicks:
			t.Errorf("two clicks are taken: %q then %q", thread, again)
		case <-time.After(300 * time.Millisecond):
		}
	case <-time.After(5 * time.Second):
		t.Fatal("the server's click is not heard")
	}
}

var _ = os.Getpid

// Separate fixtures must never share the session bus or depend on a long scratch path.
func TestPrivateBusAddressesAreBoundedAndIndependent(t *testing.T) {
	first, second := privateBus(t), privateBus(t)
	if first == second || !strings.HasPrefix(first, "unix:abstract=") || !strings.HasPrefix(second, "unix:abstract=") {
		t.Fatalf("bus addresses are not independent: %s / %s", first, second)
	}
	var firstID, secondID string
	if err := connect(t, first).BusObject().Call("org.freedesktop.DBus.GetId", 0).Store(&firstID); err != nil {
		t.Fatal(err)
	}
	if err := connect(t, second).BusObject().Call("org.freedesktop.DBus.GetId", 0).Store(&secondID); err != nil {
		t.Fatal(err)
	}
	if firstID == "" || firstID == secondID {
		t.Fatalf("fixtures reached one bus: %q / %q", firstID, secondID)
	}
}
