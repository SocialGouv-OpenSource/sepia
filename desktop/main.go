//go:build desktop

// sepia-desktop: the one interface of the user's agent directory in a window of its own. The
// desktop is its supervisor, the twin of `sepia self launch`: before any window it takes the
// interface's lock (carrier/instance), or hands its folders to the desktop that holds it and opens
// none; it starts the server, `sepia self gui --desktop` of the carrier beside it, with the lock as
// descriptor 3, and starts it again when the user asks. The page is the window's main frame at
// `wails://wails/`, served by the proxy (internal/proxy), which holds the server's key and hands
// the page a token of its own; while no server is ready the frame shows the proxy's views.
//
// Built on the host against its WebKitGTK, with the tags desktop,webkit2_41,production (`task
// desktop`). Its core is tested without a window (`task desktop:test`); the window itself by the
// smoke (`task desktop:smoke`).
package main

import (
	"context"
	"fmt"
	"os"
	"os/signal"
	"path/filepath"
	"sync"
	"sync/atomic"
	"syscall"
	"time"

	"github.com/godbus/dbus/v5"
	"github.com/wailsapp/wails/v2"
	"github.com/wailsapp/wails/v2/pkg/options"
	"github.com/wailsapp/wails/v2/pkg/options/assetserver"
	"github.com/wailsapp/wails/v2/pkg/options/linux"
	"github.com/wailsapp/wails/v2/pkg/runtime"

	"sepia/carrier/instance"
	"sepia/desktop/internal/bridge"
	"sepia/desktop/internal/children"
	"sepia/desktop/internal/notify"
	"sepia/desktop/internal/proxy"
	"sepia/desktop/internal/state"
	"sepia/desktop/internal/supervisor"
	"sepia/desktop/internal/window"
)

// usage is what `sepia-desktop --help` says.
const usage = `Utilisation : sepia-desktop [DOSSIER…]

Ouvre sepia dans sa fenêtre. Chaque DOSSIER nommé est proposé dans la fenêtre : il n'est ajouté
qu'une fois « Ajouter » choisi. Un second sepia-desktop montre la fenêtre déjà ouverte et lui
propose ses dossiers.
`

// placeWaits bounds the read of the window's place when the desktop quits.
const placeWaits = 500 * time.Millisecond

func main() {
	os.Exit(run())
}

