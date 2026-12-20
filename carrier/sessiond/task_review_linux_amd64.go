//go:build linux && amd64

package sessiond

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path"
	"sort"
	"strings"
	"syscall"
	"unicode"
	"unicode/utf8"
	mem "unsafe"

	"sepia/carrier/sandbox"
)

// Only the trusted session controller can supply Project, Selection and ID.
// Files are opaque proposal IDs, never paths supplied by the UI or a worker.
type TaskReviewRequest struct {
	Access                        ReviewPolicy
	Preview                       *TaskPreviewRequest
	Blocks                        *TaskBlockRequest
	Project, ID, Action, Revision string
	Selection, Files              []string
	Confirm                       bool
}

type TaskChange struct {
	ID            string `json:"id,omitempty"`
	Path          string `json:"path,omitempty"`
	Kind          string `json:"kind,omitempty"`
	State         string `json:"state"`
	Diff          string `json:"diff,omitempty"`
	Blocks        int    `json:"blocks,omitempty"`
	Coarse        bool   `json:"coarse,omitempty"`
	SingleHunk    bool   `json:"singleHunk,omitempty"`
	Recovery      string `json:"recovery,omitempty"`
	LastAction    string `json:"lastAction,omitempty"`
	AppliedBlocks []int  `json:"appliedBlocks,omitempty"`
	PendingBlocks []int  `json:"pendingBlocks,omitempty"`
	BlockMode     string `json:"blockMode,omitempty"`
	Held          bool   `json:"held,omitempty"` // internal paths pass only
	before, after []byte
	mode          os.FileMode
	host          hostVersion
}

type TaskReview struct {
	Version   int          `json:"version"`
	Task      string       `json:"task"`
	Revision  string       `json:"revision"`
	Status    string       `json:"status"`
	Changes   []TaskChange `json:"changes"`
	Completed []string     `json:"completed"`
	Uncertain string       `json:"uncertain,omitempty"`
	Preview   *TaskPreview `json:"preview,omitempty"`
}

const (
	maxChanges      = 128
	maxReviewFile   = 64 << 10
	maxDiff         = 256 << 10
	maxReceipts     = 24
	maxReceiptBytes = 3584
)

// The reviewed task has two immutable generations. Only this small receipt
// table changes. Each entry is either an intent or the exact installed version.
type taskReceipts map[string]string

func stamp(x any) string {
	raw, _ := json.Marshal(x)
	return fmt.Sprintf("%x", sha256.Sum256(raw))
}

func receiptTable(w *os.Root) (taskReceipts, error) {
	if _, err := w.Lstat("receipts.next"); !os.IsNotExist(err) {
		return nil, ErrRecovery
	}
	return durableReceipts(w)
}
func durableReceipts(w *os.Root) (taskReceipts, error) {
	data, err := privateBytes(w, "receipts", maxReceiptBytes)
	if os.IsNotExist(err) {
		return taskReceipts{}, nil
	}
	var out taskReceipts
	if err != nil || json.Unmarshal(data, &out) != nil || out == nil || len(out) > maxReceipts {
		return nil, ErrRecovery
	}
	// Writers emit canonical maps. Reject duplicate keys that could hide an intent.
	canonical, _ := json.Marshal(out)
	if !bytes.Equal(data, canonical) {
		return nil, ErrRecovery
	}
	for k, v := range out {
		_, blocks := parseBlockReceipt(v)
		if !reviewHash(k) || (!reviewHash(strings.TrimPrefix(v, "u:")) && !validIntent(v) && !blocks && !validDeletionReceipt(v)) {
			return nil, ErrRecovery
		}
	}
	return out, nil
}
func reviewHash(s string) bool {
	_, err := hex.DecodeString(s)
	return len(s) == 64 && err == nil
}
func validIntent(s string) bool {
	if strings.HasPrefix(s, blockIntentPrefix) {
		_, ok := parseBlockIntent(s)
		return ok
	}
	tag, ok := strings.CutPrefix(s, "pending-apply-")
	if !ok {
		tag, ok = strings.CutPrefix(s, "pending-undo-")
	}
	if !ok {
		return false
	}
	if target, part, found := strings.Cut(tag, "-"); found {
		if !digest384(target) {
			return false
		}
		tag = part
	}
	if len(tag) != 32 {
		return false
	}
	_, err := hex.DecodeString(tag)
	return err == nil
}
func (r taskReceipts) save(w *os.Root) error {
	body, err := json.Marshal(r)
	if err != nil || len(body) > maxReceiptBytes || len(r) > maxReceipts {
		return ErrCapacity
	}
	f, err := w.OpenFile("receipts.next", os.O_CREATE|os.O_EXCL|os.O_WRONLY|syscall.O_NOFOLLOW, 0600)
	if err != nil {
		return err
	}
	_, err = f.Write(body)
	if err = errors.Join(err, f.Sync(), f.Close()); err != nil {
		return err
	}
	if err = w.Rename("receipts.next", "receipts"); err != nil {
		return err
	}
	return syncDirectory(w)
}

