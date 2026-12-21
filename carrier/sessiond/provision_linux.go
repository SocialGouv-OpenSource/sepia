//go:build linux

package sessiond

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"syscall"
	"time"

	"sepia/carrier/sandbox"
	"sepia/carrier/transcriptstore"
)

var ErrCapacity = errors.New("session vault capacity exhausted")

// ProvisionLimits reserve peak content and entry counts, including replacement
// staging. They do not reserve physical blocks or promise free disk space.
// Reservations survive close/crash and are never silently reclaimed.
type ProvisionLimits struct {
	Slots      int
	Bytes      int64
	Entries    int
	Transcript transcriptstore.Limits
	Workspace  sandbox.Limits
}

func (l ProvisionLimits) valid() bool {
	t, w := l.Transcript, l.Workspace
	return l.Slots > 0 && l.Slots <= 1024 && l.Bytes > 0 && l.Bytes <= 1<<40 && l.Entries > 0 && l.Entries <= 4_000_000 &&
		t.Bytes <= 1<<30 && t.FileBytes > 0 && t.FileBytes <= 256<<20 && t.FileBytes <= t.Bytes && t.Files > 0 && t.Files <= 1024 &&
		w.Bytes > 0 && w.Bytes <= 1<<30 && w.Entries > 0 && w.Entries <= 65536 && w.Depth > 0 && w.Depth <= 64 &&
		l.peakBytes() <= l.Bytes && l.peakEntries() <= l.Entries
}
func (l ProvisionLimits) peakBytes() int64 {
	return l.Transcript.Bytes + l.Transcript.FileBytes + 2*l.Workspace.Bytes + 16384
}
func (l ProvisionLimits) peakEntries() int { return l.Transcript.Files + 2*l.Workspace.Entries + 16 }

// Vault is trusted controller state. Its private stable ancestors must not be
// worker accessible. The global flock spans provisioning only, not worker life.
// Every slot is a permanent reservation, including empty/unfinished slots.
type Vault struct {
	mu     sync.Mutex
	root   *os.Root
	path   string
	limits ProvisionLimits
}

// Workers in different projects can arrive together. Only the short inventory
// transaction is shared. Never wait for a project's transcript or retry a run.
func lockInventory(root *os.Root) (*os.File, error) {
	for attempt := 0; ; attempt++ {
		lock, err := lockFile(root)
		if !errors.Is(err, ErrBusy) || attempt == 25 {
			return lock, err
		}
		time.Sleep(10 * time.Millisecond)
	}
}

func OpenVault(name string, limits ProvisionLimits) (*Vault, error) {
	if !filepath.IsAbs(name) || filepath.Clean(name) != name || !limits.valid() {
		return nil, ErrUnsafe
	}
	before, err := os.Lstat(name)
	if err != nil || !private(before, true) {
		return nil, ErrUnsafe
	}
	root, err := os.OpenRoot(name)
	if err != nil {
		return nil, err
	}
	after, err := root.Stat(".")
	if err != nil || !os.SameFile(before, after) {
		root.Close()
		return nil, ErrUnsafe
	}
	v := &Vault{root: root, path: name, limits: limits}
	lock, err := lockInventory(root)
	if err == nil {
		defer lock.Close()
		err = v.admit(true)
	}
	if err != nil {
		root.Close()
		return nil, err
	}
	return v, nil
}

func (v *Vault) admit(initialize bool) error {
	named, err := os.Lstat(v.path)
	held, e := v.root.Stat(".")
	if err != nil || e != nil || !private(named, true) || !os.SameFile(named, held) {
		return ErrUnsafe
	}
	names, err := boundedNames(v.root, 4)
	if err != nil {
		return err
	}
	for _, name := range names {
		if name != "owner.lock" && name != "policy.json" && name != "slots" && name != "archives" {
			return ErrRecovery
		}
	}
	expected, _ := json.Marshal(v.limits)
	if _, err := v.root.Lstat("policy.json"); errors.Is(err, os.ErrNotExist) {
		if !initialize || len(names) != 1 || names[0] != "owner.lock" {
			return ErrRecovery
		}
		f, err := v.root.OpenFile("policy.json", os.O_WRONLY|os.O_CREATE|os.O_EXCL|syscall.O_NOFOLLOW, 0600)
		if err != nil {
			return err
		}
		err = f.Chmod(0600)
		if err == nil {
			_, err = f.Write(expected)
		}
		if err == nil {
			err = f.Sync()
		}
		err = errors.Join(err, f.Close())
		if err != nil {
			return errors.Join(ErrRecovery, err)
		}
		if err = syncDirectory(v.root); err != nil {
			return errors.Join(ErrRecovery, err)
		}
	}
	actual, err := privateBytes(v.root, "policy.json", 4096)
	if err != nil || !bytes.Equal(actual, expected) {
		return ErrRecovery
	}
	slots, err := directory(v.root, "slots")
	if err != nil {
		return err
	}
	defer slots.Close()
	_, err = v.inventory(slots)
	return err
}

