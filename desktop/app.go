//go:build desktop

package main

// What the page and the supervisor reach of the window: the eight bindings the page calls on
// `window.go.main.Desktop`, and the window and its native dialogs as the supervisor asks them.

import (
	"context"
	"errors"
	"sync/atomic"

	"github.com/wailsapp/wails/v2/pkg/runtime"
	"sepia/carrier/instance"

	"sepia/desktop/internal/brought"
	"sepia/desktop/internal/window"
)

// Desktop is the struct Wails binds: its exported methods are the page's bindings, these eight and
// no other, each handed to the core that holds its arguments (internal/window).
type Desktop struct{ core *window.Bindings }

// Code is a one-time code for the page's token, "" while the interface is not ready.
func (d *Desktop) Code() string { return d.core.Code() }

// PickFolder opens the system's folder dialog: the folder chosen, "" when it was cancelled.
func (d *Desktop) PickFolder() (string, error) { return d.core.PickFolder() }

// Notify sends a notification of the page's.
func (d *Desktop) Notify(tag, title, body string) error { return d.core.Notify(tag, title, body) }

// OpenExternal opens the address of a link apart from the window.
func (d *Desktop) OpenExternal(address string) error { return d.core.OpenExternal(address) }

// SetTheme keeps the theme the page chose.
func (d *Desktop) SetTheme(theme string) error { return d.core.SetTheme(theme) }

// SetLanguage keeps the choice of language the page made.
func (d *Desktop) SetLanguage(choice string) error { return d.core.SetLanguage(choice) }

// OpenInBrowser opens the latest address of the server in the browser.
func (d *Desktop) OpenInBrowser() { d.core.OpenInBrowser() }

// Brought gives the images a native drop or paste of the user brought to the window, once.
func (d *Desktop) Brought(kind string) (brought.Taken, error) { return d.core.Brought(kind) }

// host is the window as the supervisor and the bindings ask it, once Wails has started it: before
// that, nothing is drawn and nothing is asked.
type host struct {
	ctx atomic.Pointer[context.Context]
	// up says that the window's loop runs and its main frame has loaded once: its place may be
	// read.
	up       atomic.Bool
	language func() string
}

func (h *host) started(ctx context.Context) { h.ctx.Store(&ctx) }

func (h *host) context() context.Context {
	if ctx := h.ctx.Load(); ctx != nil {
		return *ctx
	}
	return nil
}

// text follows the same live choice as the page and the proxy's own views.
func (h *host) text(key string) string { return instance.Text(h.language(), key, nil) }

// Raise shows the window and brings it out of its icon.
func (h *host) Raise() {
	if ctx := h.context(); ctx != nil {
		runtime.WindowShow(ctx)
		runtime.WindowUnminimise(ctx)
	}
}

// Reload loads the main frame again at its one address, where the proxy draws its state.
func (h *host) Reload() {
	if ctx := h.context(); ctx != nil {
		runtime.WindowExecJS(ctx, window.Reload)
	}
}

// Question decides from Wails' fixed response ID, never a translated button label. Wails
// v2.14's GTK backend uses system Yes/No buttons and maps GTK_RESPONSE_YES to "Yes".
// The message doubles every `%` (bridge.DialogText): GTK reads it as a format.
func (h *host) Question(title, message string) bool {
	ctx := h.context()
	if ctx == nil {
		return false
	}
	answer, err := runtime.MessageDialog(ctx, runtime.MessageDialogOptions{Type: runtime.QuestionDialog, Title: title, Message: message})
	return err == nil && answer == "Yes"
}

// Message says something, with one button.
func (h *host) Message(title, message string) {
	if ctx := h.context(); ctx != nil {
		_, _ = runtime.MessageDialog(ctx, runtime.MessageDialogOptions{Type: runtime.InfoDialog, Title: title, Message: message})
	}
}

// folder opens the system's folder dialog.
func (h *host) folder() (string, error) {
	ctx := h.context()
	if ctx == nil {
		return "", errors.New(h.text("desktop.noWindow"))
	}
	return runtime.OpenDirectoryDialog(ctx, runtime.OpenDialogOptions{Title: h.text("desktop.pickFolder"), CanCreateDirectories: true})
}

// clicked brings forward the thread of a notification the user clicked.
func (h *host) clicked(thread string) {
	h.Raise()
	if ctx := h.context(); ctx != nil && thread != "" {
		runtime.EventsEmit(ctx, window.ThreadEvent, thread)
	}
}
