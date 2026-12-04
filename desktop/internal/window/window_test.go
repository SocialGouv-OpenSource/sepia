package window

import (
	"bufio"
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/godbus/dbus/v5"

	"sepia/desktop/internal/bridge"
	"sepia/desktop/internal/brought"
	"sepia/desktop/internal/proxy"
	"sepia/desktop/internal/state"
)

// process is an environment of the test's own, which Set changes and Environ reads.
type process struct {
	mu     sync.Mutex
	values map[string]string
}

func newProcess(pairs ...string) *process {
	p := &process{values: map[string]string{}}
	for _, pair := range pairs {
		key, value, _ := strings.Cut(pair, "=")
		p.values[key] = value
	}
	return p
}

func (p *process) Process() Process {
	return Process{
		Environ: func() []string {
			p.mu.Lock()
			defer p.mu.Unlock()
			var pairs []string
			for key, value := range p.values {
				pairs = append(pairs, key+"="+value)
			}
			slices.Sort(pairs)
			return pairs
		},
		Lookup: func(key string) (string, bool) {
			p.mu.Lock()
			defer p.mu.Unlock()
			value, ok := p.values[key]
			return value, ok
		},
		Set: func(key, value string) error {
			p.mu.Lock()
			defer p.mu.Unlock()
			p.values[key] = value
			return nil
		},
	}
}

func TestTheServerIsHandedTheEnvironmentTheDesktopStartedWith(t *testing.T) {
	p := newProcess("HOME=/home/u", "PATH=/usr/bin")
	child, err := Prepare(p.Process(), func() bool { return true })
	if err != nil {
		t.Fatal(err)
	}
	if got := strings.Join(child, " "); got != "HOME=/home/u PATH=/usr/bin" {
		t.Fatalf("the server is handed %q, where the desktop's environment as it started is", got)
	}
	if value, _ := p.Process().Lookup(DMABUFVariable); value != "1" {
		t.Fatalf("the desktop's WebKit is given %s=%q, where 1 is", DMABUFVariable, value)
	}
	if value, _ := p.Process().Lookup(ThemeVariable); value != DarkTheme {
		t.Fatalf("the desktop's GTK is given %s=%q where the system prefers dark", ThemeVariable, value)
	}
}

func TestWhatTheUserSetIsLeftAsItIs(t *testing.T) {
	asked := false
	p := newProcess(DMABUFVariable+"=0", ThemeVariable+"=Yaru")
	child, err := Prepare(p.Process(), func() bool { asked = true; return true })
	if err != nil {
		t.Fatal(err)
	}
	if value, _ := p.Process().Lookup(DMABUFVariable); value != "0" {
		t.Fatalf("the user's %s=0 became %q", DMABUFVariable, value)
	}
	if value, _ := p.Process().Lookup(ThemeVariable); value != "Yaru" {
		t.Fatalf("the user's %s=Yaru became %q", ThemeVariable, value)
	}
	if asked {
		t.Fatal("the system is asked its appearance though the user named GTK's theme")
	}
	if !slices.Contains(child, ThemeVariable+"=Yaru") || !slices.Contains(child, DMABUFVariable+"=0") {
		t.Fatalf("what the user set is not handed on as the user set it: %q", child)
	}
}

func TestNoDarkThemeWhereTheSystemPrefersNone(t *testing.T) {
	p := newProcess()
	if _, err := Prepare(p.Process(), func() bool { return false }); err != nil {
		t.Fatal(err)
	}
	if value, set := p.Process().Lookup(ThemeVariable); set {
		t.Fatalf("GTK is given %s=%q where the system prefers no dark", ThemeVariable, value)
	}
}

func TestAnEnvironmentThatCannotBeSetIsSaid(t *testing.T) {
	p := newProcess().Process()
	p.Set = func(string, string) error { return errors.New("refused") }
	if _, err := Prepare(p, func() bool { return false }); err == nil {
		t.Fatal("a variable the window needs and could not set is not said")
	}
}

// portal is the desktop portal's Settings, as far as the window asks it.
type portal struct {
	value any
	wait  time.Duration
}

