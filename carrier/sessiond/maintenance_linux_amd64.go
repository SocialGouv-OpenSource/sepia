//go:build linux && amd64

package sessiond

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"syscall"

	"sepia/carrier/resource"
	"sepia/carrier/transcriptstore"
)

var ErrStale = errors.New("session revision changed")

type Reservation struct {
	ID       string `json:"id"`
	State    string `json:"state"`
	Revision string `json:"revision,omitempty"`
	Bytes    int64  `json:"bytes"`
	Entries  int    `json:"entries"`
}
type Management struct {
	Version        int           `json:"version"`
	Reservations   []Reservation `json:"reservations"`
	ChargedBytes   int64         `json:"chargedBytes"`
	ChargedEntries int           `json:"chargedEntries"`
	Slots          int           `json:"slots"`
	SlotLimit      int           `json:"slotLimit"`
	Archive        string        `json:"archive,omitempty"`
}
type snapshotEntry struct {
	name   string
	info   os.FileInfo
	digest [32]byte
}
type snapshot struct {
	entries  []snapshotEntry
	bytes    int64
	revision string
}

// Snapshot reads only bounded private reservation trees, never following links or
// opening a special inode. The revision includes content and inode identity.
func (v *Vault) snapshot(ctx context.Context, root *os.Root) (snapshot, error) {
	s := snapshot{}
	hash := sha256.New()
	var walk func(string, int) error
	walk = func(name string, depth int) error {
		if err := ctx.Err(); err != nil {
			return err
		}
		if depth > v.limits.Workspace.Depth+6 || len(s.entries) >= v.limits.peakEntries() {
			return ErrCapacity
		}
		info, err := root.Lstat(name)
		if err != nil {
			return err
		}
		st, ok := info.Sys().(*syscall.Stat_t)
		if !ok || st.Uid != uint32(os.Getuid()) || info.Mode()&(os.ModeSymlink|os.ModeDevice|os.ModeNamedPipe|os.ModeSocket|os.ModeSetuid|os.ModeSetgid|os.ModeSticky) != 0 || (!info.IsDir() && (!info.Mode().IsRegular() || st.Nlink != 1)) {
			return ErrUnsafe
		}
		entry := snapshotEntry{name: name, info: info}
		if info.IsDir() {
			f, err := root.OpenFile(name, os.O_RDONLY|syscall.O_DIRECTORY|syscall.O_NOFOLLOW, 0)
			if err != nil {
				return err
			}
			actual, e := f.Stat()
			if e != nil || !os.SameFile(info, actual) {
				f.Close()
				return ErrUnsafe
			}
			names, e := f.Readdirnames(v.limits.peakEntries() + 1)
			f.Close()
			if e != nil && e != io.EOF {
				return e
			}
			if len(names) > v.limits.peakEntries() {
				return ErrCapacity
			}
			sort.Strings(names)
			s.entries = append(s.entries, entry)
			fmt.Fprintf(hash, "%q:%d:%d:%d:%d\n", name, info.Mode(), st.Dev, st.Ino, info.ModTime().UnixNano())
			for _, child := range names {
				if err = walk(filepath.Join(name, child), depth+1); err != nil {
					return err
				}
			}
		} else {
			if info.Size() < 0 || info.Size() > v.limits.peakBytes()-s.bytes {
				return ErrCapacity
			}
			f, err := root.OpenFile(name, os.O_RDONLY|syscall.O_NONBLOCK|syscall.O_NOFOLLOW, 0)
			if err != nil {
				return err
			}
			actual, e := f.Stat()
			if e != nil || !os.SameFile(info, actual) {
				f.Close()
				return ErrUnsafe
			}
			digest := sha256.New()
			n, e := io.Copy(digest, io.LimitReader(f, info.Size()+1))
			after, statErr := f.Stat()
			f.Close()
			if e != nil || statErr != nil || n != info.Size() || after.Size() != info.Size() || after.ModTime() != info.ModTime() {
				return ErrStale
			}
			copy(entry.digest[:], digest.Sum(nil))
			s.bytes += n
			s.entries = append(s.entries, entry)
			fmt.Fprintf(hash, "%q:%d:%d:%d:%d:%d:%x\n", name, info.Mode(), st.Dev, st.Ino, info.ModTime().UnixNano(), n, entry.digest)
		}
		return nil
	}
	if err := walk(".", 0); err != nil {
		return s, err
	}
	s.revision = hex.EncodeToString(hash.Sum(nil))
	return s, nil
}
func heldRoot(parent *os.Root, name string) (*os.Root, error) {
	before, err := parent.Lstat(name)
	if err != nil || !private(before, true) {
		return nil, ErrUnsafe
	}
	root, err := parent.OpenRoot(name)
	if err != nil {
		return nil, err
	}
	after, err := root.Stat(".")
	if err != nil || !os.SameFile(before, after) {
		root.Close()
		return nil, ErrUnsafe
	}
	return root, nil
}
func slotLock(root *os.Root) (*os.File, error) {
	if _, err := root.Lstat("control"); os.IsNotExist(err) {
		names, e := boundedNames(root, 1)
		if e == nil && len(names) == 0 {
			return nil, nil
		}
		return nil, ErrRecovery
	}
	control, err := heldRoot(root, "control")
	if err != nil {
		return nil, err
	}
	defer control.Close()
	return lockFile(control)
}
func recoveryState(s snapshot) bool {
	for _, e := range s.entries {
		if e.name == "control/active" || e.name == "data/.pending-transcript" || e.name == "control/workspace/pending" {
			return true
		}
	}
	return false
}
func (v *Vault) inspect(ctx context.Context, name string, archived bool) (Reservation, error) {
	directory := "slots"
	if archived {
		directory = "archives"
	}
	root, err := heldRoot(v.root, directory+"/"+name)
	if err != nil {
		return Reservation{}, err
	}
	defer root.Close()
	item := Reservation{ID: name, State: "idle"}
	if archived {
		item.State = "archive"
	} else {
		lock, err := slotLock(root)
		if errors.Is(err, ErrBusy) {
			item.State = "busy"
			return item, nil
		}
		if err != nil {
			return item, err
		}
		if lock != nil {
			defer lock.Close()
		}
	}
	s, err := v.snapshot(ctx, root)
	if err != nil {
		return item, err
	}
	item.Revision = s.revision
	item.Bytes = s.bytes
	item.Entries = len(s.entries)
	if !archived && recoveryState(s) || pendingReview(root, s) {
		item.State = "recovery"
	}
	return item, nil
}

