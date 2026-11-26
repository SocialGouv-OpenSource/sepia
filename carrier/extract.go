package main

// Extraction: the archive is written to a temporary sibling of the store, every entry held to
// the manifest as it is written — kind, size, and the sha256 of each piece — then the folder
// is renamed to its final name. A start that loses the race to another finds the store there
// and removes its own copy. The folder is locked shared from the moment it is made: `self gc`
// keeps an extraction in progress, and the rename makes that lock the store's.
//
// A store that is cut by a crash stays under a name of its own (`.incoming-…`): a start
// removes the ones nothing changed for an hour, and `self gc` removes them at once.
//
// Nothing is synced file by file: a store is verified in full at every start, before pi runs,
// so what a crash tears is refused there rather than run, and the 18 665 syncs of a payload
// cost two minutes of the first start for nothing.

import (
	"archive/tar"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"syscall"
	"time"

	"sepia/carrier/instance"
)

var errLostRace = errors.New("another start put the store there first")

// extract writes the store of manifest m in the folder of stores, as <id>, and answers it held.
// Every step goes through the folder as it was opened.
func extract(m *Manifest, raw []byte, archive io.Reader, stores *os.Root) (*storeHold, error) {
	var salt [6]byte
	if _, err := rand.Read(salt[:]); err != nil {
		return nil, err
	}
	incoming := fmt.Sprintf(".incoming-%s-%d-%s", m.id[:12], os.Getpid(), hex.EncodeToString(salt[:]))
	if err := stores.Mkdir(incoming, 0o700); err != nil {
		return nil, err
	}
	fd, err := openFolder(stores, incoming)
	if err == nil {
		if err = instance.Flock(fd, syscall.LOCK_SH|syscall.LOCK_NB); err != nil {
			syscall.Close(fd)
		}
	}
	if err != nil {
		return nil, givenUp(stores, incoming, nil, err)
	}
	held := &storeHold{fd}
	whileExtracting(filepath.Join(stores.Name(), incoming))
	if err := fill(m, raw, archive, stores, incoming); err != nil {
		return nil, givenUp(stores, incoming, held, err)
	}
	if err := stores.Rename(incoming, m.id); err != nil {
		// A folder that holds something cannot be renamed onto: the other start's store is whole.
		if _, there := stores.Lstat(m.id); there == nil {
			err = errLostRace
		}
		return nil, givenUp(stores, incoming, held, err)
	}
	syncFolder(stores, ".")
	return held, nil
}

// whileExtracting is called once the folder of an extraction is made and locked, before it is
// filled: a test runs `self gc` there.
var whileExtracting = func(incoming string) {}

func fill(m *Manifest, raw []byte, archive io.Reader, stores *os.Root, incoming string) error {
	root, err := stores.OpenRoot(incoming)
	if err != nil {
		return err
	}
	defer root.Close()
	stamp := time.Unix(m.Mtime, 0)
	seen := make(map[string]bool, len(m.Entries))
	reader := tar.NewReader(archive)
	buffer := make([]byte, 1<<20)
	for {
		header, err := reader.Next()
		if err == io.EOF {
			break
		}
		if err != nil {
			return fmt.Errorf("the archive cannot be read: %w", err)
		}
		name := header.Name
		if header.Typeflag == tar.TypeDir {
			name = strings.TrimSuffix(name, "/")
		}
		if problem := badName(name); problem != "" {
			return fmt.Errorf("archive entry %q is refused: a name %s", header.Name, problem)
		}
		entry, listed := m.byPath[name]
		if !listed {
			return fmt.Errorf("archive entry %q is refused: the manifest does not list it", name)
		}
		if seen[name] {
			return fmt.Errorf("archive entry %q is refused: it comes twice", name)
		}
		seen[name] = true
		switch {
		case header.Typeflag == tar.TypeDir && entry.Kind == kindDir:
			if err := root.Mkdir(name, 0o700); err != nil {
				return fmt.Errorf("archive entry %q: %w", name, err)
			}
		case header.Typeflag == tar.TypeReg && entry.Kind == kindFile:
			if err := writeFile(root, name, entry, reader, header.Size, stamp, m.PieceSize, buffer); err != nil {
				return err
			}
		default:
			return fmt.Errorf("archive entry %q is refused: of kind %q in the archive, a %s in the manifest", name, kindOfTar(header.Typeflag), entry.Kind)
		}
	}
	for i := range m.Entries {
		if !seen[m.Entries[i].Path] {
			return fmt.Errorf("the archive lacks %q, which the manifest lists", m.Entries[i].Path)
		}
	}
	// The copy of the manifest, then the folders: closed to writing deepest first.
	if err := root.WriteFile(manifestName, raw, 0o400); err != nil {
		return err
	}
	if err := root.Chmod(manifestName, 0o444); err != nil {
		return err
	}
	if err := root.Chtimes(manifestName, stamp, stamp); err != nil {
		return err
	}
	var folders []string
	for i := range m.Entries {
		if m.Entries[i].Kind == kindDir {
			folders = append(folders, m.Entries[i].Path)
		}
	}
	sort.Sort(sort.Reverse(sort.StringSlice(folders)))
	for _, folder := range folders {
		if err := root.Chtimes(folder, stamp, stamp); err != nil {
			return err
		}
		if err := root.Chmod(folder, 0o555); err != nil {
			return err
		}
	}
	syncFolder(root, ".")
	if err := root.Chtimes(".", stamp, stamp); err != nil {
		return err
	}
	return root.Chmod(".", 0o555)
}

