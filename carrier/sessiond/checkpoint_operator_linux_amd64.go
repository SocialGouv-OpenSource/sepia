//go:build linux && amd64

package sessiond

import (
	"context"
	"crypto/sha512"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path"
	"strings"
	"syscall"
)

// The private host evaluates rules. Neither the worker nor the external
// operator supplies Access, Pair, Project, ID or the source selection.
type CheckpointRequest struct {
	ID, Project, Action, Pair, Revision, Epoch string
	Files, Selection                           []string
	Confirm                                    bool
	Access                                     ReviewPolicy
}

type CheckpointReport struct {
	Status  string `json:"status"`
	Enabled bool   `json:"enabled"`
	Pair    string `json:"pair"`
	CheckpointReview
	// Only the trusted host receives the path-only discovery response.
	Epoch    string   `json:"epoch,omitempty"`
	Paths    []string `json:"paths,omitempty"`
	Restored []string `json:"restored,omitempty"`
}

func checkpointID(s string) bool {
	return len(s) == 96 && strings.IndexFunc(s, func(r rune) bool { return !(r >= '0' && r <= '9' || r >= 'a' && r <= 'f') }) < 0
}

func (r CheckpointRequest) valid() bool {
	if !validID(r.ID) || strings.HasPrefix(r.ID, "task-") || !path.IsAbs(r.Project) || r.Project == "/" || path.Clean(r.Project) != r.Project {
		return false
	}
	if r.Action == "restore" || r.Action == "review" {
		if !checkpointID(r.Epoch) || !checkpointID(r.Pair) || len(r.Access.Digests) != 4 || len(r.Access.Allowed) > 4096 {
			return false
		}
	} else if r.Epoch != "" || r.Pair != "" || len(r.Access.Allowed) != 0 || len(r.Access.Digests) != 0 {
		return false
	}
	if r.Action == "restore" {
		if !r.Confirm || !checkpointID(r.Revision) || len(r.Files) < 1 || len(r.Files) > 24 {
			return false
		}
		seen := map[string]bool{}
		for _, id := range r.Files {
			if !checkpointID(id) || seen[id] {
				return false
			}
			seen[id] = true
		}
		return true
	}
	if len(r.Files) != 0 {
		return false
	}
	switch r.Action {
	case "enable":
		return r.Confirm && r.Revision == ""
	case "disable":
		return r.Confirm && (r.Revision == "" || checkpointID(r.Revision))
	case "paths", "review":
		return !r.Confirm && r.Revision == ""
	}
	return false
}

// An absent rule file is witnessed by the nearest existing directory.
// Walk through held descriptors and refuse any symlink, including at the
// leaf. Replacing a rule with byte-identical contents must retire consent.
func ruleIdentity(name string) (string, error) {
	fd, err := syscall.Open("/", pathOnly|syscall.O_CLOEXEC|syscall.O_DIRECTORY, 0)
	if err != nil {
		return "", err
	}
	defer func() { syscall.Close(fd) }()
	parts := strings.Split(strings.TrimPrefix(name, "/"), "/")
	depth := 0
	var ancestors strings.Builder
	for i, part := range parts {
		// All rules have a fixed three-component suffix relative to trusted
		// roots. Attest the directories in that suffix as well as the leaf:
		// moving .pi or agent away and back can leave the file unchanged.
		if i > len(parts)-3 {
			var dir syscall.Stat_t
			if err := syscall.Fstat(fd, &dir); err != nil {
				return "", err
			}
			fmt.Fprintf(&ancestors, "%d:%d:%d:%d:%d:%d/", dir.Dev, dir.Ino, dir.Mtim.Sec, dir.Mtim.Nsec, dir.Ctim.Sec, dir.Ctim.Nsec)
		}
		flags := pathOnly | syscall.O_CLOEXEC | syscall.O_NOFOLLOW
		if i+1 < len(parts) {
			flags |= syscall.O_DIRECTORY
		}
		child, err := syscall.Openat(fd, part, flags, 0)
		if err == syscall.ENOENT {
			break
		}
		if err != nil {
			return "", err
		}
		syscall.Close(fd)
		fd = child
		depth++
	}
	var st syscall.Stat_t
	if err := syscall.Fstat(fd, &st); err != nil {
		return "", err
	}
	if depth == len(parts) && (st.Mode&syscall.S_IFMT != syscall.S_IFREG || st.Nlink != 1) {
		return "", ErrUnsafe
	}
	return ancestors.String() + fmt.Sprintf("%d:%d:%d:%d:%d:%d:%d", depth, st.Dev, st.Ino, st.Mtim.Sec, st.Mtim.Nsec, st.Ctim.Sec, st.Ctim.Nsec), nil
}

func ruleEpoch(names []string) (string, error) {
	h := sha512.New384()
	fmt.Fprintln(h, "sepia/checkpoint-rules-v1")
	for _, name := range names {
		state, err := ruleIdentity(name)
		if err != nil {
			return "", ErrStale
		}
		fmt.Fprintf(h, "%q %s\n", name, state)
	}
	return fmt.Sprintf("%x", h.Sum(nil)), nil
}

