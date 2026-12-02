package window

// What the desktop keeps from one start to the next (the state file of internal/state): the
// theme and the language the page chose and the window's place, held in memory and written whole at each change.

import (
	"sync"
	"time"

	"sepia/desktop/internal/state"
)

// The window's size where none is kept, and the smallest it is given: the page's breakpoint.
const (
	DefaultWidth  = 1280
	DefaultHeight = 800
	MinWidth      = 720
	MinHeight     = 480
)

// Place is where the window opens: its size, whether it is maximised, and its position where one
// is kept.
type Place struct {
	Width, Height int
	Maximised     bool
	// Positioned says whether X and Y are kept: the window is centred otherwise.
	Positioned bool
	X, Y       int
}

// PlaceOf is the place of a window kept, the default where none is, its size never under the
// smallest.
func PlaceOf(kept *state.Window) Place {
	if kept == nil {
		return Place{Width: DefaultWidth, Height: DefaultHeight}
	}
	return Place{Width: max(kept.Width, MinWidth), Height: max(kept.Height, MinHeight), Maximised: kept.Maximised, Positioned: true, X: kept.X, Y: kept.Y}
}

// Kept is the state file held in memory.
type Kept struct {
	data string

	mu    sync.Mutex
	state state.State
}

// NewKept holds a state read from the data root's file, and writes there.
func NewKept(data string, read state.State) *Kept {
	return &Kept{data: data, state: read}
}

// State is what is kept.
func (kept *Kept) State() state.State {
	kept.mu.Lock()
	defer kept.mu.Unlock()
	return kept.state
}

// Theme keeps a theme and writes the file.
func (kept *Kept) Theme(theme string) error {
	kept.mu.Lock()
	defer kept.mu.Unlock()
	next := kept.state
	next.Theme = theme
	if err := state.Write(kept.data, next); err != nil {
		return err
	}
	kept.state = next
	return nil
}

// Language keeps a choice of language and writes the file.
func (kept *Kept) Language(choice string) error {
	kept.mu.Lock()
	defer kept.mu.Unlock()
	next := kept.state
	next.Language = choice
	if err := state.Write(kept.data, next); err != nil {
		return err
	}
	kept.state = next
	return nil
}

// Place keeps the window's place as read answers it, within waits — read asks the window, whose
// loop may be ending — and writes the file; a place not read in time, or not read, leaves the one
// kept before.
func (kept *Kept) Place(read func() (state.Window, bool), waits time.Duration) error {
	type reading struct {
		place state.Window
		ok    bool
	}
	answer := make(chan reading, 1)
	go func() {
		place, ok := read()
		answer <- reading{place, ok}
	}()
	kept.mu.Lock()
	defer kept.mu.Unlock()
	next := kept.state
	select {
	case got := <-answer:
		// A window not drawn yet has no size: its place is not one to open at.
		if got.ok && got.place.Width > 0 && got.place.Height > 0 {
			next.Window = &got.place
		}
	case <-time.After(waits):
	}
	if err := state.Write(kept.data, next); err != nil {
		return err
	}
	kept.state = next
	return nil
}