func (p portal) Read(namespace, key string) (dbus.Variant, *dbus.Error) {
	time.Sleep(p.wait)
	if namespace != appearance || key != colorScheme {
		return dbus.Variant{}, dbus.MakeFailedError(errors.New("unknown setting"))
	}
	return dbus.MakeVariant(dbus.MakeVariant(p.value)), nil
}

// privateBus starts a session bus of the test's own and answers its address.
func privateBus(t *testing.T) string {
	t.Helper()
	program, err := exec.LookPath("dbus-daemon")
	if err != nil {
		t.Fatalf("the tests of the portal need dbus-daemon: %v", err)
	}
	// Abstract addresses are isolated by the network namespace. A private random temp
	// directory gives each bus a unique name, hashed to stay below the Unix 108-byte limit.
	sum := sha256.Sum256([]byte(t.TempDir()))
	address := "unix:abstract=sepia-window-test-" + hex.EncodeToString(sum[:])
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
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	t.Cleanup(cancel)
	conn, err := dbus.Connect(address, dbus.WithContext(ctx))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { conn.Close() })
	return conn
}

func servePortal(t *testing.T, address string, p portal) {
	t.Helper()
	conn := connect(t, address)
	if err := conn.Export(p, portalPath, portalInterface); err != nil {
		t.Fatal(err)
	}
	if reply, err := conn.RequestName(portalService, dbus.NameFlagDoNotQueue); err != nil || reply != dbus.RequestNameReplyPrimaryOwner {
		t.Fatalf("the portal's name is not taken: %v", err)
	}
}

func TestTheSystemsAppearanceIsReadFromThePortal(t *testing.T) {
	for _, c := range []struct {
		name  string
		value any
		dark  bool
	}{{"prefers dark", uint32(1), true}, {"prefers light", uint32(2), false}, {"no preference", uint32(0), false}, {"another shape", "dark", false}} {
		t.Run(c.name, func(t *testing.T) {
			address := privateBus(t)
			servePortal(t, address, portal{value: c.value})
			if got := PrefersDark(connect(t, address), time.Second); got != c.dark {
				t.Fatalf("the portal's %v is read as dark=%v", c.value, got)
			}
		})
	}
}

func TestAPortalThatDoesNotAnswerInTimeIsNoPreference(t *testing.T) {
	address := privateBus(t)
	servePortal(t, address, portal{value: uint32(1), wait: 3 * time.Second})
	began := time.Now()
	if PrefersDark(connect(t, address), 200*time.Millisecond) {
		t.Fatal("a portal that answers past the wait is taken at its word")
	}
	if waited := time.Since(began); waited > 2*time.Second {
		t.Fatalf("the window waited %s for the portal, past its bound", waited)
	}
}

func TestNoBusAndNoPortalAreNoPreference(t *testing.T) {
	if PrefersDark(nil, time.Second) {
		t.Fatal("no bus is read as a dark preference")
	}
	if PrefersDark(connect(t, privateBus(t)), time.Second) {
		t.Fatal("a bus without a portal is read as a dark preference")
	}
}