func run() int {
	for _, word := range os.Args[1:] {
		if word == "--help" || word == "-h" {
			fmt.Print(usage)
			return 0
		}
	}
	carrier, err := carrierBeside()
	if err != nil {
		return said("le programme sepia n'est pas trouvé à côté de sepia-desktop : " + err.Error())
	}
	base, err := realHome()
	if err != nil {
		return said("le dossier personnel ne peut pas être lu : " + err.Error())
	}
	here, _ := os.Getwd()
	folders, err := bridge.FoldersOf(os.Args[1:], here)
	if err != nil {
		return said(err.Error())
	}
	data, err := instance.DataRoot()
	if err != nil {
		return said(err.Error())
	}
	read := state.Read(data, os.Stderr)
	kept := window.NewKept(data, read)
	place := window.PlaceOf(read.Window)

	// The session bus carries the notifications and the system's appearance; a session without one
	// has neither.
	bus, busErr := dbus.ConnectSessionBus()
	if busErr != nil {
		bus = nil
	}
	systemDark := false
	environment, err := window.Prepare(window.Process{Environ: os.Environ, Lookup: os.LookupEnv, Set: os.Setenv}, func() bool {
		systemDark = window.PrefersDark(bus, window.PortalWaits)
		return systemDark
	})
	if err != nil {
		return said("l'environnement de la fenêtre ne peut pas être préparé : " + err.Error())
	}
	if theme, set := os.LookupEnv(window.ThemeVariable); set {
		systemDark = window.IsDarkTheme(theme)
	}

	host := &host{}
	// « Système » in the window is the desktop's language, read once from the environment it started
	// in: what the server and its pi are handed too.
	pages := proxy.New(read.Theme, read.Language, proxy.SystemLanguage(environment, os.Stderr))
	supervised := supervisor.Defaults
	supervised.Carrier, supervised.Environment, supervised.Base, supervised.Folders = carrier, environment, base, folders
	supervised.Proxy, supervised.Spawner, supervised.Window, supervised.Dialog = pages, children.NewSpawner(), host, host
	supervised.Log, supervised.Exit = os.Stderr, os.Exit
	supervised.Save = func() {
		if err := kept.Place(func() (state.Window, bool) { return host.place() }, placeWaits); err != nil {
			fmt.Fprintf(os.Stderr, "sepia-desktop: l'état de la fenêtre n'est pas écrit : %v\n", err)
		}
	}
	sup, err := supervisor.New(supervised)
	if err != nil {
		return said(err.Error())
	}
	hold, err := sup.Begin()
	if err != nil {
		return said(err.Error())
	}
	if !hold {
		// Another desktop holds the interface: it raised its window, and its server was handed the
		// folders as proposals.
		return 0
	}

	// SIGTERM and SIGINT let everything go, then end the desktop with 128 and the signal's number.
	// Wails hears them too and quits its window: whichever path ends the process, its status is
	// the signal's.
	var signalled atomic.Int32
	signals := make(chan os.Signal, 1)
	signal.Notify(signals, syscall.SIGTERM, syscall.SIGINT)
	go func() {
		got := int32((<-signals).(syscall.Signal))
		signalled.Store(got)
		sup.Shutdown()
		os.Exit(128 + int(got))
	}()

	var notifier window.Notifier
	if bus != nil {
		if sent, err := notify.New(bus, host.clicked); err == nil {
			notifier = sent
		} else {
			fmt.Fprintf(os.Stderr, "sepia-desktop: les notifications ne sont pas entendues : %v\n", err)
		}
	}
	desktop := &Desktop{core: &window.Bindings{
		Codes:    pages,
		Picker:   &bridge.Picker{Open: host.folder},
		Notifier: notifier,
		Open: func(address string) error {
			return instance.OpenAddress(address, func(status string) {
				fmt.Fprintf(os.Stderr, "sepia-desktop: le lien n'a pas été ouvert (%s)\n", status)
			})
		},
		Themes:    pages,
		Languages: pages,
		Kept:      kept,
		Browser:   sup.OpenInBrowser,
		Gestures:  broughtStore,
	}}

	ground := window.GroundOf(read.Theme, systemDark)
	var firstLoad sync.Once
	err = wails.Run(&options.App{
		Title:            "sepia",
		Width:            place.Width,
		Height:           place.Height,
		MinWidth:         window.MinWidth,
		MinHeight:        window.MinHeight,
		WindowStartState: startState(place),
		BackgroundColour: &options.RGBA{R: ground.R, G: ground.G, B: ground.B, A: 255},
		// The proxy answers every request of the main frame: no asset of Wails' own is served.
		AssetServer: &assetserver.Options{Assets: nil, Handler: pages},
		Bind:        []interface{}{desktop},
		// Bindings answer the main frame's own origin, and no other.
		BindingsAllowedOrigins: "",
		// The lock of the interface is the one instance: Wails' own lock fails open without a bus
		// and answers any process of the bus.
		SingleInstanceLock: nil,
		// Paste, copy and select in the page; no inspector: the production tag leaves it out.
		EnableDefaultContextMenu: true,
		Logger:                   bridge.NewLogger(os.Stderr),
		OnStartup: func(ctx context.Context) {
			host.started(ctx)
			// Every navigation of the webview is asked of window.MayNavigate (navigation.go).
			guardNavigation()
			// What a native drop or paste brings the window (bring.go).
			listenForGestures()
			go sup.Run()
		},
		OnDomReady: func(ctx context.Context) {
			// Behind the navigation policy: a frame that stands elsewhere once its load has finished.
			runtime.WindowExecJS(ctx, window.FrameGuard)
			firstLoad.Do(func() {
				if place.Positioned && !place.Maximised {
					runtime.WindowSetPosition(ctx, place.X, place.Y)
				}
				host.up.Store(true)
			})
		},
		OnBeforeClose: func(ctx context.Context) bool { return sup.BeforeClose() },
		OnShutdown: func(ctx context.Context) {
			host.up.Store(false)
			sup.Shutdown()
		},
		Linux: &linux.Options{Icon: window.Icon, ProgramName: "sepia-desktop", WebviewGpuPolicy: linux.WebviewGpuPolicyOnDemand},
	})
	sup.Shutdown()
	if err != nil {
		return said(err.Error())
	}
	if got := signalled.Load(); got != 0 {
		return 128 + int(got)
	}
	return 0
}

// startState opens the window maximised where it was left so.
func startState(place window.Place) options.WindowStartState {
	if place.Maximised {
		return options.Maximised
	}
	return options.Normal
}

// place reads the window's place while its loop runs.
func (h *host) place() (state.Window, bool) {
	ctx := h.context()
	if ctx == nil || !h.up.Load() {
		return state.Window{}, false
	}
	x, y := runtime.WindowGetPosition(ctx)
	width, height := runtime.WindowGetSize(ctx)
	return state.Window{X: x, Y: y, Width: width, Height: height, Maximised: runtime.WindowIsMaximised(ctx)}, true
}

// said writes what went wrong, in French, and answers a failure.
func said(text string) int {
	fmt.Fprintln(os.Stderr, "sepia-desktop: "+bridge.Printable(text))
	return 1
}

// carrierBeside is the carrier installed beside this program, by its absolute path.
func carrierBeside() (string, error) {
	self, err := os.Executable()
	if err != nil {
		return "", err
	}
	self, err = filepath.EvalSymlinks(self)
	if err != nil {
		return "", err
	}
	return filepath.Join(filepath.Dir(self), "sepia"), nil
}

// realHome is the home folder made real: the folder the server starts in, and the base the lock's
// folder is computed from.
func realHome() (string, error) {
	home, err := os.UserHomeDir()
	if err != nil {
		return "", err
	}
	if !filepath.IsAbs(home) {
		return "", fmt.Errorf("%s n'est pas un chemin absolu", home)
	}
	return filepath.EvalSymlinks(home)
}