// Manage serializes every explicit maintenance transaction with admission, then
// takes the same slot flock as native execution. Revisions never authorize a
// later changed tree. Archives retain their full reservation charge.
func (v *Vault) Manage(ctx context.Context, action, id, revision string) (_ Management, result error) {
	v.mu.Lock()
	defer v.mu.Unlock()
	out := Management{Version: 1, Reservations: []Reservation{}, SlotLimit: v.limits.Slots}
	if err := ctx.Err(); err != nil {
		return out, err
	}
	if v.root == nil {
		return out, ErrClosed
	}
	if action != "list" && action != "inspect" && action != "release" && action != "restore" && action != "delete-archive" {
		return out, ErrUnsafe
	}
	if action != "list" && !validID(id) {
		if _, ok := archiveID(id); !ok {
			return out, ErrUnsafe
		}
	}
	global, err := lockFile(v.root)
	if err != nil {
		return out, err
	}
	defer global.Close()
	if err = v.admit(false); err != nil {
		return out, err
	}
	slots, err := heldRoot(v.root, "slots")
	if err != nil {
		return out, err
	}
	defer slots.Close()
	names, err := v.inventory(slots)
	if err != nil {
		return out, err
	}
	archives, err := v.archiveNames()
	if err != nil {
		return out, err
	}
	out.Slots = len(names)
	out.ChargedBytes = int64(len(names)+len(archives)) * v.limits.peakBytes()
	out.ChargedEntries = (len(names) + len(archives)) * v.limits.peakEntries()
	if action == "list" {
		sort.Strings(names)
		sort.Strings(archives)
		for _, set := range []struct {
			names    []string
			archived bool
		}{{names, false}, {archives, true}} {
			for _, name := range set.names {
				item, e := v.inspect(ctx, name, set.archived)
				if err := ctx.Err(); err != nil {
					return out, err
				}
				if e != nil {
					item = Reservation{ID: name, State: "unavailable"}
				}
				out.Reservations = append(out.Reservations, item)
			}
		}
		return out, nil
	}
	original, archived := archiveID(id)
	if !archived {
		original = id
	}
	item, err := v.inspect(ctx, id, archived)
	if err != nil {
		return out, err
	}
	// A pending paired publication requires both task generations. Surface
	// this before the operator marks the partner as deleting, and check it
	// again under the same vault lock on actual deletion.
	if archived && validTaskID(original) && (action == "inspect" || action == "delete-archive") {
		if err := v.checkTaskOwners(ctx, id, nil, original); err != nil {
			if err != ErrRecovery || action != "inspect" {
				return out, err
			}
			item.State = "recovery"
		}
	}
	out.Reservations = append(out.Reservations, item)
	if action == "inspect" {
		return out, nil
	}
	if item.State == "busy" {
		return out, ErrBusy
	}
	if len(revision) != 64 || revision != item.Revision {
		return out, ErrStale
	}
	if action == "release" && archived || action != "release" && !archived {
		return out, ErrUnsafe
	}
	parent := slots
	if archived {
		parent, err = heldRoot(v.root, "archives")
		if err != nil {
			return out, err
		}
		defer parent.Close()
	}
	source, err := heldRoot(parent, id)
	if err != nil {
		return out, err
	}
	defer source.Close()
	var lock *os.File
	if !archived {
		lock, err = slotLock(source)
		if err != nil {
			return out, err
		}
		if lock != nil {
			defer lock.Close()
		}
	}
	current, err := v.snapshot(ctx, source)
	if err != nil {
		return out, err
	}
	if pendingReview(source, current) {
		return out, ErrRecovery
	}
	if current.revision != revision {
		return out, ErrStale
	}
	if err := ctx.Err(); err != nil {
		return out, err
	}
	if action == "release" {
		if len(current.entries) == 1 {
			if err = slots.Remove(id); err != nil {
				return out, err
			}
			return out, syncDirectory(slots)
		}
		if _, e := source.Lstat("control/active"); e == nil {
			body, e := privateBytes(source, "control/active", 4096)
			if e != nil {
				return out, e
			}
			if string(body) != "restore-v1\n" {
				if e = resource.Reconcile(body, "product-"+id); e != nil {
					return out, errors.Join(ErrRecovery, e)
				}
			}
		} else if !os.IsNotExist(e) {
			return out, e
		}
		if len(archives) >= 1024 {
			return out, ErrCapacity
		}
		dest, err := directory(v.root, "archives")
		if err != nil {
			return out, err
		}
		dest.Close()
		out.Archive = id + "." + revision
		if _, err = v.root.Lstat("archives/" + out.Archive); !os.IsNotExist(err) {
			return out, ErrStale
		}
		if err = v.root.Rename("slots/"+id, "archives/"+out.Archive); err != nil {
			return out, err
		}
		archiveRoot, err := v.root.OpenRoot("archives")
		if err != nil {
			return out, errors.Join(ErrRecovery, err)
		}
		defer archiveRoot.Close()
		return out, errors.Join(syncDirectory(slots), syncDirectory(archiveRoot))
	}
	if action == "delete-archive" {
		if err = parent.RemoveAll(id); err != nil {
			return out, errors.Join(ErrRecovery, err)
		}
		return out, syncDirectory(parent)
	}
	// Restore never adopts uncertain staging. It copies only committed transcripts
	// and the operator-selected current workspace, leaving the full archive intact.
	if len(names) >= v.limits.Slots || out.ChargedBytes+v.limits.peakBytes() > v.limits.Bytes || out.ChargedEntries+v.limits.peakEntries() > v.limits.Entries {
		return out, ErrCapacity
	}
	if _, err = slots.Lstat(original); !os.IsNotExist(err) {
		return out, ErrBusy
	}
	target, err := directory(slots, original)
	if err != nil {
		return out, err
	}
	defer target.Close()
	control, err := directory(target, "control")
	if err != nil {
		return out, err
	}
	defer control.Close()
	owned, err := lockFile(control)
	if err != nil {
		return out, err
	}
	defer owned.Close()
	mark, err := control.OpenFile("active", os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return out, err
	}
	err = mark.Chmod(0600)
	if err == nil {
		_, err = mark.WriteString("restore-v1\n")
	}
	err = errors.Join(err, mark.Sync(), mark.Close(), syncDirectory(control))
	if err != nil {
		return out, errors.Join(ErrRecovery, err)
	}
	for _, entry := range current.entries {
		if err := ctx.Err(); err != nil {
			return out, err
		}
		name := entry.name
		keep := name == "data" || strings.HasPrefix(name, "data/") && name != "data/.pending-transcript" || name == "control/workspace" || name == "control/workspace/binding.json" || name == "control/workspace/current" || strings.HasPrefix(name, "control/workspace/current/")
		if !keep {
			continue
		}
		if entry.info.IsDir() {
			if err = target.Mkdir(name, entry.info.Mode().Perm()); err != nil {
				return out, err
			}
			if err = target.Chmod(name, entry.info.Mode().Perm()); err != nil {
				return out, err
			}
			continue
		}
		from, err := source.OpenFile(name, os.O_RDONLY|syscall.O_NOFOLLOW|syscall.O_NONBLOCK, 0)
		if err != nil {
			return out, err
		}
		to, err := target.OpenFile(name, os.O_CREATE|os.O_EXCL|os.O_WRONLY, entry.info.Mode().Perm())
		if err != nil {
			from.Close()
			return out, err
		}
		if err = to.Chmod(entry.info.Mode().Perm()); err != nil {
			from.Close()
			to.Close()
			return out, err
		}
		hash := sha256.New()
		n, e := io.Copy(io.MultiWriter(to, hash), io.LimitReader(from, entry.info.Size()+1))
		from.Close()
		e = errors.Join(e, to.Sync(), to.Close())
		if e != nil || n != entry.info.Size() || !strings.EqualFold(hex.EncodeToString(hash.Sum(nil)), hex.EncodeToString(entry.digest[:])) {
			return out, ErrRecovery
		}
	}
	data, err := target.Open("data")
	if err != nil {
		return out, ErrRecovery
	}
	store, err := transcriptstore.Open(data, v.limits.Transcript)
	data.Close()
	if err != nil {
		return out, ErrRecovery
	}
	store.Close()
	// The normal controller also revalidates the original source/selection binding.
	if _, err = source.Lstat("control/workspace"); err == nil {
		if _, err = privateBytes(target, "control/workspace/binding.json", 8192); err != nil {
			return out, ErrRecovery
		}
	} else if !os.IsNotExist(err) {
		return out, ErrRecovery
	}
	if err = syncTree(target, ".", v.limits.peakEntries()); err != nil {
		return out, ErrRecovery
	}
	if err := ctx.Err(); err != nil {
		return out, err
	}
	if err = control.Remove("active"); err != nil {
		return out, ErrRecovery
	}
	if err = syncDirectory(control); err != nil {
		return out, ErrRecovery
	}
	return out, nil
}
