// Package window is what the desktop's window needs that is decided without a window: the
// variables GTK and WebKit read in the desktop's own process and never hand to the server, the
// window's place kept from one start to the next, the guard of the main frame, and the eight
// bindings the page calls, each argument held by the bridge. Nothing of it imports Wails or needs
// cgo: desktop/main.go and desktop/app.go hand it to Wails.
package window

import (
	"context"
	_ "embed"
	"net/url"
	"sepia/carrier/instance"
	"strings"
	"time"

	"github.com/godbus/dbus/v5"
)

// The variables of the desktop's own process that GTK and WebKit read. The server is handed the
// desktop's environment as it started, before they are set.
const (
	// DMABUFVariable turns WebKit's DMA-BUF renderer off, which draws a black window on some
	// graphics stacks (NVIDIA, hybrid, virtual machines).
	DMABUFVariable = "WEBKIT_DISABLE_DMABUF_RENDERER"
	// ThemeVariable is GTK's theme: its dark variant is what WebKit reads for the page's
	// prefers-color-scheme, the theme « Système » of the page.
	ThemeVariable = "GTK_THEME"
	// DarkTheme is GTK's theme where the system prefers dark.
	DarkTheme = "Adwaita:dark"
)

// Process is the environment of the desktop's own process, as the os package gives it.
type Process struct {
	Environ func() []string
	Lookup  func(string) (string, bool)
	Set     func(string, string) error
}

// Prepare answers the environment the server and `self quit` are handed — the desktop's own as it
// started, taken before anything of the window is set — then sets in the desktop's process what
// GTK and WebKit read, each only where the user set nothing: the DMA-BUF renderer off, and GTK's
// dark theme where the system prefers dark (asked once, by prefersDark).
func Prepare(process Process, prefersDark func() bool) ([]string, error) {
	started := process.Environ()
	if _, set := process.Lookup(DMABUFVariable); !set {
		if err := process.Set(DMABUFVariable, "1"); err != nil {
			return nil, err
		}
	}
	if _, set := process.Lookup(ThemeVariable); !set && prefersDark() {
		if err := process.Set(ThemeVariable, DarkTheme); err != nil {
			return nil, err
		}
	}
	return started, nil
}

// The desktop portal the system's appearance is read from.
const (
	portalService   = "org.freedesktop.portal.Desktop"
	portalPath      = dbus.ObjectPath("/org/freedesktop/portal/desktop")
	portalInterface = "org.freedesktop.portal.Settings"
	appearance      = "org.freedesktop.appearance"
	colorScheme     = "color-scheme"
	// preferDark is the portal's value of a color scheme that prefers dark.
	preferDark = uint32(1)
	// PortalWaits bounds the question to the portal: the window waits for it.
	PortalWaits = 500 * time.Millisecond
)

// PrefersDark asks the desktop portal of a session bus whether the system prefers a dark
// appearance, within waits: no bus, no portal, no answer in time or an answer of another shape is
// no preference.
func PrefersDark(conn *dbus.Conn, waits time.Duration) bool {
	if conn == nil {
		return false
	}
	ctx, cancel := context.WithTimeout(context.Background(), waits)
	defer cancel()
	var value dbus.Variant
	// A portal that is not running is not started for this question: the session has none to say.
	if err := conn.Object(portalService, portalPath).CallWithContext(ctx, portalInterface+".Read", dbus.FlagNoAutoStart, appearance, colorScheme).Store(&value); err != nil {
		return false
	}
	// Read answers the value inside a variant of its own.
	if inner, ok := value.Value().(dbus.Variant); ok {
		value = inner
	}
	scheme, ok := value.Value().(uint32)
	return ok && scheme == preferDark
}

// Icon is the application's icon, the one the Debian package installs (debian/sepia.svg).
//
//go:embed sepia.svg
var Icon []byte

// Home is the page's address in the main frame, the one place the frame may stand.
const Home = "wails://wails/"

// MayNavigate says whether the window's webview may go to an address: Home, and nothing else. The
// desktop asks it of every navigation WebKit is about to start (desktop/navigation.go), in every
// state of the proxy and whatever started it — a link or a file dropped on the page or on a view
// without script, a navigation of a script —, before any request leaves; a new window is never
// opened.
func MayNavigate(address string) bool { return address == Home }

// NavigationTarget is what the desktop says of an address its window did not go to: its scheme and
// its host, nothing of its path, its query or a user's name, which a link may carry.
func NavigationTarget(address string) string {
	parsed, err := url.Parse(address)
	if err != nil || parsed.Scheme == "" {
		return instance.ProcessText("desktop.unreadableAddress", nil)
	}
	if parsed.Host == "" {
		return parsed.Scheme + ":"
	}
	return parsed.Scheme + "://" + parsed.Host
}

// FrameGuard is run in the main frame at each load that has finished, behind MayNavigate: a frame
// that stands anywhere but at Home is brought back, and the proxy draws the state's view there. A
// document that keeps loading stays until its load finishes, which is why the navigation is refused
// before it starts. It depends on no timing: a frame at Home is left as it is.
const FrameGuard = `(function(){var l=window.location;if(l.protocol!=="wails:"||l.host!=="wails"||l.pathname!=="/"){l.replace("` + Home + `");}})();`

// Reload loads the main frame again at Home, whatever stands there.
const Reload = `window.location.replace("` + Home + `");`

// ThreadEvent is the event the page hears when a notification of a thread is clicked, with the
// thread's id (FIL_EVENT of gui/page/desktop.js).
const ThreadEvent = "sepia:fil"

// BindingNames are the methods the page calls on `window.go.main.Desktop` (BINDINGS of
// gui/page/desktop.js): desktop/app.go's Desktop has these and no other.
var BindingNames = []string{"Code", "PickFolder", "Notify", "OpenExternal", "SetTheme", "OpenInBrowser", "Brought", "SetLanguage"}

// Colour is a colour of the window's ground, drawn before any document.
type Colour struct{ R, G, B uint8 }

// The ground of the desktop's views (--ground of internal/proxy/views/sepia-desktop.css), in its
// two schemes.
var (
	LightGround = Colour{0xf6, 0xf1, 0xe7}
	DarkGround  = Colour{0x1c, 0x1a, 0x17}
)

// GroundOf is the ground the window is drawn on before its first document: the theme kept, or the
// system's preference where the theme is the system's.
func GroundOf(theme string, systemDark bool) Colour {
	if theme == "dark" || theme == "system" && systemDark {
		return DarkGround
	}
	return LightGround
}

// IsDarkTheme says whether a value of GTK_THEME names a dark variant (`<theme>:dark`).
func IsDarkTheme(value string) bool { return strings.HasSuffix(value, ":dark") }
