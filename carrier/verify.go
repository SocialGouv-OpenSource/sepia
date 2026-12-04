package main

// Verification of a store against the manifest: every entry's kind, mode and size, every
// folder's listing, and the sha256 of every piece of every file, the pieces of one file read
// by several workers.
//
// The pieces are what a start can afford: 126 MB of Node hashed as one file in one worker is
// a tenth of a second at best and a second on a cold cache, where 31 pieces of four megabytes
// are read by 31 workers. The manifest of the payload carries them (scripts/payload.mjs).
//
// Nothing is reached through a link: an entry is looked at with lstat and a file is opened
// with O_NOFOLLOW.

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"runtime"
	"sort"
	"sync"
	"syscall"
)

type problem struct {
	path string
	what error
}

func (p problem) message() error {
	return storeCause("problem", p.what, fmt.Sprintf("%q", p.path), p.what)
}
func (p problem) String() string { return p.message().Error() }

const specialBits = fs.ModeSetuid | fs.ModeSetgid | fs.ModeSticky

func kindOf(mode fs.FileMode) string {
	switch {
	case mode.IsRegular():
		return "file"
	case mode.IsDir():
		return "folder"
	case mode&fs.ModeSymlink != 0:
		return "link"
	}
	return "special file (" + mode.Type().String() + ")"
}

// verifyStore says what of the store at dir is not as the manifest has it. No problem: the store holds.
func verifyStore(dir string, m *Manifest, raw []byte) []problem {
	var problems []problem
	add := func(path string, what error) { problems = append(problems, problem{path, what}) }

	// The store itself: a folder, not a link to one.
	info, err := os.Lstat(dir)
	if err != nil {
		return []problem{{dir, storeCause("unreachable", err, err)}}
	}
	if !info.IsDir() {
		return []problem{{dir, storeError("notFolder", modeDescription(info.Mode()))}}
	}
	if perm := info.Mode() & (fs.ModePerm | specialBits); perm != 0o555 {
		add(dir, storeError("rootMode", fmt.Sprintf("%04o", perm)))
	}

	// Its copy of the manifest is the manifest of this binary.
	copyPath := filepath.Join(dir, manifestName)
	if held, err := readNoFollow(copyPath, int64(len(raw))+1); err != nil {
		add(manifestName, storeCause("unreadable", err, err))
	} else if string(held) != string(raw) {
		add(manifestName, storeError("otherManifest"))
	}

	// Every folder holds the names the manifest gives it, and no other.
	folders := []string{""}
	for i := range m.Entries {
		if m.Entries[i].Kind == kindDir {
			folders = append(folders, m.Entries[i].Path)
		}
	}
	for _, folder := range folders {
		found, err := os.ReadDir(filepath.Join(dir, folder))
		if err != nil {
			continue // said below, where the folder itself is looked at
		}
		expected := make(map[string]bool, len(m.children[folder])+1)
		for _, name := range m.children[folder] {
			expected[name] = true
		}
		if folder == "" {
			expected[manifestName] = true
		}
		for _, item := range found {
			if !expected[item.Name()] {
				add(filepath.Join(folder, item.Name()), storeError("unlisted", modeDescription(item.Type())))
			}
		}
	}

	// Every entry is there, of its kind, with its mode and its size.
	var toHash []*Entry
	for i := range m.Entries {
		entry := &m.Entries[i]
		full := filepath.Join(dir, entry.Path)
		info, err := os.Lstat(full)
		if err != nil {
			if os.IsNotExist(err) {
				add(entry.Path, storeCause("missing", err))
			} else {
				add(entry.Path, storeCause("uninspectable", err, err))
			}
			continue
		}
		want := map[string]string{kindFile: "file", kindDir: "folder"}[entry.Kind]
		if got := kindOf(info.Mode()); got != want {
			var detail any = ""
			if got == "link" {
				if target, err := os.Readlink(full); err == nil {
					detail = storeError("linkTarget", fmt.Sprintf("%q", target))
				}
			}
			add(entry.Path, storeError("wrongKind", modeDescription(info.Mode()), detail, storeKind(want)))
			continue
		}
		if perm := info.Mode() & (fs.ModePerm | specialBits); uint32(perm) != entry.perm() {
			add(entry.Path, storeError("mode", fmt.Sprintf("%04o", perm), entry.Mode))
		}
		if info.ModTime().Unix() != m.Mtime {
			add(entry.Path, storeError("mtime", info.ModTime().UTC().Format("2006-01-02T15:04:05Z"), m.Mtime))
		}
		if entry.Kind == kindFile {
			if info.Size() != entry.Size {
				add(entry.Path, storeError("size", info.Size(), entry.Size))
				continue
			}
			toHash = append(toHash, entry)
		}
	}

	problems = append(problems, hashPieces(dir, toHash, m.PieceSize, 0)...)
	sort.Slice(problems, func(i, j int) bool { return problems[i].path < problems[j].path })
	return problems
}