func (v *Vault) checkpointRules(r CheckpointRequest) []string {
	const rules = ".pi/sepia/permissions.json"
	root := path.Join(v.path, "slots", r.ID, "control/workspace")
	return []string{path.Join(path.Dir(v.path), "agent/sepia/permissions.json"), path.Join(r.Project, rules), path.Join(root, "current", rules), path.Join(root, "previous", rules)}
}

// Pin the decisions for one request to the exact bytes parsed by the
// supervisor. Recheck all mutable inputs on every policy version read.
// ruleDigest uses the same on-wire format as the existing task policy.
func (v *Vault) checkpointPolicy(r CheckpointRequest) CheckpointPolicy {
	names := v.checkpointRules(r)
	allow := make(map[string]bool, len(r.Access.Allowed))
	for _, name := range r.Access.Allowed {
		allow[name] = true
	}
	authorize := func(_ context.Context, name string) (bool, error) { return allow[name], nil }
	raw, _ := json.Marshal(r.Access)
	version := fmt.Sprintf("%x", sha512.Sum384(append([]byte("sepia/checkpoint-access-v1\n"+r.Epoch+"\n"), raw...)))
	return CheckpointPolicy{Allow: authorize, CreateDirectory: authorize, Revision: func(ctx context.Context) (string, error) {
		// Both collections must still agree with discovery, before any
		// rule was read by the host. A changed input cancels all grants.
		if epoch, err := ruleEpoch(names); err != nil || epoch != r.Epoch {
			return "", ErrStale
		}
		for i, name := range names {
			if err := ctx.Err(); err != nil {
				return "", err
			}
			got, err := ruleDigest(name)
			if err != nil || got != r.Access.Digests[i] {
				return "", ErrStale
			}
		}
		if epoch, err := ruleEpoch(names); err != nil || epoch != r.Epoch {
			return "", ErrStale
		}
		return version, nil
	}}
}

// OperateCheckpoint takes the same exclusive lease as a real launch. Discovery
// alone cannot allocate a project reservation or import project contents.
func (v *Vault) OperateCheckpoint(ctx context.Context, source *os.File, r CheckpointRequest) (out CheckpointReport, result error) {
	if !r.valid() || ctx.Err() != nil {
		return out, ErrUnsafe
	}
	lease, _, err := v.openLease(r.ID, false, r.Action != "enable")
	if err == os.ErrNotExist {
		if r.Action == "paths" {
			return CheckpointReport{Status: "paths"}, nil
		}
		return out, ErrStale
	}
	if err != nil {
		return out, err
	}
	defer func() {
		if err := lease.Close(); err != nil {
			out = CheckpointReport{}
			result = errors.Join(result, ErrRecovery)
		}
	}()
	enabled, err := lease.CheckpointEnabled()
	if err != nil {
		return out, err
	}
	if !enabled && r.Action == "paths" {
		return CheckpointReport{Status: "paths"}, nil
	}
	if enabled == (r.Action == "enable") {
		return out, ErrStale
	}
	w, err := lease.PrepareCheckpointWorkspace(source, r.Selection)
	if err != nil {
		return out, err
	}
	if r.Action == "enable" || r.Action == "disable" {
		if err := w.SetCheckpointEnabled(ctx, !enabled, r.Revision); err != nil {
			return out, err
		}
		return CheckpointReport{Status: r.Action + "d", Enabled: !enabled}, nil
	}
	summary, err := w.PreviewCheckpoint(ctx)
	if err != nil {
		return out, err
	}
	if r.Action == "paths" {
		answer := CheckpointReport{Status: "paths", Enabled: true, Pair: summary.Revision}
		if summary.Revision == "" {
			return answer, nil
		}
		// Collect names without rendering or disclosing either version. The
		// second pass is bound to the exact pair and independently re-filters.
		_, err = w.ReviewCheckpoint(ctx, CheckpointPolicy{
			Revision: func(context.Context) (string, error) { return "discovery", nil },
			Allow: func(_ context.Context, name string) (bool, error) {
				answer.Paths = append(answer.Paths, name)
				return false, nil
			},
		})
		if errors.Is(err, ErrCapacity) {
			answer.Status = "limited"
			answer.Paths = nil
			return answer, nil
		}
		if err != nil {
			return out, err
		}
		answer.Epoch, err = ruleEpoch(v.checkpointRules(r))
		if err != nil {
			return out, err
		}
		return answer, nil
	}
	if summary.Revision != r.Pair {
		return out, ErrStale
	}
	policy := v.checkpointPolicy(r)
	if r.Action == "review" {
		review, err := w.ReviewCheckpoint(ctx, policy)
		if err != nil {
			return out, err
		}
		return CheckpointReport{Status: "review", Enabled: true, Pair: r.Pair, CheckpointReview: review}, nil
	}
	restored, err := w.RestoreCheckpoint(ctx, policy, CheckpointSelection{Revision: r.Revision, Confirm: r.Confirm, Files: r.Files})
	if err != nil {
		return out, err
	}
	return CheckpointReport{Status: "restored", Enabled: true, Pair: restored.Revision, Restored: restored.Restored}, nil
}