// writeFile writes one file of the archive, hashing each piece as it goes: the store is held
// to the manifest before it is ever renamed into place, so a byte that differs is named here
// and the whole extraction is given up.
func writeFile(root *os.Root, name string, entry *Entry, reader io.Reader, size int64, stamp time.Time, pieceSize int64, buffer []byte) error {
	if size != entry.Size {
		return fmt.Errorf("archive entry %q is refused: %d bytes, the manifest says %d", name, size, entry.Size)
	}
	file, err := root.OpenFile(name, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
	if err != nil {
		return fmt.Errorf("archive entry %q: %w", name, err)
	}
	pieces := make([]string, 0, len(entry.Pieces))
	remaining := entry.Size
	for remaining > 0 {
		piece := min(pieceSize, remaining)
		hash := sha256.New()
		if _, err := io.CopyBuffer(io.MultiWriter(file, hash), io.LimitReader(reader, piece), buffer); err != nil {
			file.Close()
			return fmt.Errorf("archive entry %q: %w", name, err)
		}
		pieces = append(pieces, hex.EncodeToString(hash.Sum(nil)))
		remaining -= piece
	}
	if len(pieces) == 0 {
		pieces = append(pieces, hex.EncodeToString(sha256.New().Sum(nil)))
	}
	if !samePieces(pieces, entry.Pieces) {
		file.Close()
		return fmt.Errorf("archive entry %q is refused: its pieces are not the manifest's", name)
	}
	if err := file.Chmod(fs.FileMode(entry.perm())); err != nil {
		file.Close()
		return fmt.Errorf("archive entry %q: %w", name, err)
	}
	if err := file.Close(); err != nil {
		return fmt.Errorf("archive entry %q: %w", name, err)
	}
	if err := root.Chtimes(name, stamp, stamp); err != nil {
		return fmt.Errorf("archive entry %q: %w", name, err)
	}
	return nil
}

func samePieces(got, want []string) bool {
	if len(got) != len(want) {
		return false
	}
	for i := range got {
		if got[i] != want[i] {
			return false
		}
	}
	return true
}

func kindOfTar(flag byte) string {
	switch flag {
	case tar.TypeReg:
		return "file"
	case tar.TypeDir:
		return "dir"
	case tar.TypeSymlink:
		return "link"
	case tar.TypeLink:
		return "hard link"
	case tar.TypeChar, tar.TypeBlock:
		return "device"
	case tar.TypeFifo:
		return "fifo"
	}
	return fmt.Sprintf("type %q", string(flag))
}

// givenUp lets go of the folder of an extraction this start gives up, removes it, and answers
// why it was given up, with the folder it left if it could not remove it.
func givenUp(stores *os.Root, incoming string, held *storeHold, why error) error {
	if held != nil {
		held.release()
	}
	full := filepath.Join(stores.Name(), incoming)
	if removed, left := removeFolder(stores, incoming, full); !removed && left != "" {
		return fmt.Errorf("%w; its folder %s is left: %s", why, full, left)
	}
	return why
}

func syncFolder(root *os.Root, name string) {
	if handle, err := root.Open(name); err == nil {
		handle.Sync()
		handle.Close()
	}
}
