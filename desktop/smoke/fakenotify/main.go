//go:build smoke

// fakenotify stands in for org.freedesktop.Notifications on the private session bus of the
// desktop's smoke (scripts/desktop-smoke): it records each call in the file it is given, one JSON
// object a line, gives each notification an id (the one it replaces when it is told one), shows
// nothing, and clicks a notification when the smoke asks it: `org.sepia.Smoke.Click(id)` on its
// own object makes it emit ActionInvoked(id, "default") as the owner of the name.
package main

import (
	"encoding/json"
	"fmt"
	"os"
	"sync"
	"time"

	"github.com/godbus/dbus/v5"
)

const (
	path      = dbus.ObjectPath("/org/freedesktop/Notifications")
	iface     = "org.freedesktop.Notifications"
	smokeFace = "org.sepia.Smoke"
)

type server struct {
	conn *dbus.Conn
	file *os.File

	mu   sync.Mutex
	next uint32
}

func (s *server) log(method string, value any) {
	s.mu.Lock()
	defer s.mu.Unlock()
	line, _ := json.Marshal(map[string]any{"t": time.Now().UnixMilli(), "method": method, "args": value})
	s.file.Write(append(line, '\n'))
}

func (s *server) Notify(app string, replaces uint32, icon, summary, body string, actions []string, hints map[string]dbus.Variant, timeout int32) (uint32, *dbus.Error) {
	s.mu.Lock()
	id := replaces
	if id == 0 {
		s.next++
		id = s.next
	}
	s.mu.Unlock()
	entry := ""
	if hint, ok := hints["desktop-entry"]; ok {
		entry, _ = hint.Value().(string)
	}
	s.log("Notify", map[string]any{"id": id, "app": app, "replaces": replaces, "icon": icon, "summary": summary, "body": body, "actions": actions, "entry": entry})
	return id, nil
}

func (s *server) GetCapabilities() ([]string, *dbus.Error) {
	s.log("GetCapabilities", nil)
	return []string{"body", "actions"}, nil
}

func (s *server) GetServerInformation() (string, string, string, string, *dbus.Error) {
	s.log("GetServerInformation", nil)
	return "fakenotify", "sepia", "1", "1.2", nil
}

func (s *server) CloseNotification(id uint32) *dbus.Error {
	s.log("CloseNotification", id)
	return nil
}

// clicker is the smoke's own interface: a click on a notification, as the user makes one.
type clicker struct{ s *server }

func (c clicker) Click(id uint32) *dbus.Error {
	c.s.log("Click", id)
	if err := c.s.conn.Emit(path, iface+".ActionInvoked", id, "default"); err != nil {
		return dbus.MakeFailedError(err)
	}
	return nil
}

func main() {
	file, err := os.OpenFile(os.Args[1], os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o600)
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	conn, err := dbus.ConnectSessionBus()
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	s := &server{conn: conn, file: file}
	if err := conn.Export(s, path, iface); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	if err := conn.Export(clicker{s}, path, smokeFace); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	if reply, err := conn.RequestName(iface, dbus.NameFlagDoNotQueue); err != nil || reply != dbus.RequestNameReplyPrimaryOwner {
		fmt.Fprintln(os.Stderr, "org.freedesktop.Notifications is not acquired")
		os.Exit(1)
	}
	s.log("ready", nil)
	select {}
}