func TestAPortalThatIsNotRunningIsNotStarted(t *testing.T) {
	// A bus whose services may be started: the portal is one, which writes a mark when it starts.
	dir := t.TempDir()
	mark := filepath.Join(dir, "started")
	services := filepath.Join(dir, "services")
	if err := os.MkdirAll(services, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(services, portalService+".service"), []byte("[D-BUS Service]\nName="+portalService+"\nExec=/bin/sh -c 'echo started > "+mark+"'\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	config := filepath.Join(dir, "bus.conf")
	address := "unix:path=" + filepath.Join(dir, "bus")
	if err := os.WriteFile(config, []byte(`<!DOCTYPE busconfig PUBLIC "-//freedesktop//DTD D-Bus Bus Configuration 1.0//EN" "http://www.freedesktop.org/standards/dbus/1.0/busconfig.dtd">
<busconfig><type>session</type><listen>`+address+`</listen><servicedir>`+services+`</servicedir><auth>EXTERNAL</auth>
<policy context="default"><allow send_destination="*" eavesdrop="true"/><allow eavesdrop="true"/><allow own="*"/></policy></busconfig>`), 0o600); err != nil {
		t.Fatal(err)
	}
	program, err := exec.LookPath("dbus-daemon")
	if err != nil {
		t.Fatalf("the tests of the portal need dbus-daemon: %v", err)
	}
	daemon := exec.Command(program, "--config-file="+config, "--nofork", "--nopidfile", "--print-address=1")
	out, _ := daemon.StdoutPipe()
	if err := daemon.Start(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { daemon.Process.Kill(); daemon.Wait() })
	if _, err := bufio.NewReader(out).ReadString('\n'); err != nil {
		t.Fatalf("the bus says no address: %v", err)
	}
	PrefersDark(connect(t, address), time.Second)
	time.Sleep(300 * time.Millisecond)
	if _, err := os.Stat(mark); err == nil {
		t.Fatal("the question of the window started the portal")
	}
}

func TestThePlaceOfAWindowIsTheOneKeptAndNeverUnderTheSmallest(t *testing.T) {
	if got := PlaceOf(nil); got != (Place{Width: DefaultWidth, Height: DefaultHeight}) {
		t.Fatalf("a window of no kept place opens as %+v", got)
	}
	kept := PlaceOf(&state.Window{X: 10, Y: 20, Width: 300, Height: 200, Maximised: true})
	if kept != (Place{Width: MinWidth, Height: MinHeight, Maximised: true, Positioned: true, X: 10, Y: 20}) {
		t.Fatalf("a window kept smaller than the page's breakpoint opens as %+v", kept)
	}
	if got := PlaceOf(&state.Window{X: -5, Y: 7, Width: 1000, Height: 700}); got != (Place{Width: 1000, Height: 700, Positioned: true, X: -5, Y: 7}) {
		t.Fatalf("a window kept at its place opens as %+v", got)
	}
}

// dataRoot is a data root of the test's own, private as the carrier's is.
func dataRoot(t *testing.T) string {
	t.Helper()
	data := filepath.Join(t.TempDir(), "sepia")
	if err := os.Mkdir(data, 0o700); err != nil {
		t.Fatal(err)
	}
	return data
}

func TestTheThemeChosenIsWrittenAndTheWindowsPlaceKept(t *testing.T) {
	data := dataRoot(t)
	kept := NewKept(data, state.State{Theme: "system", Window: &state.Window{Width: 900, Height: 700}})
	if err := kept.Theme("dark"); err != nil {
		t.Fatal(err)
	}
	read := state.Read(data, &bytes.Buffer{})
	if read.Theme != "dark" || read.Window == nil || read.Window.Width != 900 {
		t.Fatalf("the file keeps %+v once the theme is chosen, where dark and the window's place are", read)
	}
	if err := kept.Place(func() (state.Window, bool) { return state.Window{X: 1, Y: 2, Width: 1100, Height: 750}, true }, time.Second); err != nil {
		t.Fatal(err)
	}
	read = state.Read(data, &bytes.Buffer{})
	if read.Theme != "dark" || read.Window == nil || *read.Window != (state.Window{X: 1, Y: 2, Width: 1100, Height: 750}) {
		t.Fatalf("the file keeps %+v once the place is read, where the theme and the new place are", read)
	}
}

func TestAPlaceNotReadInTimeLeavesTheOneKept(t *testing.T) {
	data := dataRoot(t)
	kept := NewKept(data, state.State{Theme: "light", Window: &state.Window{Width: 900, Height: 700}})
	hung := make(chan struct{})
	defer close(hung)
	done := make(chan error, 1)
	go func() {
		done <- kept.Place(func() (state.Window, bool) { <-hung; return state.Window{Width: 1, Height: 1}, true }, 200*time.Millisecond)
	}()
	select {
	case err := <-done:
		if err != nil {
			t.Fatal(err)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("the desktop waits past its bound for a window whose loop ends")
	}
	read := state.Read(data, &bytes.Buffer{})
	if read.Window == nil || read.Window.Width != 900 || read.Theme != "light" {
		t.Fatalf("a place not read in time wrote %+v", read)
	}
}

func TestAWindowNotDrawnYetLeavesThePlaceKept(t *testing.T) {
	data := dataRoot(t)
	kept := NewKept(data, state.State{Theme: "light", Window: &state.Window{Width: 900, Height: 700}})
	for _, read := range []func() (state.Window, bool){
		func() (state.Window, bool) { return state.Window{}, false },
		func() (state.Window, bool) { return state.Window{X: 3, Y: 4}, true },
	} {
		if err := kept.Place(read, time.Second); err != nil {
			t.Fatal(err)
		}
		if got := state.Read(data, &bytes.Buffer{}); got.Window == nil || got.Window.Width != 900 {
			t.Fatalf("a window not drawn yet wrote the place %+v", got.Window)
		}
	}
}

// codes is the proxy's codes, as the binding is handed them.
type codes string

func (c codes) Code() string { return string(c) }

type themes struct{ kept []string }

func (th *themes) SetTheme(theme string) error { th.kept = append(th.kept, theme); return nil }

type languages struct{ kept []string }

func (l *languages) SetLanguage(choice string) error { l.kept = append(l.kept, choice); return nil }

type notes struct{ sent []bridge.Note }

func (n *notes) Notify(note bridge.Note) error { n.sent = append(n.sent, note); return nil }

func TestACodeIsGivenOnlyInThePagesShape(t *testing.T) {
	good := strings.Repeat("aZ0-_", 9)
	for code, want := range map[string]string{"": "", good: good, "un code": "", "a/b": "", strings.Repeat("a", bridge.MostCode+1): ""} {
		if got := (&Bindings{Codes: codes(code)}).Code(); got != want {
			t.Fatalf("the proxy's code %q is given as %q", code, got)
		}
	}
}

func TestANotificationIsHeldBeforeItIsSent(t *testing.T) {
	sent := &notes{}
	b := &Bindings{Notifier: sent}
	if err := b.Notify("sepia-fil", "sepia · Fil 1 · projet", "a <b>gras</b> & co"); err != nil {
		t.Fatal(err)
	}
	if len(sent.sent) != 1 || sent.sent[0].Body != "a &lt;b&gt;gras&lt;/b&gt; &amp; co" || sent.sent[0].Thread != "fil" {
		t.Fatalf("the notifier is handed %+v", sent.sent)
	}
	for _, refused := range [][3]string{{"autre", "titre", "corps"}, {"sepia-fil", "", "corps"}, {"sepia-fil", strings.Repeat("t", bridge.MostTitle+1), "corps"}} {
		if err := b.Notify(refused[0], refused[1], refused[2]); err == nil {
			t.Fatalf("the notification %q is sent", refused)
		}
	}
	if len(sent.sent) != 1 {
		t.Fatalf("a refused notification reached the notifier: %+v", sent.sent)
	}
	if err := (&Bindings{}).Notify("sepia", "titre", "corps"); !errors.Is(err, ErrNoNotifier) {
		t.Fatalf("a session without a notification server says %v", err)
	}
}

func TestOnlyAnHttpAddressOfALinkIsOpened(t *testing.T) {
	var opened []string
	b := &Bindings{Open: func(address string) error { opened = append(opened, address); return nil }}
	if err := b.OpenExternal("https://example.com/a?b=1"); err != nil {
		t.Fatal(err)
	}
	for _, refused := range []string{"javascript:alert(1)", "file:///etc/passwd", "http://user@example.com/", "https://exa mple.com/", "wails://wails/"} {
		if err := b.OpenExternal(refused); err == nil {
			t.Fatalf("%q is opened", refused)
		}
	}
	if len(opened) != 1 || opened[0] != "https://example.com/a?b=1" {
		t.Fatalf("the opener is handed %q", opened)
	}
}

func TestAThemeIsKeptForTheNextDocumentAndTheNextStart(t *testing.T) {
	data := dataRoot(t)
	kept := &themes{}
	b := &Bindings{Themes: kept, Kept: NewKept(data, state.State{Theme: "system"})}
	if err := b.SetTheme("blue"); err == nil {
		t.Fatal("a theme the page does not draw is kept")
	}
	if _, err := os.Stat(state.Path(data)); err == nil || len(kept.kept) != 0 {
		t.Fatalf("a refused theme reached the proxy (%q) or the file", kept.kept)
	}
	if err := b.SetTheme("light"); err != nil {
		t.Fatal(err)
	}
	if len(kept.kept) != 1 || kept.kept[0] != "light" {
		t.Fatalf("the proxy keeps %q", kept.kept)
	}
	if got := state.Read(data, &bytes.Buffer{}).Theme; got != "light" {
		t.Fatalf("the file keeps the theme %q", got)
	}
}

func TestALanguageIsKeptForTheNextDocumentAndTheNextStart(t *testing.T) {
	data := dataRoot(t)
	kept := &languages{}
	b := &Bindings{Languages: kept, Kept: NewKept(data, state.State{Theme: "dark", Language: "system", Window: &state.Window{Width: 900, Height: 700}})}
	for _, refused := range []string{"", "de", "FR", "fr-FR"} {
		if err := b.SetLanguage(refused); err == nil {
			t.Fatalf("%q is kept", refused)
		}
	}
	if _, err := os.Stat(state.Path(data)); err == nil || len(kept.kept) != 0 {
		t.Fatalf("a refused choice reached the proxy (%q) or the file", kept.kept)
	}
	if err := b.SetLanguage("en"); err != nil {
		t.Fatal(err)
	}
	if len(kept.kept) != 1 || kept.kept[0] != "en" {
		t.Fatalf("the proxy keeps %q", kept.kept)
	}
	read := state.Read(data, &bytes.Buffer{})
	if read.Language != "en" || read.Theme != "dark" || read.Window == nil || read.Window.Width != 900 {
		t.Fatalf("the file keeps %+v, where en, the theme and the place are", read)
	}
	if err := b.Kept.Theme("light"); err != nil {
		t.Fatal(err)
	}
	if read := state.Read(data, &bytes.Buffer{}); read.Language != "en" {
		t.Fatalf("a theme chosen after it took the language away: %+v", read)
	}
}

func TestAFolderOfTheDialogIsHeldAndTheBrowserOpened(t *testing.T) {
	b := &Bindings{Picker: &bridge.Picker{Open: func() (string, error) { return "relatif/dossier", nil }}}
	if _, err := b.PickFolder(); err == nil {
		t.Fatal("a folder the page cannot write as it is is handed to the page")
	}
	opened := 0
	(&Bindings{Browser: func() { opened++ }}).OpenInBrowser()
	if opened != 1 {
		t.Fatalf("the browser is opened %d times", opened)
	}
}

func TestBroughtGivesTheGestureThePageNamesOnceAndRefusesAnyOtherName(t *testing.T) {
	gestures := brought.New(nil)
	b := &Bindings{Gestures: gestures}
	gestures.Pasted([]byte("\x89PNG\r\n\x1a\n…"))
	for _, name := range []string{"", "Paste", "clipboard", "paste\x00"} {
		if _, err := b.Brought(name); err == nil {
			t.Fatalf("%q is taken for a gesture", name)
		}
	}
	got, err := b.Brought("paste")
	if err != nil || len(got.Images) != 1 || got.Images[0].MimeType != "image/png" {
		t.Fatalf("the paste, after names that are no gesture took nothing: %+v %v", got, err)
	}
	start := time.Now()
	if again, err := b.Brought("paste"); err != nil || len(again.Images) != 0 {
		t.Fatalf("the paste is given once: %+v %v", again, err)
	}
	if waited := time.Since(start); waited < BroughtWait {
		t.Fatalf("an ask waits %v for the gesture it follows, not %v", BroughtWait, waited)
	}
}

func TestTheWindowKnowsThePageAsThePageSaysIt(t *testing.T) {
	page, err := os.ReadFile("../../../gui/page/desktop.js")
	if err != nil {
		t.Fatal(err)
	}
	bindings := regexp.MustCompile(`BINDINGS = Object\.freeze\(\[([^\]]*)\]\)`).FindSubmatch(page)
	if bindings == nil {
		t.Fatal("desktop.js names no BINDINGS")
	}
	var names []string
	for _, quoted := range regexp.MustCompile(`"([A-Za-z]+)"`).FindAllSubmatch(bindings[1], -1) {
		names = append(names, string(quoted[1]))
	}
	if !slices.Equal(names, BindingNames) {
		t.Fatalf("the page calls the bindings %q, the window gives %q", names, BindingNames)
	}
	if !bytes.Contains(page, []byte(`FIL_EVENT = "`+ThreadEvent+`"`)) {
		t.Fatalf("the page does not hear the event %q", ThreadEvent)
	}
	if Home != proxy.PageOrigin+"/" {
		t.Fatalf("the frame's home %q is not the proxy's origin %q", Home, proxy.PageOrigin)
	}
}

func TestTheIconIsThePackagesAndTheGroundTheViewsOwn(t *testing.T) {
	shipped, err := os.ReadFile("../../../debian/sepia.svg")
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(shipped, Icon) {
		t.Fatal("the window's icon is not debian/sepia.svg")
	}
	style, err := os.ReadFile("../proxy/views/sepia-desktop.css")
	if err != nil {
		t.Fatal(err)
	}
	found := regexp.MustCompile(`--ground: light-dark\(#([0-9a-f]{6}), #([0-9a-f]{6})\)`).FindSubmatch(style)
	if found == nil {
		t.Fatal("the views have no ground")
	}
	hex := func(c Colour) string { return hex2(c.R) + hex2(c.G) + hex2(c.B) }
	if hex(LightGround) != string(found[1]) || hex(DarkGround) != string(found[2]) {
		t.Fatalf("the window's grounds %s and %s are not the views' %s and %s", hex(LightGround), hex(DarkGround), found[1], found[2])
	}
	for theme, want := range map[[2]string]Colour{{"dark", "false"}: DarkGround, {"light", "true"}: LightGround, {"system", "true"}: DarkGround, {"system", "false"}: LightGround} {
		if got := GroundOf(theme[0], theme[1] == "true"); got != want {
			t.Fatalf("the theme %s with a dark system %s is drawn on %v", theme[0], theme[1], got)
		}
	}
	if !IsDarkTheme("Adwaita:dark") || IsDarkTheme("Adwaita") || IsDarkTheme("dark") {
		t.Fatal("GTK's dark variant is read otherwise than <theme>:dark")
	}
}

func hex2(value uint8) string {
	const digits = "0123456789abcdef"
	return string([]byte{digits[value>>4], digits[value&15]})
}

func TestTheWindowGoesNowhereButHome(t *testing.T) {
	if !MayNavigate(Home) {
		t.Fatalf("the window may not go to its home %q", Home)
	}
	for _, away := range []string{
		"http://127.0.0.1:8765/evil.html", "https://example.com/", "file:///tmp/evil.html", "about:blank",
		"wails://wails/index.html", "wails://wails/#x", "wails://wails/?x", "wails://wails", "wails://other/",
		"WAILS://wails/", "wails://wails//", "javascript:void 0", "data:text/html,x", "",
	} {
		if MayNavigate(away) {
			t.Errorf("the window may go to %q", away)
		}
	}
}

func TestARefusedNavigationIsSaidByItsSchemeAndHostAlone(t *testing.T) {
	t.Setenv("SEPIA_LANGUAGE", "en")
	for address, said := range map[string]string{
		"http://user:secret@127.0.0.1:8765/evil.html?token=abc#frag": "http://127.0.0.1:8765",
		"file:///home/jo/notes.txt":                                  "file:",
		"about:blank":                                                "about:",
		"%zz":                                                        "an unreadable address",
		"":                                                           "an unreadable address",
	} {
		if got := NavigationTarget(address); got != said {
			t.Errorf("NavigationTarget(%q) = %q, where %q", address, got, said)
		}
	}
}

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
