// Package brought keeps what a native gesture of the user brought to the window: files dropped on it
// from another program, an image pasted from the clipboard. The window's own GTK handlers on the
// webview see those gestures (desktop/bring.go), and no script of the page can make one: a drop a
// script forges reaches Wails' bus (`wails:file-drop`), never these handlers. The page takes what a
// gesture brought once, within Fresh of it, through a binding; it never names a path. Nothing of this
// package imports Wails or needs cgo.
package brought

import (
	"bytes"
	"errors"
	"io"
	"os"
	"sepia/carrier/instance"
	"sync"
	"syscall"
	"time"
)

// The bounds of what a gesture brings.
const (
	// Fresh is how long what a gesture brought may be taken.
	Fresh = 10 * time.Second
	// MostBytes is the bytes of an image at most: MAX_FILE of gui/page/images.js.
	MostBytes = 50 << 20
	// MostImages is the images of a message at most: MAX_IMAGES of gui/page/bounds.js.
	MostImages = 4
	// MostPaths is the paths of one drop kept at most; the others are counted as ignored.
	MostPaths = 64
)

// ReadFor is how long a file a drop brought is read for: a pipe or a terminal that holds its data
// back is not waited for past it (a variable for the tests).
var ReadFor = 2 * time.Second

// Kind is the gesture that brought something: a drop or a paste.
type Kind string

const (
	Drop  Kind = "drop"
	Paste Kind = "paste"
)

// ErrKind says that the page asked for a gesture that is neither a drop nor a paste.
var ErrKind = instance.Error("desktop.gestureRefused", nil)

// KindOf holds a kind the page names to the two there are.
func KindOf(name string) (Kind, error) {
	switch Kind(name) {
	case Drop, Paste:
		return Kind(name), nil
	}
	return "", ErrKind
}

// Image is an image a gesture brought: its type as its first bytes say it, and its bytes (base64 in
// the JSON the page is given).
type Image struct {
	MimeType string `json:"mimeType"`
	Data     []byte `json:"data"`
}

// Taken is what the page is given of a gesture: its images, and how many of the things it brought
// are not (not an image, not a regular file, too large, past MostImages).
type Taken struct {
	Images  []Image `json:"images"`
	Ignored int     `json:"ignored"`
}

// Store keeps the latest gesture, one at a time: a drop's paths or a paste's bytes.
type Store struct {
	mu      sync.Mutex
	now     func() time.Time
	kind    Kind
	paths   []string
	pasted  []byte
	at      time.Time
	ignored int
	// seen is closed and replaced at each gesture: a Take that waits for one is woken.
	seen chan struct{}
}

// New makes an empty store; now is the clock (time.Now where nil).
func New(now func() time.Time) *Store {
	if now == nil {
		now = time.Now
	}
	return &Store{now: now, seen: make(chan struct{})}
}

func (s *Store) keep(kind Kind, paths []string, pasted []byte, ignored int) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.kind, s.paths, s.pasted, s.ignored, s.at = kind, paths, pasted, ignored, s.now()
	close(s.seen)
	s.seen = make(chan struct{})
}

// Dropped keeps the paths a drop brought (absolute: GTK's of a local file), in place of what was
// kept: MostPaths at most, the others counted as ignored.
func (s *Store) Dropped(paths []string) {
	var kept []string
	ignored := 0
	for _, path := range paths {
		if len(kept) == MostPaths {
			ignored++
			continue
		}
		kept = append(kept, path)
	}
	s.keep(Drop, kept, nil, ignored)
}

// Pasted keeps the PNG a paste brought, in place of what was kept; nil is a paste whose image could
// not be kept, counted as ignored.
func (s *Store) Pasted(png []byte) {
	s.keep(Paste, nil, append([]byte{}, png...), 0)
}

// Take gives what the latest gesture of that kind brought, once, when it was made within Fresh;
// it waits up to wait for one when there is none. What it gives is forgotten.
func (s *Store) Take(kind Kind, wait time.Duration) Taken {
	deadline := s.now().Add(wait)
	for {
		s.mu.Lock()
		if s.kind == kind && s.now().Sub(s.at) <= Fresh {
			paths, pasted, ignored := s.paths, s.pasted, s.ignored
			s.kind, s.paths, s.pasted, s.ignored = "", nil, nil, 0
			s.mu.Unlock()
			return taken(paths, pasted, ignored)
		}
		seen := s.seen
		s.mu.Unlock()
		left := deadline.Sub(s.now())
		if left <= 0 {
			return Taken{Images: []Image{}}
		}
		select {
		case <-seen:
		case <-time.After(left):
		}
	}
}

// taken reads what a gesture brought: each image held to its bytes, MostImages at most.
func taken(paths []string, pasted []byte, ignored int) Taken {
	out := Taken{Images: []Image{}, Ignored: ignored}
	add := func(data []byte) {
		mime := MimeOf(data)
		if mime == "" {
			out.Ignored++
			return
		}
		out.Images = append(out.Images, Image{MimeType: mime, Data: data})
	}
	if pasted != nil {
		if len(pasted) > MostBytes {
			out.Ignored++
		} else {
			add(pasted)
		}
	}
	for _, path := range paths {
		// Past MostImages images, no other file is opened: each would be ignored.
		if len(out.Images) == MostImages {
			out.Ignored++
			continue
		}
		data, err := readImage(path)
		if err != nil {
			out.Ignored++
			continue
		}
		add(data)
	}
	return out
}

// errTooLarge says that a file dropped holds more than MostBytes.
var errTooLarge = errors.New("larger than an image may be")

// readImage reads a file a drop brought, MostBytes at most, within ReadFor. It is opened without
// waiting (a pipe with no writer, a leased file), a pipe or a terminal that holds its data back is
// read until ReadFor alone, and a folder is no file to read.
func readImage(path string) ([]byte, error) {
	file, err := os.OpenFile(path, os.O_RDONLY|syscall.O_NONBLOCK, 0)
	if err != nil {
		return nil, err
	}
	defer file.Close()
	// A regular file has no deadline (os.ErrNoDeadline), and is read to its end or the bound.
	if err := file.SetReadDeadline(time.Now().Add(ReadFor)); err != nil && !errors.Is(err, os.ErrNoDeadline) {
		return nil, err
	}
	data, err := io.ReadAll(io.LimitReader(file, MostBytes+1))
	if err != nil {
		return nil, err
	}
	if len(data) > MostBytes {
		return nil, errTooLarge
	}
	return data, nil
}

// MimeOf is the type of an image by its first bytes: PNG, JPEG, GIF, WebP or BMP, and "" for
// anything else, whatever its name says.
func MimeOf(data []byte) string {
	switch {
	case bytes.HasPrefix(data, []byte("\x89PNG\r\n\x1a\n")):
		return "image/png"
	case bytes.HasPrefix(data, []byte{0xff, 0xd8, 0xff}):
		return "image/jpeg"
	case bytes.HasPrefix(data, []byte("GIF87a")), bytes.HasPrefix(data, []byte("GIF89a")):
		return "image/gif"
	case len(data) >= 12 && bytes.Equal(data[:4], []byte("RIFF")) && bytes.Equal(data[8:12], []byte("WEBP")):
		return "image/webp"
	case bytes.HasPrefix(data, []byte("BM")) && len(data) >= 26:
		return "image/bmp"
	}
	return ""
}
