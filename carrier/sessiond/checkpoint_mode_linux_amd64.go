//go:build linux && amd64

package sessiond

import (
	"context"
	"errors"
	"fmt"
	"os"
	"syscall"
)

// The opt-in belongs to the project slot, outside both the worker projection
// and its transcript directory. Maintenance archives it with the slot but
// restores only current and the binding into an ordinary, disabled slot.
const checkpointModeFile = "checkpoint-mode-v1"

// Remember the stable private workspace and its binding, never a generation
// that changes during capture. A missing workspace must not be reimported
// from the live project under an old opt-in.
func checkpointModeIdentity(root *os.Root) (string, error) {
	work, err := root.Stat(".")
	if err != nil || !private(work, true) {
		return "", ErrRecovery
	}
	binding, err := root.Lstat("binding.json")
	if err != nil || !private(binding, false) {
		return "", ErrRecovery
	}
	dir := work.Sys().(*syscall.Stat_t)
	file := binding.Sys().(*syscall.Stat_t)
	return fmt.Sprintf("retain-v1 %d %d %d %d\n", dir.Dev, dir.Ino, file.Dev, file.Ino), nil
}

// CheckpointEnabled reads the durable opt-in while the caller owns the slot.
func (l *TranscriptLease) CheckpointEnabled() (bool, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.checkpointEnabledLocked()
}

func (l *TranscriptLease) checkpointEnabledLocked() (bool, error) {
	if l.data == nil {
		return false, ErrClosed
	}
	if l.provision == nil || l.task != "" {
		return false, ErrUnsafe
	}
	if _, err := l.control.Lstat(checkpointModeFile); os.IsNotExist(err) {
		return false, nil
	} else if err != nil {
		return false, ErrRecovery
	}
	body, err := privateBytes(l.control, checkpointModeFile, 128)
	if err != nil {
		return false, ErrRecovery
	}
	work, err := heldRoot(l.control, "workspace")
	if err != nil {
		return false, ErrRecovery
	}
	defer work.Close()
	identity, err := checkpointModeIdentity(work)
	if err != nil || string(body) != identity {
		return false, ErrRecovery
	}
	return true, nil
}

// PrepareProductWorkspace follows the same choice at provision and launch.
// A mode change requires a prepared workspace, so an intervening operation
// on this lease can only make the single preparation below fail.
func (l *TranscriptLease) PrepareProductWorkspace(source *os.File, selection []string) (*WorkspaceRun, error) {
	enabled, err := l.CheckpointEnabled()
	if err != nil {
		return nil, err
	}
	if enabled {
		return l.PrepareCheckpointWorkspace(source, selection)
	}
	return l.PrepareWorkspace(source, selection)
}

// SetCheckpointEnabled is a trusted operator action on an idle checkpoint
// handle. The caller collects confirmation before calling it. Disable consumes
// exactly the pair revision from PreviewCheckpoint, empty only before capture.
func (w *WorkspaceRun) SetCheckpointEnabled(ctx context.Context, enabled bool, expected string) error {
	l := w.lease
	l.mu.Lock()
	defer l.mu.Unlock()
	w.mu.Lock()
	defer w.mu.Unlock()
	if err := w.checkpointReady(); err != nil {
		return err
	}
	if w.history.exported || w.catalogRequested || w.mounted != nil || w.catalog != nil {
		return ErrBusy
	}
	current, err := l.checkpointEnabledLocked()
	if err != nil {
		return err
	}
	if current == enabled || expected != w.history.revision {
		return ErrStale
	}
	if enabled && expected != "" {
		return ErrRecovery
	}
	if _, err = w.verifyCheckpoint(ctx); err != nil {
		return err
	}
	held, err := w.root.Stat(".")
	named, e := l.control.Lstat("workspace")
	if err != nil || e != nil || !os.SameFile(held, named) {
		return ErrRecovery
	}
	if err = ctx.Err(); err != nil {
		return err
	}
	if enabled {
		identity, err := checkpointModeIdentity(w.root)
		if err != nil {
			return err
		}
		f, err := l.control.OpenFile(checkpointModeFile, os.O_CREATE|os.O_EXCL|os.O_WRONLY|syscall.O_NOFOLLOW, 0600)
		if err != nil {
			return restoreStorageError(err)
		}
		if err = f.Chmod(0600); err == nil {
			_, err = f.WriteString(identity)
		}
		if errors.Join(err, f.Sync(), f.Close()) != nil {
			w.poisoned = true
			return ErrRecovery
		}
	} else {
		// Once retirement starts, finish even if the request is cancelled.
		// Keep the marker until pending and the old receipt are durably gone.
		if w.retireCheckpoint() != nil || l.control.Remove(checkpointModeFile) != nil {
			w.poisoned = true
			return ErrRecovery
		}
		w.history = nil
	}
	if syncDirectory(l.control) != nil {
		w.poisoned = true
		return ErrRecovery
	}
	return nil
}
