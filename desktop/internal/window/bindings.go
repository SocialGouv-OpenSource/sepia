package window

// The eight bindings the page calls on `window.go.main.Desktop` (gui/page/desktop.js), as
// desktop/app.go hands them to Wails. Any script of the main frame reaches them: each argument is
// held by the bridge before anything is done with it, whatever the page checked first.

import (
	"os"
	"sepia/carrier/instance"
	"time"

	"sepia/desktop/internal/bridge"
	"sepia/desktop/internal/brought"
)

// Codes gives the one-time codes the page trades for its token: the proxy's.
type Codes interface{ Code() string }

// Themes keeps the theme the next document is given: the proxy's.
type Themes interface{ SetTheme(string) error }

// Languages keeps the choice of language the next document is given: the proxy's.
type Languages interface{ SetLanguage(string) error }

// Notifier sends a notification the bridge held: the desktop's notifier.
type Notifier interface{ Notify(bridge.Note) error }

// Bindings are what the page may ask of the desktop.
type Bindings struct {
	Codes  Codes
	Picker *bridge.Picker
	// Notifier is nil where the session has no bus.
	Notifier Notifier
	// Open opens an address apart from the window, with the system's opener.
	Open      func(address string) error
	Themes    Themes
	Languages Languages
	Spoken    func() string
	Kept      *Kept
	// Browser opens the latest address of the server in the browser (D5a).
	Browser func()
	// Brought keeps what a native drop or paste brought to the window (desktop/bring.go).
	Gestures *brought.Store
}

// ErrNoNotifier says that the session has no notification server the desktop reaches.
var ErrNoNotifier = instance.Error("desktop.noNotifier", nil)

func (b *Bindings) localized(err error) error {
	language := instance.ProcessLanguage(os.Environ())
	if b.Spoken != nil {
		language = b.Spoken()
	}
	return instance.InLanguage(err, language)
}

// Code is a one-time code for the page's token: "" while the interface is not ready, and "" for
// a code of another shape than the page reads.
func (b *Bindings) Code() string {
	code := b.Codes.Code()
	if !bridge.Code(code) {
		return ""
	}
	return code
}

// PickFolder opens the system's folder dialog, one at a time: the folder chosen, "" when the
// dialog was cancelled.
func (b *Bindings) PickFolder() (string, error) {
	folder, err := b.Picker.Pick()
	return folder, b.localized(err)
}

// Notify sends a notification of the page's: a tag of the page's shape, a title and a body within
// their bounds, spelled out and the body's markup escaped.
func (b *Bindings) Notify(tag, title, body string) error {
	note, err := bridge.Notification(tag, title, body)
	if err != nil {
		return b.localized(err)
	}
	if b.Notifier == nil {
		return b.localized(ErrNoNotifier)
	}
	return b.localized(b.Notifier.Notify(note))
}

// OpenExternal opens an address of a link of the page apart from the window: http or https, a
// host, no user name, nothing that does not show as itself.
func (b *Bindings) OpenExternal(address string) error {
	held, err := bridge.ExternalURL(address)
	if err != nil {
		return b.localized(err)
	}
	return b.localized(b.Open(held))
}

// SetTheme keeps the theme the page chose: for the next document, and in the state file for the
// next start.
func (b *Bindings) SetTheme(theme string) error {
	held, err := bridge.Theme(theme)
	if err != nil {
		return b.localized(err)
	}
	if err := b.Themes.SetTheme(held); err != nil {
		return b.localized(err)
	}
	return b.localized(b.Kept.Theme(held))
}

// SetLanguage keeps the choice of language the page made: for the next document, which the page
// loads at once, and in the state file for the next start.
func (b *Bindings) SetLanguage(choice string) error {
	held, err := bridge.Language(choice)
	if err != nil {
		return b.localized(err)
	}
	if err := b.Languages.SetLanguage(held); err != nil {
		return b.localized(err)
	}
	return b.localized(b.Kept.Language(held))
}

// OpenInBrowser opens the latest address of the server in the browser: a page of the same server
// beside the window. Nothing is given back to the page.
func (b *Bindings) OpenInBrowser() {
	b.Browser()
}

// BroughtWait is how long the page's ask waits for the native gesture it follows: GTK's handlers on
// the webview run before WebKit hands the page its drop or its paste.
const BroughtWait = time.Second

// Brought gives the images a native drop or paste of the user brought to the window, once: a kind
// the page names of the two there are, and what that gesture brought within brought.Fresh of it.
func (b *Bindings) Brought(kind string) (brought.Taken, error) {
	held, err := brought.KindOf(kind)
	if err != nil {
		return brought.Taken{}, b.localized(err)
	}
	return b.Gestures.Take(held, BroughtWait), nil
}
