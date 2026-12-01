package brought

import (
	"fmt"
	"os"
	"path/filepath"
	"syscall"
	"testing"
	"time"
)

var pngHead = []byte("\x89PNG\r\n\x1a\nrest of a png")

// said is what a test says of what it was given: each image by its type and its length, never its bytes.
func said(got Taken) string {
	var parts []string
	for _, image := range got.Images {
		parts = append(parts, fmt.Sprintf("%s (%d bytes)", image.MimeType, len(image.Data)))
	}
	return fmt.Sprintf("images %v, ignored %d", parts, got.Ignored)
}

// clock is a time the test moves.
type clock struct{ at time.Time }

func (c *clock) now() time.Time { return c.at }

func file(t *testing.T, name string, data []byte) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), name)
	if err := os.WriteFile(path, data, 0o600); err != nil {
		t.Fatal(err)
	}
	return path
}

func TestADropIsTakenOnceAndAsTheImageItsBytesSay(t *testing.T) {
	c := &clock{at: time.Unix(1000, 0)}
	s := New(c.now)
	s.Dropped([]string{file(t, "photo.txt", pngHead)})
	got := s.Take(Drop, 0)
	if len(got.Images) != 1 || got.Images[0].MimeType != "image/png" || string(got.Images[0].Data) != string(pngHead) || got.Ignored != 0 {
		t.Fatalf("the dropped image, by its bytes whatever its name: %s", said(got))
	}
	if again := s.Take(Drop, 0); len(again.Images) != 0 || again.Ignored != 0 {
		t.Fatalf("what a drop brought is taken once: %s", said(again))
	}
}

func TestADropIsNotAPasteNorAPasteADrop(t *testing.T) {
	s := New(nil)
	s.Dropped([]string{file(t, "a.png", pngHead)})
	if got := s.Take(Paste, 0); len(got.Images) != 0 {
		t.Fatalf("a drop taken as a paste: %s", said(got))
	}
	s.Pasted(pngHead)
	if got := s.Take(Drop, 0); len(got.Images) != 0 {
		t.Fatalf("a paste taken as a drop: %s", said(got))
	}
	if got := s.Take(Paste, 0); len(got.Images) != 1 || got.Images[0].MimeType != "image/png" {
		t.Fatalf("the paste: %s", said(got))
	}
}

func TestWhatAGestureBroughtIsGoneOnceFreshHasPassed(t *testing.T) {
	c := &clock{at: time.Unix(1000, 0)}
	s := New(c.now)
	s.Pasted(pngHead)
	c.at = c.at.Add(Fresh + time.Millisecond)
	if got := s.Take(Paste, 0); len(got.Images) != 0 {
		t.Fatalf("a paste older than Fresh is not given: %s", said(got))
	}
	s.Pasted(pngHead)
	c.at = c.at.Add(Fresh)
	if got := s.Take(Paste, 0); len(got.Images) != 1 {
		t.Fatalf("a paste of Fresh ago is given: %s", said(got))
	}
}

func TestAGestureReplacesTheOneBefore(t *testing.T) {
	s := New(nil)
	s.Dropped([]string{file(t, "a.png", pngHead)})
	s.Dropped([]string{file(t, "b.gif", []byte("GIF89a…"))})
	got := s.Take(Drop, 0)
	if len(got.Images) != 1 || got.Images[0].MimeType != "image/gif" {
		t.Fatalf("the latest drop alone: %s", said(got))
	}
}

func TestADropGivesImagesAloneAndCountsWhatItIgnores(t *testing.T) {
	dir := t.TempDir()
	fifo := filepath.Join(dir, "pipe")
	if err := syscall.Mkfifo(fifo, 0o600); err != nil {
		t.Fatal(err)
	}
	big := filepath.Join(dir, "big.png")
	f, err := os.Create(big)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := f.Write(pngHead); err != nil {
		t.Fatal(err)
	}
	if err := f.Truncate(MostBytes + 1); err != nil {
		t.Fatal(err)
	}
	f.Close()
	s := New(nil)
	s.Dropped([]string{
		file(t, "note.png", []byte("not an image")),
		dir,
		fifo,
		big,
		filepath.Join(dir, "missing.png"),
		file(t, "a.jpg", []byte{0xff, 0xd8, 0xff, 0xe0}),
	})
	done := make(chan Taken, 1)
	go func() { done <- s.Take(Drop, 0) }()
	select {
	case got := <-done:
		if len(got.Images) != 1 || got.Images[0].MimeType != "image/jpeg" || got.Ignored != 5 {
			t.Fatalf("one image, five ignored (no image, a folder, a pipe, too large, missing): %s", said(got))
		}
	case <-time.After(5 * time.Second):
		t.Fatal("a pipe dropped is waited for")
	}
}

func TestADropGivesMostImagesAtMost(t *testing.T) {
	var paths []string
	for i := 0; i < MostImages+2; i++ {
		paths = append(paths, file(t, "i.png", pngHead))
	}
	s := New(nil)
	s.Dropped(paths)
	got := s.Take(Drop, 0)
	if len(got.Images) != MostImages || got.Ignored != 2 {
		t.Fatalf("MostImages images, the others ignored: %s", said(got))
	}
}

func TestADropKeepsMostPathsAtMost(t *testing.T) {
	paths := make([]string, MostPaths+3)
	for i := range paths {
		paths[i] = "/nowhere/x.png"
	}
	s := New(nil)
	s.Dropped(paths)
	s.mu.Lock()
	kept, ignored := len(s.paths), s.ignored
	s.mu.Unlock()
	if kept != MostPaths || ignored != 3 {
		t.Fatalf("MostPaths kept, the others counted: %d kept, %d ignored", kept, ignored)
	}
}

