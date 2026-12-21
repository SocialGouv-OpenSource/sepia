//go:build linux && amd64

package sessiond

import (
	"crypto/sha512"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

// Stop either after the durable intent or after the publication but
// before its final journal update. Both cases use real descriptor-based
// publication, with the persistence boundary as the only failed operation.
func interruptBlocks(t *testing.T, v *Vault, q TaskReviewRequest, afterMove bool) {
	t.Helper()
	plan, _ := planBlocks(t, v, q)
	v.mu.Lock()
	defer v.mu.Unlock()
	global, err := lockFile(v.root)
	must(t, err)
	defer global.Close()
	focus := q
	focus.Preview = &TaskPreviewRequest{File: q.Blocks.File}
	focus.Blocks = nil
	var src previewSource
	_, err = v.reviewSlot(t.Context(), focus, &src)
	must(t, err)
	slot, err := heldRoot(v.root, "slots/"+q.ID)
	must(t, err)
	defer slot.Close()
	lock, err := slotLock(slot)
	must(t, err)
	defer lock.Close()
	w, err := heldRoot(slot, "control/workspace")
	must(t, err)
	defer w.Close()
	receipts, err := receiptTable(w)
	must(t, err)
	project, err := openProject(q.Project, src.device, src.inode)
	must(t, err)
	defer project.Close()
	saves := 0
	failed := errors.New("simulated stop")
	save := func() error {
		saves++
		if saves == 2 {
			return failed
		}
		if err := receipts.save(w); err != nil {
			return err
		}
		if !afterMove {
			return failed
		}
		return nil
	}
	out, err := v.reviewBlocks(t.Context(), blockWrite(q, plan.Revision), src, project, receipts, save)
	must(t, err)
	if out.Status != "partial" || out.Uncertain != q.Blocks.File || len(out.Completed) != 0 || afterMove != (saves == 2) {
		t.Fatal("interruption credited", saves, out.Status)
	}
}

func TestTaskBlocksPreserveInterruptedTransition(t *testing.T) {
	for _, afterMove := range []bool{false, true} {
		for _, undo := range []bool{false, true} {
			t.Run(fmt.Sprintf("undo=%t/installed=%t", undo, afterMove), func(t *testing.T) {
				seed, first, second := "a\nb\nc\nd\ne\n", "A\nnew\nb\nc\nd\ne\n", "a\nb\nc\nd\nE\n"
				v, p, files := previewFixture(t, &seed)
				a, work := previewAttempt(t, v, p, files, "a", &first)
				b, _ := previewAttempt(t, v, p, files, "b", &second)
				inspected, err := v.Manage(t.Context(), "inspect", b.ID, "")
				must(t, err)
				archive, err := v.Manage(t.Context(), "release", b.ID, inspected.Reservations[0].Revision)
				must(t, err)
				peerID := b.ID
				b.ID = archive.Archive
				reference, err := v.Manage(t.Context(), "inspect", b.ID, "")
				must(t, err)
				pair := mergeRequest(a, b)
				local := "a\nb\nprivate\nextra\nd\ne\n"
				must(t, os.WriteFile(filepath.Join(p, "code.txt"), []byte(local), 0600))
				before := "A\nnew\nb\nprivate\nextra\nd\ne\n"
				after := "A\nnew\nb\nprivate\nextra\nd\nE\n"
				active := []int{0}
				if undo {
					active = append(active, 1)
					before, after = after, before
				}
				installBlocks(t, v, blockRequest(pair, false, active...))
				taskText(t, a, "code.txt", before)
				read := func() string {
					t.Helper()
					data, err := os.ReadFile(filepath.Join(work, "receipts"))
					must(t, err)
					if len(data) > maxReceiptBytes || strings.Contains(string(data), "private") || strings.Contains(string(data), "extra") {
						t.Fatal("copied local text")
					}
					var m taskReceipts
					must(t, json.Unmarshal(data, &m))
					return m[a.Access.Allowed[0]]
				}
				prior, ok := parseBlockReceipt(read())
				if !ok {
					t.Fatal("no prior receipt")
				}
				interrupted := blockRequest(pair, undo, 1)
				interruptBlocks(t, v, interrupted, afterMove)
				i, ok := parseBlockIntent(read())
				if !ok || i.Prior != prior.prior() || i.Peer != peerID || i.Target != prior.target || !slices.Equal(i.Positions, []blockPosition{{0, 0}, {1, 5}}) ||
					!slices.Equal(i.Selected, []int{1}) || i.Before != previewStamp("task-block-bytes-v1", sha512.Sum384([]byte(before))) || i.After != previewStamp("task-block-bytes-v1", sha512.Sum384([]byte(after))) {
					t.Fatal("lost prior receipt or transition")
				}
				row := reviewed(t, v, a).Changes[0]
				if row.State != "uncertain" || row.LastAction != i.Action || row.Recovery != ".sepia-"+i.Tag || row.BlockMode != "merge" ||
					!slices.Equal(row.PendingBlocks, []int{1}) || !slices.Equal(row.AppliedBlocks, active) {
					t.Fatal("missing recovery details")
				}
				if undo != (row.LastAction == "undo") {
					t.Fatal("wrong interrupted direction")
				}
				noBlockEffect(t, v, interrupted)
				noBlockEffect(t, v, blockRequest(b, false, 0))
				for _, id := range []string{a.ID, b.ID} {
					report, err := v.Manage(t.Context(), "inspect", id, "")
					must(t, err)
					if report.Reservations[0].State != "recovery" {
						t.Fatal("incident not visible", id)
					}
				}
				if _, err := v.Manage(t.Context(), "delete-archive", b.ID, reference.Reservations[0].Revision); !errors.Is(err, ErrRecovery) {
					t.Fatal("partner removed during recovery", err)
				}
				if afterMove {
					taskText(t, a, "code.txt", after)
				} else {
					taskText(t, a, "code.txt", before)
				}
			})
		}
	}
}

func TestTaskBlocksExclusiveAcrossLaunches(t *testing.T) {
	for _, legacy := range []bool{false, true} {
		seed, a, b := "a\nb\nc\n", "A\nb\nc\n", "a\nb\nC\n"
		v, project, files := previewFixture(t, &seed)
		first, _ := previewAttempt(t, v, project, files, "a", &a)
		second, _ := previewAttempt(t, v, project, files, "b", &b)
		if legacy {
			done, err := v.ReviewTask(t.Context(), choose(first, reviewed(t, v, first), "apply", 0))
			must(t, err)
			if done.Status != "complete" {
				t.Fatal("legacy setup")
			}
		} else {
			installBlocks(t, v, blockRequest(first, false, 0))
		}
		for _, archive := range []bool{false, true} {
			if archive {
				inspected, err := v.Manage(t.Context(), "inspect", first.ID, "")
				must(t, err)
				out, err := v.Manage(t.Context(), "release", first.ID, inspected.Reservations[0].Revision)
				must(t, err)
				first.ID = out.Archive
			}
			if _, err := v.ReviewTask(t.Context(), blockRequest(second, false, 0)); !errors.Is(err, ErrBusy) {
				t.Fatal("second launch would break undo", err)
			}
			taskText(t, first, "code.txt", a)
		}
		if legacy {
			done, err := v.ReviewTask(t.Context(), choose(first, reviewed(t, v, first), "undo", 0))
			must(t, err)
			if done.Status != "complete" {
				t.Fatal("legacy lost undo")
			}
		} else {
			installBlocks(t, v, blockRequest(first, true, 0))
		}
		installBlocks(t, v, blockRequest(second, false, 0))
		taskText(t, second, "code.txt", b)
		installBlocks(t, v, blockRequest(second, true, 0))
		taskText(t, first, "code.txt", seed)
	}
}

func TestTaskBlocksReceiptCapacityAndSyntax(t *testing.T) {
	b := blockReceipt{merged: true, target: strings.Repeat("a", 96), digest: strings.Repeat("b", 96)}
	for j := 0; j < 128; j++ {
		b.positions = append(b.positions, blockPosition{65535 - 127 + j, 65536})
	}
	check, ok := parseBlockReceipt(b.encode())
	if !ok || check.target != b.target || check.digest != b.digest || !slices.Equal(check.positions, b.positions) {
		t.Fatal("valid position ceiling")
	}
	largest := b.largestIntent()
	if i, ok := parseBlockIntent(largest.encode()); !ok || i.Peer == "" || len(i.Selected) != 128 {
		t.Fatal("invalid reserved intent")
	}
	key := strings.Repeat("d", 64)
	r := taskReceipts{key: b.encode()}
	if !r.fits(nil) {
		t.Fatal("one maximal receipt must fit")
	}
	for j := 0; j < maxReceipts; j++ {
		id := fmt.Sprintf("%064x", j)
		change := map[string]string{id: strings.Repeat("e", 64)}
		if !r.fits(change) {
			ordinary, _ := json.Marshal(r)
			if len(ordinary)+140 > 3584 {
				t.Fatal("fixture does not isolate future capacity")
			}
			break
		}
		r[id] = change[id]
	}
	if len(r) < 2 || len(r) >= maxReceipts || !r.fits(map[string]string{key: largest.encode()}) || !r.fits(map[string]string{key: "u:" + strings.Repeat("d", 64)}) {
		t.Fatal("journal lacks room to undo")
	}
	for id := range r {
		if id != key {
			r[id] = "u:" + r[id]
		}
	}
	if !r.fits(map[string]string{key: largest.encode()}) {
		t.Fatal("undo displaced by another receipt")
	}
	legacy := taskReceipts{}
	for j := 0; j < 24; j++ {
		legacy[fmt.Sprintf("%064x", j)] = "u:" + strings.Repeat("e", 64)
	}
	if !legacy.fits(nil) || legacy.fits(map[string]string{key: ""}) || legacy.fits(map[string]string{fmt.Sprintf("%064x", 2): b.encode()}) {
		t.Fatal("mixed receipt quotas")
	}
	for _, positions := range [][]blockPosition{nil, {}, {{-1, 0}}, {{65536, 0}}, {{0, 65537}}, {{0, -1}}, {{1, 0}, {1, 1}}, {{2, 0}, {1, 2}}, {{0, 2}, {1, 1}}, append([]blockPosition{{0, 0}}, b.positions...)} {
		bad := b
		bad.positions = positions
		if _, ok := parseBlockReceipt(bad.encode()); ok {
			t.Fatal("invalid positions")
		}
	}
	good := b.encode()
	for _, value := range []string{"b1.", good + " ", strings.Replace(good, "ma.", "mx.", 1), strings.Replace(good, "[65408,65536]", "[65408,65536,1]", 1), strings.Replace(good, b.target, "bad", 1), strings.Replace(good, b.digest, "bad", 1)} {
		if _, ok := parseBlockReceipt(value); ok {
			t.Fatal("non-canonical receipt")
		}
	}
	for _, mutate := range []func(*blockIntent){
		func(i *blockIntent) { i.Tag = "bad" }, func(i *blockIntent) { i.Tag = strings.Repeat("x", 32) }, func(i *blockIntent) { i.Target = "bad" },
		func(i *blockIntent) { i.Peer = "unknown" }, func(i *blockIntent) { i.Selected = nil }, func(i *blockIntent) { i.Selected = []int{1} },
		func(i *blockIntent) { i.Prior = "U:invalid" }, func(i *blockIntent) { i.Prior = "" }, func(i *blockIntent) { i.Action = "replay" },
		func(i *blockIntent) { i.Action = "apply" }, func(i *blockIntent) { i.Before = "" }, func(i *blockIntent) { i.After = "x" },
	} {
		bad := largest
		mutate(&bad)
		if validIntent(bad.encode()) {
			t.Fatal("malformed pending receipt")
		}
	}
}

func TestTaskBlocksLedgerIntegrity(t *testing.T) {
	seed, result := "a\nb\nc\nd\n", "A\nb\nC\nd\n"
	v, p, files := previewFixture(t, &seed)
	q, w := previewAttempt(t, v, p, files, "a", &result)
	installBlocks(t, v, blockRequest(q, false, 0, 1))
	data, err := os.ReadFile(filepath.Join(w, "receipts"))
	must(t, err)
	var m taskReceipts
	must(t, json.Unmarshal(data, &m))
	id := q.Access.Allowed[0]
	b, ok := parseBlockReceipt(m[id])
	if !ok {
		t.Fatal("missing receipt")
	}
	for _, mutate := range []func(*blockReceipt){
		func(x *blockReceipt) { x.digest = strings.Repeat("1", 96) }, func(x *blockReceipt) { x.target = strings.Repeat("2", 96) },
		func(x *blockReceipt) { x.undo = true }, func(x *blockReceipt) { x.merged = true },
		func(x *blockReceipt) { x.positions = []blockPosition{{0, 0}} }, func(x *blockReceipt) { x.positions = []blockPosition{{0, 1}, {1, 2}} },
		func(x *blockReceipt) { x.positions = []blockPosition{{0, 65536}} }, func(x *blockReceipt) { x.positions = []blockPosition{{99, 0}} },
	} {
		corrupt := b
		mutate(&corrupt)
		raw, _ := json.Marshal(taskReceipts{id: corrupt.encode()})
		must(t, os.WriteFile(filepath.Join(w, "receipts"), raw, 0600))
		noBlockEffect(t, v, blockRequest(q, true, 0))
	}
	duplicate := fmt.Sprintf("{%q:%q,%q:%q}", id, "pending-apply-"+strings.Repeat("a", 32), id, b.encode())
	must(t, os.WriteFile(filepath.Join(w, "receipts"), []byte(duplicate), 0600))
	if _, err := v.ReviewTask(t.Context(), q); !errors.Is(err, ErrRecovery) {
		t.Fatal("shadowed journal intent", err)
	}
	must(t, os.WriteFile(filepath.Join(w, "receipts"), data, 0600))
	must(t, os.WriteFile(filepath.Join(p, "code.txt"), []byte("A\nb\nC\nlocal\n"), 0600))
	noBlockEffect(t, v, blockRequest(q, true, 1))
	taskText(t, q, "code.txt", "A\nb\nC\nlocal\n")
}

func TestTaskBlocksWholeFileIntentInterlock(t *testing.T) {
	seed, result, other := "a\nb\nc\n", "A\nb\nc\n", "a\nb\nC\n"
	v, p, files := previewFixture(t, &seed)
	a, w := previewAttempt(t, v, p, files, "a", &result)
	b, _ := previewAttempt(t, v, p, files, "b", &other)
	initial := reviewed(t, v, a)
	done, err := v.ReviewTask(t.Context(), choose(a, initial, "apply", 0))
	must(t, err)
	if done.Status != "complete" {
		t.Fatal("legacy setup failed")
	}
	held, err := os.Open(p)
	must(t, err)
	defer held.Close()
	dir, version, err := hostParent(held, "code.txt")
	must(t, err)
	dir.Close()
	target := blockTarget(TaskChange{Path: "code.txt", host: version})
	unrelated := blockTarget(TaskChange{Path: "another.txt", host: version})
	writeIntent := func(action, address string) {
		t.Helper()
		tag := strings.Repeat("a", 32)
		raw, _ := json.Marshal(taskReceipts{a.Access.Allowed[0]: "pending-" + action + "-" + address + tag})
		must(t, os.WriteFile(filepath.Join(w, "receipts"), raw, 0600))
		row := reviewed(t, v, a).Changes[0]
		if row.State != "uncertain" || row.LastAction != action || row.Recovery != ".sepia-"+tag {
			t.Fatal("lost file repair tag")
		}
	}
	for _, action := range []string{"apply", "undo"} {
		for _, prefix := range []string{"", target + "-"} {
			writeIntent(action, prefix)
			if _, err := v.ReviewTask(t.Context(), blockRequest(b, false, 0)); !errors.Is(err, ErrRecovery) {
				t.Fatal("unconfirmed legacy installation treated as a local edit", err)
			}
		}
	}
	writeIntent("apply", unrelated+"-")
	planBlocks(t, v, blockRequest(b, false, 0))
	taskText(t, a, "code.txt", result)
	for _, bad := range []string{"pending-apply--", "pending-apply-bad-", "pending-take-" + target + "-", "pending-undo-" + strings.ToUpper(target) + "-"} {
		if validIntent(bad + strings.Repeat("a", 32)) {
			t.Fatal("accepted malformed intent")
		}
	}
}

func TestTaskBlocksNestedDeletionAliases(t *testing.T) {
	v, project, _ := previewFixture(t, nil)
	nested := filepath.Join(project, "nested")
	must(t, os.Mkdir(nested, 0700))
	for _, name := range []string{"seed.txt", "code.txt", "another.txt"} {
		must(t, os.WriteFile(filepath.Join(nested, name), []byte("seed"), 0600))
	}
	q := TaskReviewRequest{Project: project, ID: "task-" + strings.Repeat("a", 59), Action: "paths", Selection: []string{"nested/another.txt", "nested/code.txt"}}
	root, err := os.Open(project)
	must(t, err)
	defer root.Close()
	lease, _, err := v.AcquireFresh(q.ID)
	must(t, err)
	_, err = lease.PrepareTaskWorkspace(root, q.Selection, q.ID)
	must(t, err)
	must(t, lease.Close())
	w := filepath.Join(v.path, "slots", q.ID, "control/workspace")
	must(t, os.Rename(filepath.Join(w, "current"), filepath.Join(w, "baseline")))
	must(t, os.Mkdir(filepath.Join(w, "current"), 0700))
	listing, err := v.ReviewTask(t.Context(), q)
	must(t, err)
	if len(listing.Changes) != 2 || listing.Changes[1].Path != "nested/code.txt" {
		t.Fatal("missing nested candidates")
	}
	q.Access = ReviewPolicy{Digests: []string{"absent", "absent", "absent", "absent", "absent"}, Allowed: []string{listing.Changes[0].ID, listing.Changes[1].ID}}
	q.Action = "review"
	placed, err := v.ReviewTask(t.Context(), choose(q, reviewed(t, v, q), "apply", 1))
	must(t, err)
	if placed.Status != "complete" {
		t.Fatal("deletion did not complete")
	}
	r := filepath.Join(w, "receipts")
	raw, err := os.ReadFile(r)
	must(t, err)
	var m taskReceipts
	must(t, json.Unmarshal(raw, &m))
	id := listing.Changes[1].ID
	if !validDeletionReceipt(m[id]) || validDeletionReceipt(m[id]+"x") || validDeletionReceipt("d1."+strings.Repeat("?", 64)) {
		t.Fatal("bad absent version binding")
	}
	addition := "new"
	b, _ := previewAttempt(t, v, nested, []string{"seed.txt"}, "b", &addition)
	check := func() {
		t.Helper()
		if _, err := v.ReviewTask(t.Context(), blockRequest(b, false, 0)); !errors.Is(err, ErrBusy) {
			t.Fatal("nested addition could mask deletion", err)
		}
		plain := reviewed(t, v, b)
		if _, err := v.ReviewTask(t.Context(), choose(b, plain, "apply", 0)); !errors.Is(err, ErrBusy) {
			t.Fatal("whole-file addition could mask deletion", err)
		}
	}
	check()
	dir, missing, err := hostParent(root, "nested/code.txt")
	must(t, err)
	dir.Close()
	// Two proposed deletions share the same missing parent. A newly issued
	// receipt identifies which one was actually installed, even across roots.
	if err := v.checkTaskOwners(t.Context(), b.ID, []TaskChange{{Path: "another.txt", host: missing}}, ""); err != nil {
		t.Fatal("blocked a distinct entry", err)
	}
	// Prior versions know just the parent. Recover the possible basename
	// from the original projection and conservatively protect it.
	legacy, _ := json.Marshal(taskReceipts{id: stamp(missing)})
	must(t, os.WriteFile(r, legacy, 0600))
	check()
	must(t, os.WriteFile(r, raw, 0600))
	reverted, err := v.ReviewTask(t.Context(), choose(q, reviewed(t, v, q), "undo", 1))
	must(t, err)
	if reverted.Status != "complete" {
		t.Fatal("whole-file delete lost undo")
	}
	taskText(t, q, "nested/code.txt", "seed")
}

func TestTaskBlocksInterruptedFinalReceipt(t *testing.T) {
	seed, result := "before\n", "after\n"
	v, project, files := previewFixture(t, &seed)
	q, work := previewAttempt(t, v, project, files, "c", &result)
	must(t, os.WriteFile(filepath.Join(work, "current", "seed.txt"), []byte("unrelated\n"), 0600))
	r := blockRequest(q, false, 0)
	plan, _ := planBlocks(t, v, r)
	interruptBlocks(t, v, r, true)
	journal := filepath.Join(work, "receipts")
	committed, err := os.ReadFile(journal)
	must(t, err)
	file := q.Access.Allowed[0]
	paths := q
	paths.Action = "paths"
	paths.Access = ReviewPolicy{}
	// Neither a torn write nor an apparently complete replacement is evidence.
	for _, raw := range []string{"{", "{\"" + file + "\":\"" + strings.Repeat("a", 64) + "\"}"} {
		must(t, os.WriteFile(journal+".next", []byte(raw), 0600))
		for _, request := range []TaskReviewRequest{paths, q} {
			got, e := v.ReviewTask(t.Context(), request)
			must(t, e)
			if got.Status != "recovery" || got.Revision != "" || got.Preview != nil || len(got.Completed) != 0 || len(got.Changes) != 1 {
				t.Fatal("not an isolated diagnostic")
			}
			row := got.Changes[0]
			if row.ID != file || row.Path != "code.txt" || row.Diff != "" || row.Blocks != 0 || row.before != nil || row.after != nil {
				t.Fatal("recovery read text or lost target")
			}
			if request.Action == "paths" {
				if row.Recovery != "" || row.LastAction != "" || len(row.PendingBlocks) != 0 {
					t.Fatal("intent exposed before authorization")
				}
			} else if row.State != "uncertain" || row.LastAction != "apply" || !slices.Equal(row.PendingBlocks, []int{0}) || !strings.HasPrefix(row.Recovery, ".sepia-") {
				t.Fatal("durable intent missing")
			}
		}
		denied, stale := q, q
		denied.Access.Allowed = nil
		stale.Access.Digests = []string{"absent"}
		page := q
		page.Preview = &TaskPreviewRequest{File: file}
		whole := q
		whole.Action, whole.Revision, whole.Confirm, whole.Files = "apply", strings.Repeat("a", 64), true, []string{file}
		for _, bad := range []TaskReviewRequest{denied, stale, page, r, blockWrite(r, plan.Revision), whole} {
			if got, e := v.ReviewTask(t.Context(), bad); e == nil || got.Preview != nil || len(got.Changes) != 0 || len(got.Completed) != 0 {
				t.Fatal("a temporary receipt authorized an operation")
			}
		}
		for file, want := range map[string]string{journal: string(committed), journal + ".next": raw} {
			body, err := os.ReadFile(file)
			must(t, err)
			if string(body) != want {
				t.Fatal("diagnostic edited receipts")
			}
		}
		taskText(t, q, "code.txt", result)
	}
	// A temporary intent by itself cannot authorize even the diagnostic.
	must(t, os.WriteFile(journal+".next", committed, 0600))
	must(t, os.WriteFile(journal, []byte("{}"), 0600))
	for _, request := range []TaskReviewRequest{paths, q} {
		if _, e := v.ReviewTask(t.Context(), request); !errors.Is(e, ErrRecovery) {
			t.Fatal("credited temporary intent", e)
		}
	}
}