func reviewablePath(name string) bool {
	if name == "" || len(name) > 512 || !utf8.ValidString(name) || path.Clean(name) != name || path.IsAbs(name) || strings.Contains(name, "\\") {
		return false
	}
	for _, r := range name {
		if !unicode.IsPrint(r) || unicode.Is(unicode.Cf, r) {
			return false
		}
	}
	for _, part := range strings.Split(strings.ToLower(name), "/") {
		if strings.HasPrefix(part, ".") || strings.TrimSpace(part) != part || strings.Contains(part, "secret") || strings.Contains(part, "token") || strings.HasPrefix(part, "id_rsa") || strings.HasSuffix(part, ".key") || strings.HasSuffix(part, ".pem") {
			return false
		}
		for _, prefix := range []string{"agent-grants.json.", "models.json.", "profiles.json.", "login-device.json.", "gui-folders.json.", "id_ed25519", "opencode.db"} {
			if strings.HasPrefix(part, prefix) {
				return false
			}
		}
		switch part {
		case "mcp-auth.json", "opencode.jsonc", "login-device.json", "gui-folders.json", "agent-grants.json", "agent-leases", "holds", "provider_config.json", "id_ed25519", "node_modules", "auth.json", "credentials", "credentials.json", "settings.json", "models.json", "profiles.json", "sandbox.json", "opencode.json", "config.toml":
			return false
		}
	}
	return true
}

func taskBytes(w *os.Root, entry snapshotEntry) ([]byte, error) {
	if entry.info == nil {
		return nil, nil
	}
	f, err := w.OpenFile(entry.name, os.O_RDONLY|syscall.O_NOFOLLOW|syscall.O_NONBLOCK, 0)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil || !os.SameFile(info, entry.info) || !info.Mode().IsRegular() {
		return nil, ErrStale
	}
	b, err := io.ReadAll(io.LimitReader(f, maxTaskFile+1))
	if err != nil || len(b) > maxTaskFile || sha256.Sum256(b) != entry.digest {
		return nil, ErrStale
	}
	return b, nil
}

// Checkpoints keep their original one-hunk format and accounting.
// CR and other control characters must not disappear in a rendered preview.
func taskDiff(c *TaskChange) string {
	a, b := bytesToLines(c.before), bytesToLines(c.after)
	start := 0
	for start < len(a) && start < len(b) && a[start] == b[start] {
		start++
	}
	x, y := len(a), len(b)
	for x > start && y > start && a[x-1] == b[y-1] {
		x--
		y--
	}
	lo := max(start-3, 0)
	tail := min(len(a)-x, 3)
	var out strings.Builder
	out.WriteString(diffHeader(c.Path, c.Kind))
	if len(a)+len(b) == 0 {
		return out.String()
	}
	pos := func(n int) int {
		if n == 0 {
			return lo
		}
		return lo + 1
	}
	left, right := x+tail-lo, y+tail-lo
	fmt.Fprintf(&out, "@@ -%d,%d +%d,%d @@\n", pos(left), left, pos(right), right)
	window := diffWindow{dst: &out}
	emitLines(&window, " ", a[lo:start])
	emitLines(&window, "-", a[start:x])
	emitLines(&window, "+", b[start:y])
	emitLines(&window, " ", a[x:x+tail])
	return out.String()
}

