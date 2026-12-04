// Package notify is the desktop's notifier: the notifications of the page sent to the session's
// notification server (org.freedesktop.Notifications) under the application's name and icon, a
// later one of a thread replacing the one before as a browser's tag does, and a click on one
// bringing its thread forward. Wails' own notifications are never set up: they send no replaced
// id, no icon, and write a folder under ~/.config.
package notify

import (
	"errors"
	"sync"

	"github.com/godbus/dbus/v5"
	"sepia/carrier/instance"

	"sepia/desktop/internal/bridge"
)

// The notification server's name, object and interface.
const (
	Service   = "org.freedesktop.Notifications"
	Path      = dbus.ObjectPath("/org/freedesktop/Notifications")
	Interface = "org.freedesktop.Notifications"
)

// The application as the server is told it.
const (
	App          = "sepia"
	Icon         = "sepia"
	DesktopEntry = "sepia"
	// DefaultAction is the action a click on the notification itself invokes.
	DefaultAction = "default"
)

// Notifier sends the page's notifications and hears the clicks on them.
type Notifier struct {
	conn     *dbus.Conn
	clicked  func(thread string)
	language func() string

	mu sync.Mutex
	// ids is the id the server gave the last notification of each tag.
	ids map[string]uint32
	// threads is the thread of each id the server gave.
	threads map[uint32]string
}

// New is a notifier on a session bus. clicked is told the thread of a notification the user
// clicked ("" for a notification of no thread), once the click is known to come from the
// notification server.
func New(conn *dbus.Conn, clicked func(thread string), language func() string) (*Notifier, error) {
	notifier := &Notifier{conn: conn, clicked: clicked, language: language, ids: map[string]uint32{}, threads: map[uint32]string{}}
	if err := conn.AddMatchSignal(dbus.WithMatchObjectPath(Path), dbus.WithMatchInterface(Interface), dbus.WithMatchMember("ActionInvoked")); err != nil {
		return nil, err
	}
	signals := make(chan *dbus.Signal, 16)
	conn.Signal(signals)
	go func() {
		for signal := range signals {
			notifier.heard(signal)
		}
	}()
	return notifier, nil
}

// Notify sends a notification the bridge checked; a later one of the same tag replaces it.
func (notifier *Notifier) Notify(note bridge.Note) error {
	notifier.mu.Lock()
	replaces := notifier.ids[note.Tag]
	notifier.mu.Unlock()
	hints := map[string]dbus.Variant{"desktop-entry": dbus.MakeVariant(DesktopEntry)}
	var id uint32
	call := notifier.conn.Object(Service, Path).Call(Interface+".Notify", 0, App, replaces, Icon, note.Title, note.Body, []string{DefaultAction, instance.Text(notifier.language(), "desktop.open", nil)}, hints, int32(-1))
	if err := call.Store(&id); err != nil {
		return errors.New(instance.Text(notifier.language(), "desktop.notifyUnavailable", nil))
	}
	notifier.mu.Lock()
	defer notifier.mu.Unlock()
	if old, ok := notifier.ids[note.Tag]; ok && old != id {
		delete(notifier.threads, old)
	}
	notifier.ids[note.Tag] = id
	notifier.threads[id] = note.Thread
	return nil
}

// heard takes a click on a notification: the default action of one this notifier sent, said by
// the process that owns the server's name now, and by no other process of the bus.
func (notifier *Notifier) heard(signal *dbus.Signal) {
	if signal.Path != Path || signal.Name != Interface+".ActionInvoked" || len(signal.Body) != 2 {
		return
	}
	id, ok := signal.Body[0].(uint32)
	action, named := signal.Body[1].(string)
	if !ok || !named || action != DefaultAction {
		return
	}
	var owner string
	if err := notifier.conn.BusObject().Call("org.freedesktop.DBus.GetNameOwner", 0, Service).Store(&owner); err != nil || owner == "" || signal.Sender != owner {
		return
	}
	notifier.mu.Lock()
	thread, sent := notifier.threads[id]
	notifier.mu.Unlock()
	if sent {
		notifier.clicked(thread)
	}
}