func (v *Vault) inventory(slots *os.Root) ([]string, error) {
	names, err := boundedNames(slots, v.limits.Slots)
	if err != nil {
		return nil, err
	}
	archives, err := v.archiveNames()
	if err != nil {
		return nil, err
	}
	charged := len(names) + len(archives)
	if int64(charged)*v.limits.peakBytes() > v.limits.Bytes || charged*v.limits.peakEntries() > v.limits.Entries {
		return nil, ErrCapacity
	}
	for _, name := range names {
		info, err := slots.Lstat(name)
		if err != nil || !validID(name) || !private(info, true) {
			return nil, ErrRecovery
		}
	}
	return names, nil
}

func (v *Vault) Acquire(id string) (*TranscriptLease, error) {
	if strings.HasPrefix(id, "task-") {
		return nil, ErrUnsafe
	}
	lease, _, err := v.acquire(id, false)
	return lease, err
}

// AcquireFresh reserves a new identity under the same global admission lock.
// A task attempt never adopts an existing slot, including an empty failed one.
func (v *Vault) AcquireFresh(id string) (*TranscriptLease, bool, error) {
	if !validTaskID(id) {
		return nil, false, ErrUnsafe
	}
	return v.acquire(id, true)
}

func (v *Vault) acquire(id string, fresh bool) (*TranscriptLease, bool, error) {
	return v.openLease(id, fresh, false)
}

func (v *Vault) openLease(id string, fresh, existingOnly bool) (*TranscriptLease, bool, error) {
	created := false
	v.mu.Lock()
	defer v.mu.Unlock()
	if v.root == nil {
		return nil, created, ErrClosed
	}
	if !validID(id) {
		return nil, created, ErrUnsafe
	}
	lock, err := lockInventory(v.root)
	if err != nil {
		return nil, created, err
	}
	defer lock.Close()
	if err = v.admit(false); err != nil {
		return nil, created, err
	}
	slots, err := v.root.OpenRoot("slots")
	if err != nil {
		return nil, created, err
	}
	defer slots.Close()
	names, err := v.inventory(slots)
	if err != nil {
		return nil, created, err
	}
	exists := false
	for _, name := range names {
		if name == id {
			exists = true
		}
	}
	if fresh && exists {
		return nil, created, ErrBusy
	}
	if !exists {
		if existingOnly {
			return nil, false, os.ErrNotExist
		}
		archives, err := v.archiveNames()
		if err != nil {
			return nil, created, err
		}
		if fresh {
			for _, archive := range archives {
				if strings.HasPrefix(archive, id+".") {
					return nil, created, ErrBusy
				}
			}
		}
		count := len(names) + 1
		charged := count + len(archives)
		if count > v.limits.Slots || int64(charged)*v.limits.peakBytes() > v.limits.Bytes || charged*v.limits.peakEntries() > v.limits.Entries {
			return nil, created, ErrCapacity
		}
		slot, made, err := directoryWithCreation(slots, id)
		created = made // The new slot is charged even if normalization/open/fsync failed.
		if err != nil {
			return nil, created, err
		}
		if fresh && !made {
			slot.Close()
			return nil, false, ErrBusy
		}
		slot.Close()
		// directory fsync above durably charges capacity before any session data.
	}
	lease, err := OpenTranscript(filepath.Join(v.path, "slots"), id)
	if err == nil {
		lease.provision = &v.limits
		if fresh {
			lease.task = id
		}
	}
	return lease, created, err
}

// Task identities have a reserved namespace, including incomplete reservations.
func validTaskID(id string) bool {
	return len(id) == 64 && strings.HasPrefix(id, "task-") && strings.IndexFunc(id[5:], func(c rune) bool { return !(c >= '0' && c <= '9' || c >= 'a' && c <= 'f') }) < 0
}

func (v *Vault) Close() error {
	v.mu.Lock()
	defer v.mu.Unlock()
	if v.root == nil {
		return nil
	}
	err := v.root.Close()
	v.root = nil
	return err
}

func boundedNames(root *os.Root, max int) ([]string, error) {
	f, err := root.Open(".")
	if err != nil {
		return nil, err
	}
	defer f.Close()
	names, err := f.Readdirnames(max + 1)
	if err != nil && err != io.EOF {
		return nil, err
	}
	if len(names) > max {
		return nil, ErrCapacity
	}
	return names, nil
}

// Inspect with O_PATH before opening: malformed files must not activate devices.
func privateBytes(root *os.Root, name string, max int64) ([]byte, error) {
	held, err := root.OpenFile(name, pathOnly|syscall.O_NOFOLLOW, 0)
	if err != nil {
		return nil, err
	}
	defer held.Close()
	info, err := held.Stat()
	if err != nil || !private(info, false) || info.Size() > max {
		return nil, ErrUnsafe
	}
	f, err := root.OpenFile(name, os.O_RDONLY|syscall.O_NONBLOCK|syscall.O_NOFOLLOW, 0)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	actual, err := f.Stat()
	if err != nil || !os.SameFile(info, actual) {
		return nil, ErrUnsafe
	}
	body, err := io.ReadAll(io.LimitReader(f, max+1))
	if err != nil || int64(len(body)) > max {
		return nil, ErrUnsafe
	}
	return body, nil
}