func TestAPasteLargerThanAnImageMayBeIsIgnored(t *testing.T) {
	s := New(nil)
	s.Pasted(append(append([]byte(nil), pngHead...), make([]byte, MostBytes)...))
	if got := s.Take(Paste, 0); len(got.Images) != 0 || got.Ignored != 1 {
		t.Fatalf("a paste past MostBytes: %s", said(got))
	}
}

func TestATakeWaitsForTheGestureItAsksFor(t *testing.T) {
	s := New(nil)
	done := make(chan Taken, 1)
	go func() { done <- s.Take(Paste, 5*time.Second) }()
	time.Sleep(50 * time.Millisecond)
	s.Dropped([]string{file(t, "a.png", pngHead)})
	s.Pasted(pngHead)
	select {
	case got := <-done:
		if len(got.Images) != 1 {
			t.Fatalf("the paste made while it waited: %s", said(got))
		}
	case <-time.After(5 * time.Second):
		t.Fatal("a take waits past a paste made meanwhile")
	}
	start := time.Now()
	if got := s.Take(Paste, 100*time.Millisecond); len(got.Images) != 0 {
		t.Fatalf("nothing more: %s", said(got))
	}
	if time.Since(start) < 100*time.Millisecond {
		t.Fatal("a take waits its time when nothing comes")
	}
}

func TestTheKindsArePasteAndDropAlone(t *testing.T) {
	for _, name := range []string{"drop", "paste"} {
		if kind, err := KindOf(name); err != nil || string(kind) != name {
			t.Fatalf("%q: %v", name, err)
		}
	}
	for _, name := range []string{"", "Drop", "drop ", "file", "clipboard"} {
		if _, err := KindOf(name); err == nil {
			t.Fatalf("%q taken for a kind", name)
		}
	}
}

func TestTheTypesOfAnImageAreSaidByItsFirstBytes(t *testing.T) {
	for want, data := range map[string][]byte{
		"image/png":  pngHead,
		"image/jpeg": {0xff, 0xd8, 0xff, 0xdb},
		"image/gif":  []byte("GIF87a1234"),
		"image/webp": []byte("RIFF\x00\x00\x00\x00WEBPVP8 "),
		"image/bmp":  append([]byte("BM"), make([]byte, 24)...),
		"":           []byte("<svg xmlns='http://www.w3.org/2000/svg'/>"),
	} {
		if got := MimeOf(data); got != want {
			t.Fatalf("%q: %q, want %q", data[:4], got, want)
		}
	}
	if MimeOf([]byte("RIFF\x00\x00\x00\x00WAVE")) != "" || MimeOf([]byte("BM")) != "" {
		t.Fatal("a WAVE or two bytes BM taken for an image")
	}
}

func TestAPasteWhoseImageCouldNotBeKeptIsCountedIgnored(t *testing.T) {
	s := New(nil)
	s.Pasted(nil)
	if got := s.Take(Paste, 0); len(got.Images) != 0 || got.Ignored != 1 {
		t.Fatalf("a paste of nothing: %s", said(got))
	}
}

func TestAPipeThatHoldsItsDataBackIsReadUntilReadForAlone(t *testing.T) {
	saved := ReadFor
	ReadFor = 200 * time.Millisecond
	defer func() { ReadFor = saved }()
	fifo := filepath.Join(t.TempDir(), "pipe")
	if err := syscall.Mkfifo(fifo, 0o600); err != nil {
		t.Fatal(err)
	}
	// A writer that holds the pipe open and writes nothing.
	writer, err := os.OpenFile(fifo, os.O_RDWR, 0)
	if err != nil {
		t.Fatal(err)
	}
	defer writer.Close()
	s := New(nil)
	s.Dropped([]string{fifo, file(t, "a.png", pngHead)})
	done := make(chan Taken, 1)
	go func() { done <- s.Take(Drop, 0) }()
	select {
	case got := <-done:
		if len(got.Images) != 1 || got.Ignored != 1 {
			t.Fatalf("the image, the pipe ignored: %s", said(got))
		}
	case <-time.After(30 * time.Second):
		t.Fatal("a pipe whose writer holds its data back is read for good")
	}
}

func TestNoFileIsOpenedPastMostImages(t *testing.T) {
	saved := ReadFor
	ReadFor = time.Minute
	defer func() { ReadFor = saved }()
	fifo := filepath.Join(t.TempDir(), "pipe")
	if err := syscall.Mkfifo(fifo, 0o600); err != nil {
		t.Fatal(err)
	}
	writer, err := os.OpenFile(fifo, os.O_RDWR, 0)
	if err != nil {
		t.Fatal(err)
	}
	defer writer.Close()
	var paths []string
	for i := 0; i < MostImages; i++ {
		paths = append(paths, file(t, "i.png", pngHead))
	}
	// Read, the pipe would hold the take a minute.
	s := New(nil)
	s.Dropped(append(paths, fifo))
	done := make(chan Taken, 1)
	go func() { done <- s.Take(Drop, 0) }()
	select {
	case got := <-done:
		if len(got.Images) != MostImages || got.Ignored != 1 {
			t.Fatalf("MostImages images, the pipe ignored unread: %s", said(got))
		}
	case <-time.After(30 * time.Second):
		t.Fatal("a path past MostImages images was opened and read")
	}
}
