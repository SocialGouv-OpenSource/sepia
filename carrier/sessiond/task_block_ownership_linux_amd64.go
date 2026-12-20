//go:build linux && amd64

package sessiond

import (
	"context"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"io/fs"
	"os"
	"path"
	"strings"
)

// Bind the directory entry, even for an absent installation. Two selected
// projects may reach that same entry under different relative names.
func blockTarget(c TaskChange) string {
	return previewStamp("task-block-target-v1", c.host.Parent, c.host.Directory, path.Base(c.Path))
}

// A missing file has no leaf inode. Bind whole-file deletions to their
// exact directory entry too. The full digest fits 24 receipts in the
// existing envelope using the unpadded URL alphabet.
func deletionReceipt(name string, version hostVersion) string {
	target := blockTarget(TaskChange{Path: name, host: version})
	raw, _ := hex.DecodeString(target)
	return "d1." + base64.RawURLEncoding.EncodeToString(raw)
}

func validDeletionReceipt(value string) bool {
	if len(value) != 67 || !strings.HasPrefix(value, "d1.") {
		return false
	}
	raw, err := base64.RawURLEncoding.Strict().DecodeString(value[3:])
	return err == nil && len(raw) == 48
}

// A second task must not replace an installation and silently invalidate
// the first task's undo. The admission lock serializes receipt publication
// and archive operations across launches and sessions in this vault.
// Inspect only bounded journal metadata, never another task's file text.
func (v *Vault) checkTaskOwners(ctx context.Context, self string, targets []TaskChange, retiring string) error {
	slots, err := heldRoot(v.root, "slots")
	if err != nil {
		return err
	}
	defer slots.Close()
	names, err := boundedNames(slots, v.limits.Slots)
	if err != nil {
		return err
	}
	archives, err := v.archiveNames()
	if err != nil {
		return err
	}
	targetsByName := map[string]bool{}
	installed := map[string][]TaskChange{}
	for _, c := range targets {
		targetsByName[blockTarget(c)] = true
		targetsByName[deletionReceipt(c.Path, c.host)] = true
		installed[stamp(c.host)] = append(installed[stamp(c.host)], c)
	}
	for _, group := range []struct {
		dir   string
		names []string
	}{{"slots", names}, {"archives", archives}} {
		for _, name := range group.names {
			if err := ctx.Err(); err != nil {
				return err
			}
			id, _, _ := strings.Cut(name, ".")
			if name == self || !validTaskID(id) {
				continue
			}
			dir := group.dir + "/" + name + "/control/workspace"
			if _, err := v.root.Lstat(dir + "/receipts"); os.IsNotExist(err) {
				continue
			} else if err != nil {
				return ErrRecovery
			}
			w, err := heldRoot(v.root, dir)
			if err != nil {
				return ErrRecovery
			}
			err = v.checkJournalOwner(ctx, w, targetsByName, installed, retiring)
			w.Close()
			if err != nil {
				return err
			}
		}
	}
	return nil
}

func (v *Vault) checkJournalOwner(ctx context.Context, w *os.Root, targets map[string]bool, installed map[string][]TaskChange, retiring string) error {
	// receipts.next has never authorized a write. During replacement the
	// durable file still holds the old installation or the pending intent.
	receipts, err := durableReceipts(w)
	if err != nil {
		return err
	}
	checkedLegacy := false
	for _, value := range receipts {
		if i, ok := parseBlockIntent(value); ok {
			if retiring != "" && retiring == i.Peer || targets[i.Target] {
				return ErrRecovery
			}
			continue
		}
		if b, ok := parseBlockReceipt(value); ok {
			if targets[b.target] {
				return ErrBusy
			}
			continue
		}
		if targets[value] {
			return ErrBusy
		}
		if len(targets) > 0 && validIntent(value) {
			// New whole-file intents identify the target explicitly. Historical
			// tags did not record it. Match possible basenames on that device,
			// including when another selected root reaches the same directory.
			parts := strings.Split(value, "-")
			if len(parts) == 4 {
				if targets[parts[2]] {
					return ErrRecovery
				}
			} else if !checkedLegacy {
				if err := v.legacyIntent(ctx, w, installed); err != nil {
					return err
				}
				checkedLegacy = true
			}
			continue
		}
		// Existing v1 receipts contain only an exact host version. In the
		// absent case it identifies the directory, so also check that the
		// selected basename was deleted by this projection. An old receipt
		// cannot distinguish several proposed deletions in the same directory.
		for _, c := range installed[value] {
			if c.host.Exists {
				return ErrBusy
			}
			bound, err := journalBinding(w)
			if err != nil {
				return err
			}
			for _, name := range bound.Files {
				if path.Base(name) != path.Base(c.Path) {
					continue
				}
				_, seed := w.Lstat("baseline/" + name)
				_, current := w.Lstat("current/" + name)
				if seed == nil && os.IsNotExist(current) {
					return ErrBusy
				}
				if seed != nil && !os.IsNotExist(seed) || current != nil && !os.IsNotExist(current) {
					return ErrRecovery
				}
			}
		}
	}
	return nil
}

type taskJournalBinding struct {
	Device uint64
	Files  []string
}

func journalBinding(w *os.Root) (taskJournalBinding, error) {
	var bound taskJournalBinding
	data, err := privateBytes(w, "binding.json", 8192)
	if err != nil || json.Unmarshal(data, &bound) != nil || bound.Device == 0 || len(bound.Files) == 0 {
		return bound, ErrRecovery
	}
	for _, name := range bound.Files {
		if name == "" || path.IsAbs(name) || path.Clean(name) != name || name == ".." || strings.HasPrefix(name, "../") {
			return bound, ErrRecovery
		}
	}
	return bound, nil
}

// Only pre-targeted, unresolved intents need this fallback. Bound the
// metadata walk to one private generation. A creation did not have to
// appear in binding.Files, which covers only the selected seed.
func (v *Vault) legacyIntent(ctx context.Context, w *os.Root, installed map[string][]TaskChange) error {
	bound, err := journalBinding(w)
	if err != nil {
		return err
	}
	names := map[string]bool{}
	for _, group := range installed {
		for _, c := range group {
			if c.host.Parent == bound.Device {
				names[path.Base(c.Path)] = true
			}
		}
	}
	if len(names) == 0 {
		return nil
	}
	for _, name := range bound.Files {
		if names[path.Base(name)] {
			return ErrRecovery
		}
	}
	current, err := heldRoot(w, "current")
	if err != nil {
		return ErrRecovery
	}
	defer current.Close()
	remaining := v.limits.Workspace.Entries
	return fs.WalkDir(current.FS(), ".", func(name string, d fs.DirEntry, err error) error {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if err != nil {
			return ErrRecovery
		}
		if name == "." {
			return nil
		}
		remaining--
		if remaining < 0 || strings.Count(name, "/") > v.limits.Workspace.Depth || d.Type()&os.ModeSymlink != 0 || !d.IsDir() && names[d.Name()] {
			return ErrRecovery
		}
		return nil
	})
}