type pieceJob struct {
	entry  *Entry
	index  int
	offset int64
	size   int64
}

// hashPieces reads the pieces of the files, several at a time, and compares each with the
// manifest. A worker opens the file for the piece it is given: the pieces of one file are
// read in parallel, so no worker holds a file another is reading.
func hashPieces(dir string, entries []*Entry, pieceSize int64, workers int) []problem {
	if workers <= 0 {
		workers = runtime.NumCPU()
	}
	var jobs []pieceJob
	for _, entry := range entries {
		for index := range entry.Pieces {
			offset := int64(index) * pieceSize
			size := min(pieceSize, entry.Size-offset)
			jobs = append(jobs, pieceJob{entry, index, offset, size})
		}
	}
	if len(jobs) == 0 {
		return nil
	}
	var (
		mu       sync.Mutex
		problems []problem
		wait     sync.WaitGroup
	)
	queue := make(chan pieceJob, len(jobs))
	for _, job := range jobs {
		queue <- job
	}
	close(queue)
	for range workers {
		wait.Add(1)
		go func() {
			defer wait.Done()
			buffer := make([]byte, 256<<10)
			hash := sha256.New()
			for job := range queue {
				hash.Reset()
				var what error
				if err := hashPiece(filepath.Join(dir, job.entry.Path), job.offset, job.size, hash, buffer); err != nil {
					what = storeCause("unreadable", err, err)
				} else if hex.EncodeToString(hash.Sum(nil)) != job.entry.Pieces[job.index] {
					if job.size == job.entry.Size {
						what = storeError("hash")
					} else {
						what = storeError("pieceHash", job.index, job.offset)
					}
				}
				if what != nil {
					mu.Lock()
					problems = append(problems, problem{job.entry.Path, what})
					mu.Unlock()
				}
			}
		}()
	}
	wait.Wait()
	return problems
}

func hashPiece(path string, offset, size int64, hash io.Writer, buffer []byte) error {
	file, err := openNoFollow(path)
	if err != nil {
		return err
	}
	defer file.Close()
	reader := io.NewSectionReader(file, offset, size)
	_, err = io.CopyBuffer(hash, reader, buffer)
	return err
}

func openNoFollow(path string) (*os.File, error) {
	file, err := os.OpenFile(path, os.O_RDONLY|syscall.O_NOFOLLOW|syscall.O_NONBLOCK, 0)
	if err != nil {
		return nil, err
	}
	info, err := file.Stat()
	if err == nil && !info.Mode().IsRegular() {
		err = storeError("notFile", modeDescription(info.Mode()))
	}
	if err != nil {
		file.Close()
		return nil, err
	}
	return file, nil
}

func readNoFollow(path string, limit int64) ([]byte, error) {
	file, err := openNoFollow(path)
	if err != nil {
		return nil, err
	}
	defer file.Close()
	return io.ReadAll(io.LimitReader(file, limit))
}