func changesFor(ctx context.Context, root *os.Root, s snapshot, files []string, allowed map[string]bool, focus string) ([]TaskChange, error) {
	const prefix = "control/workspace/"
	seeds, results := map[string]snapshotEntry{}, map[string]snapshotEntry{}
	names := map[string]bool{}
	for _, entry := range s.entries {
		if entry.info.IsDir() {
			continue
		}
		for label, dst := range map[string]map[string]snapshotEntry{"baseline/": seeds, "current/": results} {
			if name, ok := strings.CutPrefix(entry.name, prefix+label); ok {
				if !utf8.ValidString(name) {
					return nil, ErrUnsafe
				}
				dst[name] = entry
				names[name] = true
			}
		}
	}
	if len(files) != len(seeds) {
		return nil, ErrRecovery
	}
	for _, file := range files {
		if seeds[file].info == nil {
			return nil, ErrRecovery
		}
	}
	list := make([]string, 0, len(names))
	for name := range names {
		list = append(list, name)
	}
	sort.Strings(list)
	changes := []TaskChange{}
	left := maxDiff
	for _, name := range list {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		a, b := seeds[name], results[name]
		if a.info != nil && b.info != nil && a.digest == b.digest && a.info.Mode() == b.info.Mode() {
			continue
		}
		if len(changes) >= maxChanges {
			return nil, ErrCapacity
		}
		kind := "modify"
		if a.info == nil {
			kind = "add"
		} else if b.info == nil {
			kind = "delete"
		}
		c := TaskChange{Path: name, Kind: kind, State: "blocked", mode: 0600}
		if a.info != nil {
			c.mode = a.info.Mode().Perm()
		}
		c.ID = stamp([]any{name, kind, a.digest, b.digest, c.mode})
		changes = append(changes, c)
		row := &changes[len(changes)-1]
		if focus != "" && c.ID != focus {
			continue
		}
		if !allowed[c.ID] || !reviewablePath(name) || a.info != nil && a.info.Size() > maxTaskFile || b.info != nil && b.info.Size() > maxTaskFile {
			continue
		}
		if b.info != nil && (a.info != nil && a.info.Mode() != b.info.Mode() || a.info == nil && b.info.Mode().Perm()&0111 != 0) {
			continue
		}
		before, err := taskBytes(root, a)
		if err != nil {
			return nil, err
		}
		after, err := taskBytes(root, b)
		if err != nil {
			return nil, err
		}
		if !taskTextOK(before) || !taskTextOK(after) {
			continue
		}
		// A summary or fragment is never sufficient evidence for apply/undo.
		row.State = "preview"
		if focus != "" {
			row.before, row.after = before, after
			continue
		}
		if len(before) > maxReviewFile || len(after) > maxReviewFile || left == 0 {
			continue
		}
		// Reserve the same aggregate envelope, in the same order, as the
		// original whole-file protocol. Extra hunk headers must never displace
		// a previously actionable receipt (even one for a different file).
		text := taskDiff(&TaskChange{Path: row.Path, Kind: row.Kind, before: before, after: after})
		if len(text) > left || strings.Count(text, "\n") > 8192 {
			continue
		}
		row.before, row.after = before, after
		left -= len(text)
		row.Diff = text
		row.State = "apply"
	}
	for i := range changes {
		row := &changes[i]
		if row.State != "apply" {
			continue
		}
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		doc := newTaskDocument(row.before, row.after)
		row.Blocks = len(doc.d.edits)
		row.Coarse = doc.d.coarse
		if row.Blocks <= 1 {
			continue
		}
		text := doc.render(row.Path, row.Kind)
		if len(text) > left+len(row.Diff) || strings.Count(text, "\n") > 8192 {
			row.SingleHunk = true
			continue
		}
		left += len(row.Diff) - len(text)
		row.Diff = text
	}
	return changes, nil
}

