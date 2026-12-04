package main

// The manifest: one entry per path of a store, with its kind, its mode, and for a file its
// size and the sha256 of each of its pieces of `pieceSize` bytes. The id of a store is the
// sha256 of the manifest's bytes.
//
// A store holds files and folders only. The payload's writer makes no link, and a link of a
// manifest is refused: two links that each stay inside the store by their text may lead out
// together (`x/M -> ..`, `x/L -> M/../..`), and what a link leads to is reached by the kernel,
// not by its text.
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
	// A kind a manifest may name, and a store never holds.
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
		return nil, storeCause("manifestJSON", err, err)
	}
	if m.Format != 1 {
		return nil, storeError("manifestFormat", m.Format)
	}
	if m.PieceSize <= 0 {
		return nil, storeError("manifestPiece", m.PieceSize)
	}
	sum := sha256.Sum256(raw)
	m.id = hex.EncodeToString(sum[:])
	m.byPath = make(map[string]*Entry, len(m.Entries))
	m.children = map[string][]string{"": nil}
	for i := range m.Entries {
		e := &m.Entries[i]
		if problem := badName(e.Path); problem != nil {
			return nil, storeCause("manifestName", problem, fmt.Sprintf("%q", e.Path), problem)
		}
		if e.Path == manifestName {
			return nil, storeError("manifestOwn", fmt.Sprintf("%q", e.Path))
		}
		if _, twice := m.byPath[e.Path]; twice {
			return nil, storeError("manifestTwice", fmt.Sprintf("%q", e.Path))
		}
		switch e.Kind {
		case kindFile:
			if e.Mode != "0444" && e.Mode != "0555" {
				return nil, storeError("manifestFileMode", fmt.Sprintf("%q", e.Path))
			}
			if e.Size < 0 || len(e.Pieces) != piecesOf(e.Size, m.PieceSize) {
				return nil, storeError("manifestPieces", fmt.Sprintf("%q", e.Path), e.Size, piecesOf(e.Size, m.PieceSize), m.PieceSize, len(e.Pieces))
			}
			for _, piece := range e.Pieces {
				if len(piece) != 64 {
					return nil, storeError("manifestSHA", fmt.Sprintf("%q", e.Path))
				}
			}
		case kindDir:
			if e.Mode != "0555" {
				return nil, storeError("manifestDirMode", fmt.Sprintf("%q", e.Path))
			}
			m.children[e.Path] = nil
		case kindLink:
			return nil, storeError("manifestLink", fmt.Sprintf("%q", e.Path))
		default:
			return nil, storeError("manifestKind", fmt.Sprintf("%q", e.Path), fmt.Sprintf("%q", e.Kind))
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
			return nil, storeError("manifestParent", fmt.Sprintf("%q", e.Path), fmt.Sprintf("%q", parent))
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

// badName says why a path of an archive or of a manifest is refused, or nil.
func badName(name string) error {
	switch {
	case name == "":
		return storeError("nameEmpty")
	case strings.HasPrefix(name, "/"):
		return storeError("nameAbsolute")
	case strings.ContainsRune(name, 0):
		return storeError("nameNUL")
	case path.Clean(name) != name:
		return storeError("nameUnclean")
	}
	for _, part := range strings.Split(name, "/") {
		if part == ".." || part == "." {
			return storeError("nameDot")
		}
	}
	return nil
}

func (e *Entry) perm() uint32 {
	if e.Mode == "0555" {
		return 0o555
	}
	return 0o444
}
