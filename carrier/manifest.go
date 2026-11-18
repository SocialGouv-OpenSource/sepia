package main

// The manifest: one entry per path of a store, with its kind, its mode, and for a file its
// size and the sha256 of each of its pieces of `pieceSize` bytes. The id of a store is the
// sha256 of the manifest's bytes.
//
// A file of no byte has one piece, of nothing: every file is described the same way, and a
// start has one kind of check to make.

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"path"
	"strings"
)

const (
	kindFile = "file"
	kindDir  = "dir"
	kindLink = "link"
)

// The name of the copy of the manifest inside a store. It is no entry of itself: its bytes
// are compared with the manifest the carrier embeds.
const manifestName = "MANIFEST.json"

type Entry struct {
	Path   string   `json:"path"`
	Kind   string   `json:"kind"`
	Mode   string   `json:"mode,omitempty"` // octal, of a file or a folder: "0444", "0555"
	Size   int64    `json:"size,omitempty"`
	Pieces []string `json:"pieces,omitempty"` // one sha256 per piece of the file, the last one short
	Target string   `json:"target,omitempty"` // of a link, as written
}

type Manifest struct {
	Format int `json:"format"`
	// Seconds since the epoch given to every file and folder as its modification time.
	Mtime     int64             `json:"mtime"`
	PieceSize int64             `json:"pieceSize"`
	Carries   map[string]string `json:"carries"`
	Entries   []Entry           `json:"entries"`

	id       string
	byPath   map[string]*Entry
	children map[string][]string // folder ("" is the root) -> names in it
}

func parseManifest(raw []byte) (*Manifest, error) {
	var m Manifest
	if err := json.Unmarshal(raw, &m); err != nil {
		return nil, fmt.Errorf("the manifest is not JSON: %w", err)
	}
	if m.Format != 1 {
		return nil, fmt.Errorf("manifest format %d is not known", m.Format)
	}
	if m.PieceSize <= 0 {
		return nil, fmt.Errorf("the manifest has a piece of %d bytes", m.PieceSize)
	}
	sum := sha256.Sum256(raw)
	m.id = hex.EncodeToString(sum[:])
	m.byPath = make(map[string]*Entry, len(m.Entries))
	m.children = map[string][]string{"": nil}
	for i := range m.Entries {
		e := &m.Entries[i]
		if problem := badName(e.Path); problem != "" {
			return nil, fmt.Errorf("manifest entry %q: a name %s", e.Path, problem)
		}
		if e.Path == manifestName {
			return nil, fmt.Errorf("manifest entry %q: the name is the manifest's own", e.Path)
		}
		if _, twice := m.byPath[e.Path]; twice {
			return nil, fmt.Errorf("manifest entry %q: listed twice", e.Path)
		}
		switch e.Kind {
		case kindFile:
			if e.Mode != "0444" && e.Mode != "0555" {
				return nil, fmt.Errorf("manifest entry %q: a file is 0444 or 0555", e.Path)
			}
			if e.Size < 0 || len(e.Pieces) != piecesOf(e.Size, m.PieceSize) {
				return nil, fmt.Errorf("manifest entry %q: %d bytes are %d pieces of %d, not the %d it lists", e.Path, e.Size, piecesOf(e.Size, m.PieceSize), m.PieceSize, len(e.Pieces))
			}
			for _, piece := range e.Pieces {
				if len(piece) != 64 {
					return nil, fmt.Errorf("manifest entry %q: a piece is not a sha256", e.Path)
				}
			}
		case kindDir:
			if e.Mode != "0555" {
				return nil, fmt.Errorf("manifest entry %q: a folder is 0555", e.Path)
			}
			m.children[e.Path] = nil
		case kindLink:
			if problem := badTarget(e.Path, e.Target); problem != "" {
				return nil, fmt.Errorf("manifest entry %q: %s", e.Path, problem)
			}
		default:
			return nil, fmt.Errorf("manifest entry %q: kind %q is not known", e.Path, e.Kind)
		}
		m.byPath[e.Path] = e
	}
	// Every entry lies in a folder the manifest lists: nothing is reached through a link.
	for i := range m.Entries {
		e := &m.Entries[i]
		parent := path.Dir(e.Path)
		if parent == "." {
			parent = ""
		} else if p, ok := m.byPath[parent]; !ok || p.Kind != kindDir {
			return nil, fmt.Errorf("manifest entry %q: %q is no folder of the manifest", e.Path, parent)
		}
		m.children[parent] = append(m.children[parent], path.Base(e.Path))
	}
	return &m, nil
}

// piecesOf is how many pieces a file of `size` bytes is hashed in: at least one.
func piecesOf(size, pieceSize int64) int {
	if size <= 0 {
		return 1
	}
	return int((size + pieceSize - 1) / pieceSize)
}

// badName says why a path of an archive or of a manifest is refused, or "".
func badName(name string) string {
	switch {
	case name == "":
		return "that is empty"
	case strings.HasPrefix(name, "/"):
		return "that is absolute"
	case strings.ContainsRune(name, 0):
		return "that holds a NUL"
	case path.Clean(name) != name:
		return "that is not in its simplest form (\".\", \"..\", a doubled or trailing slash)"
	}
	for _, part := range strings.Split(name, "/") {
		if part == ".." || part == "." {
			return "that holds \"..\" or \".\""
		}
	}
	return ""
}

// badTarget says why the target of a link is refused: it stays inside the store, by its text.
func badTarget(link, target string) string {
	if target == "" || strings.HasPrefix(target, "/") || strings.ContainsRune(target, 0) {
		return "the target of a link is relative"
	}
	resolved := path.Join(path.Dir(link), target)
	if resolved == ".." || strings.HasPrefix(resolved, "../") {
		return "the target of a link stays inside the store"
	}
	return ""
}

func (e *Entry) perm() uint32 {
	if e.Mode == "0555" {
		return 0o555
	}
	return 0o444
}