// ReviewTask serializes the whole recheck and commit with slot maintenance.
// The projection and receipt directory remain inaccessible to model processes.
func (v *Vault) ReviewTask(ctx context.Context, q TaskReviewRequest) (TaskReview, error) {
	out := TaskReview{Version: 1, Task: q.ID, Status: "review", Completed: []string{}}
	if len(q.Selection) > 4096 || q.Preview != nil && q.Action != "review" {
		return out, ErrUnsafe
	}
	if q.Blocks != nil {
		if !validBlockOperation(q) {
			return out, ErrUnsafe
		}
	} else {
		switch q.Action {
		case "paths", "review":
			if q.Confirm || q.Revision != "" || len(q.Files) != 0 {
				return out, ErrUnsafe
			}
		case "apply", "undo":
			if !q.Confirm || !reviewHash(q.Revision) || len(q.Files) == 0 || len(q.Files) > maxReceipts {
				return out, ErrUnsafe
			}
		default:
			return out, ErrUnsafe
		}
	}
	v.mu.Lock()
	defer v.mu.Unlock()
	if v.root == nil {
		return out, ErrClosed
	}
	global, err := lockFile(v.root)
	if err != nil {
		return out, err
	}
	defer global.Close()
	if err = v.admit(false); err != nil {
		return out, err
	}
	if q.Preview != nil {
		return v.previewLocked(ctx, q)
	}
	return v.reviewSlot(ctx, q, nil)
}

// Caller holds the vault mutex and global admission lock. A focused read
// returns only private material to its caller, never a write revision.
func (v *Vault) reviewSlot(ctx context.Context, q TaskReviewRequest, focused *previewSource) (TaskReview, error) {
	out := TaskReview{Version: 1, Task: q.ID, Status: "review", Completed: []string{}}
	id, archived := archiveID(q.ID)
	where := "archives"
	if !archived {
		where = "slots"
		id = q.ID
	}
	if !validTaskID(id) {
		return out, ErrUnsafe
	}
	slot, err := heldRoot(v.root, where+"/"+q.ID)
	if err != nil {
		return out, err
	}
	defer slot.Close()
	lock, err := slotLock(slot)
	if err != nil {
		return out, err
	}
	if lock == nil {
		return out, ErrRecovery
	}
	defer lock.Close()
	s, err := v.snapshot(ctx, slot)
	if err != nil {
		return out, err
	}
	if recoveryState(s) {
		return out, ErrRecovery
	}
	w, err := heldRoot(slot, "control/workspace")
	if err != nil {
		return out, err
	}
	defer w.Close()
	for _, dir := range []string{"baseline", "current"} {
		held, e := heldRoot(w, dir)
		if e != nil {
			return out, ErrRecovery
		}
		held.Close()
	}
	raw, err := privateBytes(w, "binding.json", 8192)
	if err != nil {
		return out, err
	}
	var bound struct {
		Device, Inode uint64
		Files         []string
		Limits        sandbox.Limits
		Task          string
	}
	if json.Unmarshal(raw, &bound) != nil || bound.Task != id || bound.Limits != v.limits.Workspace {
		return out, ErrUnsafe
	}
	names := append([]string{}, q.Selection...)
	sort.Strings(names)
	if stamp(names) != stamp(bound.Files) {
		return out, ErrUnsafe
	}
	project, err := openProject(q.Project, bound.Device, bound.Inode)
	if err != nil {
		return out, err
	}
	defer project.Close()
	receipts, err := receiptTable(w)
	if err != nil {
		// A crash can leave the final receipt half written beside a durable
		// intent. Keep that diagnostic available through the names and
		// permission passes only. Never parse or promote the temporary file.
		if err == ErrRecovery && (q.Action == "paths" || q.Action == "review") && focused == nil && q.Preview == nil && q.Blocks == nil {
			if _, pending := w.Lstat("receipts.next"); pending == nil {
				return v.pendingBlocks(ctx, q, slot, w, s, names)
			}
		}
		return out, err
	}
	allowed := map[string]bool{}
	if q.Action != "paths" {
		if err = v.checkReviewPolicy(q); err != nil {
			return out, err
		}
		for _, key := range q.Access.Allowed {
			allowed[key] = true
		}
	}
	focus := ""
	if q.Blocks != nil {
		if !allowed[q.Blocks.File] {
			return TaskReview{}, ErrUnsafe
		}
		focus = q.Blocks.File
	} else if focused != nil {
		if q.Preview == nil || q.Action != "review" || !allowed[q.Preview.File] {
			return TaskReview{}, ErrUnsafe
		}
		focus = q.Preview.File
	}
	out.Changes, err = changesFor(ctx, slot, s, names, allowed, focus)
	if err != nil {
		return out, err
	}
	if q.Action == "paths" {
		for i := range out.Changes {
			row := &out.Changes[i]
			row.Held = holdsOriginal(receipts[row.ID])
		}
		out.Status = "paths"
		out.Revision = s.revision
		return out, nil
	}
	byID := make(map[string]*TaskChange, len(out.Changes))
	for i := range out.Changes {
		row := &out.Changes[i]
		byID[row.ID] = row
	}
	for key := range receipts {
		if byID[key] == nil {
			return TaskReview{}, ErrRecovery
		}
	}
	if focus != "" {
		for _, row := range out.Changes {
			if row.ID == focus && row.State == "preview" && !validIntent(receipts[row.ID]) {
				source := previewSource{change: row, revision: s.revision, device: bound.Device, inode: bound.Inode, held: holdsOriginal(receipts[row.ID])}
				if q.Blocks != nil {
					return v.reviewBlocks(ctx, q, source, project, receipts, func() error { return receipts.save(w) })
				}
				*focused = source
				return TaskReview{}, nil
			}
		}
		return TaskReview{}, ErrUnsafe
	}
	// Blocked files never expose their path, change kind or content-derived ID.
	// Only the internal names-only request feeds the host permission engine.
	defer func() {
		for i, row := range out.Changes {
			if row.State == "blocked" || !allowed[row.ID] || !reviewablePath(row.Path) {
				out.Changes[i] = TaskChange{State: "blocked"}
			}
		}
	}()
	versions := make([]hostVersion, len(out.Changes))
	for i := range out.Changes {
		row := &out.Changes[i]
		previous, known := receipts[row.ID]
		if i, pending := parseBlockIntent(previous); pending {
			i.describe(row)
			continue
		}
		if validIntent(previous) {
			row.State = "uncertain"
			row.Recovery = path.Join(path.Dir(row.Path), ".sepia-"+previous[strings.LastIndex(previous, "-")+1:])
			row.LastAction = strings.Split(previous, "-")[1]
			continue
		}
		if b, ok := parseBlockReceipt(previous); ok && row.State != "blocked" {
			b.describe(row)
			continue
		}
		if row.State == "blocked" || row.State == "preview" {
			continue
		}
		applied := known && !strings.HasPrefix(previous, "u:")
		if !known && !receipts.fits(map[string]string{row.ID: ""}) {
			row.State = "blocked"
			continue
		}
		if applied {
			row.State = "undo"
			row.LastAction = "apply"
		} else if known {
			row.LastAction = "undo"
		}
		version, e := observeProject(project, row, applied)
		sameDeletion := row.Kind == "delete" && applied && previous == deletionReceipt(row.Path, version)
		if e != nil || known && strings.TrimPrefix(previous, "u:") != stamp(version) && !sameDeletion {
			row.State = "conflict"
			continue
		}
		row.host = version
		versions[i] = version
	}
	out.Revision = stamp([]any{"task-review-v1", q.Access, q.ID, s.revision, q.Project, out.Changes, versions})
	if err = v.checkReviewPolicy(q); err != nil {
		return out, err
	}
	if q.Action == "review" {
		return out, nil
	}
	if q.Revision != out.Revision {
		return out, ErrStale
	}
	selected := map[string]bool{}
	for _, key := range q.Files {
		row := byID[key]
		if selected[key] || row == nil || row.State != q.Action {
			return out, ErrStale
		}
		selected[key] = true
	}
	future := map[string]string{}
	for key := range selected {
		future[key] = ""
	}
	if !receipts.fits(future) {
		return out, ErrCapacity
	}
	if q.Action == "apply" {
		targets := make([]TaskChange, 0, len(q.Files))
		for _, key := range q.Files {
			targets = append(targets, *byID[key])
		}
		if err := v.checkTaskOwners(ctx, q.ID, targets, ""); err != nil {
			return out, err
		}
	}
	// Preflight the full selection before the first write. Each change is then
	// independent. A later race stops the batch and leaves explicit receipts.
	leases := map[string]*os.File{}
	for _, key := range q.Files {
		f, e := reserveOriginal(project, byID[key])
		if e != nil {
			return out, e
		}
		if f != nil {
			defer f.Close()
			leases[key] = f
		}
	}
	out.Status = "partial"
	for _, key := range q.Files {
		row := byID[key]
		undo := q.Action == "undo"
		if ctx.Err() != nil {
			return out, nil
		}
		var nonce [16]byte
		if _, err = rand.Read(nonce[:]); err != nil {
			return out, nil
		}
		tag := hex.EncodeToString(nonce[:])
		started := false
		prepare := func() error {
			if err := ctx.Err(); err != nil {
				return err
			}
			if err := v.checkReviewPolicy(q); err != nil {
				return err
			}
			receipts[key] = "pending-" + q.Action + "-" + blockTarget(*row) + "-" + tag
			started = true
			return receipts.save(w)
		}
		installed, e := commitChange(project, q.Project, row, undo, tag, leases[key], prepare)
		if e != nil {
			if started {
				out.Uncertain = key
			}
			return out, nil
		}
		receipts[key] = stamp(installed)
		if !undo && row.Kind == "delete" {
			receipts[key] = deletionReceipt(row.Path, installed)
		}
		if undo {
			receipts[key] = "u:" + receipts[key]
		}
		if err = receipts.save(w); err != nil {
			out.Uncertain = key
			return out, nil
		}
		out.Completed = append(out.Completed, key)
	}
	out.Status = "complete"
	return out, nil
}

// The operator evaluates rules in the trusted host. Bind its allowlist to
// this preview and recheck each mutable rule file before every installation.
// The immutable package rules are part of the verified runtime.
type ReviewPolicy struct {
	Digests []string
	Allowed []string
}

func (v *Vault) checkReviewPolicy(q TaskReviewRequest) error {
	project := q.Project
	scope := "slots"
	if _, archived := archiveID(q.ID); archived {
		scope = "archives"
	}
	task := path.Join(v.path, scope, q.ID, "control/workspace")
	const rules = ".pi/sepia/permissions.json"
	files := []string{
		path.Join(path.Dir(v.path), "agent/sepia/permissions.json"),
		path.Join(project, rules),
		path.Join(v.path, "slots", fmt.Sprintf("%x", sha256.Sum256([]byte(project))), "control/workspace/current", rules),
		path.Join(task, "baseline", rules), path.Join(task, "current", rules),
	}
	if len(q.Access.Digests) != len(files) || len(q.Access.Allowed) > maxChanges {
		return ErrUnsafe
	}
	for i, name := range files {
		digest, err := ruleDigest(name)
		if err != nil || digest != q.Access.Digests[i] {
			return ErrStale
		}
	}
	return nil
}

func ruleDigest(name string) (string, error) {
	p, err := syscall.BytePtrFromString(name)
	if err != nil {
		return "", ErrUnsafe
	}
	how := [3]uint64{pathOnly | syscall.O_CLOEXEC, 0, 0x04}
	cwd := -100
	n, _, e := syscall.Syscall6(437, uintptr(cwd), uintptr(mem.Pointer(p)), uintptr(mem.Pointer(&how)), mem.Sizeof(how), 0, 0)
	if e == syscall.ENOENT {
		return "absent", nil
	}
	if e != 0 {
		return "", ErrUnsafe
	}
	held := os.NewFile(n, name)
	defer held.Close()
	var st syscall.Stat_t
	if syscall.Fstat(int(n), &st) != nil || st.Mode&syscall.S_IFMT != syscall.S_IFREG || st.Nlink != 1 || st.Size > 1<<20 {
		return "", ErrUnsafe
	}
	f, err := os.OpenFile(fdPath(held), os.O_RDONLY|syscall.O_NONBLOCK, 0)
	if err != nil {
		return "", ErrUnsafe
	}
	defer f.Close()
	b, err := io.ReadAll(io.LimitReader(f, (1<<20)+1))
	if err != nil || int64(len(b)) != st.Size {
		return "", ErrUnsafe
	}
	return fmt.Sprintf("%x", sha256.Sum256(b)), nil
}

// Keep unresolved intents even if the caller asks to discard an archive.
func pendingReview(root *os.Root, s snapshot) bool {
	for _, e := range s.entries {
		if e.name == "control/workspace/receipts.next" {
			return true
		}
		if e.name != "control/workspace/receipts" {
			continue
		}
		w, err := heldRoot(root, "control/workspace")
		if err != nil {
			return true
		}
		receipts, err := receiptTable(w)
		w.Close()
		if err != nil {
			return true
		}
		for _, value := range receipts {
			if validIntent(value) {
				return true
			}
		}
	}
	return false
}
