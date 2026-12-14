//go:build linux && amd64

package product

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"os"
	"strings"
	"sync"
	"syscall"

	"sepia/carrier/resource"
	"sepia/carrier/sessiond"
)

// TaskKey identifies one host-authorized attempt, not a worker-supplied path.
// Run and Claim are fresh opaque identities chosen by the trusted scheduler.
type TaskKey struct{ Run, Task, Claim string }

type taskRecord struct {
	cleanupUncertain bool
	storageUncertain bool
	lease, leaf      io.Closer
	running          bool
	archive          string
	deleted          bool
	broker           os.FileInfo
	brokerHold       *os.File
}

// TaskOwner is a host-only primitive. It has no worker RPC/HTTP entry point.
// The caller retains vault, source, parent and runtime/config capabilities for
// the owner's lifetime. One finite selection is copied into each private task.
// Broker must be a dedicated endpoint directory, never the parent's directory;
// sibling reuse is rejected here. The caller must bind its model authority to
// that endpoint, not expose the shared logical-parent selector from LiveModels.
type TaskOwner struct {
	mu                 sync.Mutex
	vault              *sessiond.Vault
	pool               *resource.Pool
	parent, source     *os.File
	selection          []string
	capacity, admitted int
	tasks              map[string]*taskRecord
	closed             bool
}

func taskID(key TaskKey) (string, error) {
	for _, word := range []string{key.Run, key.Task, key.Claim} {
		if len(word) < 1 || len(word) > 128 || strings.IndexFunc(word, func(c rune) bool {
			return !(c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' || c >= '0' && c <= '9' || c == '-' || c == '_')
		}) >= 0 {
			return "", sessiond.ErrUnsafe
		}
	}
	body, _ := json.Marshal(struct {
		Kind string
		Key  TaskKey
	}{"task-v1", key})
	digest := sha256.Sum256(body)
	return "task-" + hex.EncodeToString(digest[:])[:59], nil
}

func NewTaskOwner(vault *sessiond.Vault, parent, source *os.File, selection []string, capacity int, limits resource.Limits) (*TaskOwner, error) {
	if vault == nil || source == nil || capacity < 1 || capacity > 16 || len(selection) > 4096 {
		return nil, sessiond.ErrUnsafe
	}
	info, err := source.Stat()
	if err != nil || !info.IsDir() {
		return nil, sessiond.ErrUnsafe
	}
	for _, name := range selection {
		for _, component := range strings.Split(name, "/") {
			if component == ".git" {
				return nil, sessiond.ErrUnsafe
			}
		}
	}
	var token [16]byte
	if _, err := rand.Read(token[:]); err != nil {
		return nil, err
	}
	pool, err := resource.NewPool(parent, "tasks-"+hex.EncodeToString(token[:]), limits)
	if err != nil && pool == nil {
		return nil, err
	}
	owner := &TaskOwner{vault: vault, pool: pool, parent: parent, source: source, selection: append([]string{}, selection...), capacity: capacity, tasks: map[string]*taskRecord{}, closed: err != nil}
	return owner, err
}

// Run reserves before projection or runtime materialization. At most capacity
// attempts (including completed, unreleased results) can be admitted. The vault
// additionally charges slots and archives globally. The immutable archive is a
// shared host input; materialization occurs inside each admitted native leaf.
// ID is returned on every post-admission error so explicit inspection is possible.
// A second call for an attempt never resumes it, even after release or deletion.
func (o *TaskOwner) Run(ctx context.Context, key TaskKey, spec Spec) (id string, result error) {
	id, err := taskID(key)
	if err != nil {
		return "", err
	}
	if o == nil {
		return "", sessiond.ErrUnsafe
	}
	spec.Vault, spec.ID, spec.Parent, spec.Source = o.vault, id, o.parent, o.source
	spec.Selection = append([]string{}, o.selection...)
	if !validSpec(spec) {
		return "", sessiond.ErrUnsafe
	}
	if err := ctx.Err(); err != nil {
		return "", err
	}
	o.mu.Lock()
	if err := ctx.Err(); err != nil {
		o.mu.Unlock()
		return "", err
	}
	if o.closed || o.tasks[id] != nil {
		o.mu.Unlock()
		return "", sessiond.ErrBusy
	}
	if o.admitted >= o.capacity || len(o.tasks) >= 1024 {
		o.mu.Unlock()
		return "", sessiond.ErrCapacity
	}
	brokerHold, err := holdTaskBroker(spec.Broker)
	if err != nil {
		o.mu.Unlock()
		return "", err
	}
	defer func() {
		if brokerHold != nil {
			brokerHold.Close()
		}
	}()
	spec.Broker = brokerHold
	broker, err := brokerHold.Stat()
	if err != nil {
		o.mu.Unlock()
		return "", err
	}
	for _, record := range o.tasks {
		if os.SameFile(record.broker, broker) {
			o.mu.Unlock()
			return "", sessiond.ErrUnsafe
		}
	}
	lease, created, err := o.vault.AcquireFresh(id)
	if err != nil {
		if created {
			o.tasks[id] = &taskRecord{broker: broker, brokerHold: brokerHold, cleanupUncertain: true, storageUncertain: true}
			brokerHold = nil
			o.admitted++
		}
		o.mu.Unlock()
		if created {
			return id, err
		}
		return "", err
	}
	record := &taskRecord{running: true, broker: broker, brokerHold: brokerHold}
	brokerHold = nil
	o.tasks[id] = record
	o.admitted++
	o.mu.Unlock()
	var budget *resource.Group
	defer func() {
		var leaf io.Closer
		if budget != nil {
			leaf = budget
		}
		result = o.settle(record, lease, leaf, result)
	}()
	if err := ctx.Err(); err != nil {
		return id, err
	}
	budget, err = o.pool.NewLeaf("product-"+id, resource.Limits{MemoryBytes: 2 << 30, Pids: 256, CPUQuotaMicros: 200000})
	if err != nil {
		return id, err
	}
	// Cancellation/time expiry is not a successful attempt, even if native teardown
	// and snapshot publication both succeed. No result precedes native cleanup.
	bounded, cancel := context.WithTimeout(ctx, spec.Limit)
	defer cancel()
	err = runWithResources(bounded, spec, lease, budget, id)
	return id, errors.Join(err, bounded.Err())
}

// settle owns the first outer close. Failed capabilities remain held for an
// explicit retry. The record does not become settled before both close attempts.
func (o *TaskOwner) settle(record *taskRecord, lease, leaf io.Closer, result error) error {
	var leafError, leaseError error
	if leaf != nil {
		leafError = leaf.Close()
	}
	if lease != nil {
		leaseError = lease.Close()
	}
	o.mu.Lock()
	defer o.mu.Unlock()
	record.storageUncertain = record.storageUncertain || errors.Is(result, sessiond.ErrCleanup) || errors.Is(result, sessiond.ErrRecovery)
	record.cleanupUncertain = record.storageUncertain || leafError != nil || leaseError != nil
	record.leaf, record.lease = nil, nil
	if leafError != nil {
		record.leaf = leaf
	}
	if leaseError != nil {
		record.lease = lease
	}
	record.running = false
	return errors.Join(result, leafError, leaseError)
}

// RetryCleanup retries only the exact retained capabilities. It never signals a
// process, replays a task or deletes a result. Native/storage recovery still
// requires the vault's explicit reconciliation; a retry cannot erase that cause.
func (o *TaskOwner) RetryCleanup(ctx context.Context, key TaskKey) error {
	o.mu.Lock()
	_, record, err := o.record(key)
	if err != nil {
		o.mu.Unlock()
		return err
	}
	if err := ctx.Err(); err != nil {
		o.mu.Unlock()
		return err
	}
	record.running = true
	lease, leaf := record.lease, record.leaf
	var result error
	if record.storageUncertain {
		result = sessiond.ErrRecovery
	}
	o.mu.Unlock()
	return o.settle(record, lease, leaf, result)
}

func (o *TaskOwner) record(key TaskKey) (string, *taskRecord, error) {
	id, err := taskID(key)
	if err != nil {
		return "", nil, err
	}
	record := o.tasks[id]
	if record == nil || record.deleted {
		return "", nil, sessiond.ErrUnsafe
	}
	if record.running {
		return "", nil, sessiond.ErrBusy
	}
	return id, record, nil
}

// Inspect returns the exact revision needed by an explicit release/delete.
func (o *TaskOwner) Inspect(ctx context.Context, key TaskKey) (sessiond.Management, error) {
	o.mu.Lock()
	defer o.mu.Unlock()
	id, record, err := o.record(key)
	if err != nil {
		return sessiond.Management{}, err
	}
	if record.archive != "" {
		id = record.archive
	}
	result, err := o.vault.Manage(ctx, "inspect", id, "")
	if record.cleanupUncertain && len(result.Reservations) == 1 {
		result.Reservations[0].State = "recovery"
	}
	return result, err
}

// Release archives only a settled, clean attempt. An uncertain native shutdown
// requires separate explicit reconciliation; it never refunds admission here.
func (o *TaskOwner) Release(ctx context.Context, key TaskKey, revision string) (sessiond.Management, error) {
	o.mu.Lock()
	defer o.mu.Unlock()
	id, record, err := o.record(key)
	if err != nil {
		return sessiond.Management{}, err
	}
	if record.cleanupUncertain {
		return sessiond.Management{}, sessiond.ErrRecovery
	}
	if record.archive != "" {
		return sessiond.Management{}, sessiond.ErrUnsafe
	}
	seen, err := o.vault.Manage(ctx, "inspect", id, "")
	if err != nil {
		return seen, err
	}
	if len(seen.Reservations) != 1 || seen.Reservations[0].State != "idle" {
		return seen, sessiond.ErrRecovery
	}
	released, err := o.vault.Manage(ctx, "release", id, revision)
	if err != nil {
		return released, err
	}
	record.archive = released.Archive
	record.deleted = released.Archive == ""
	o.admitted--
	return released, nil
}

// DeleteArchive requires a fresh inspection revision and explicit host intent.
// Archive capacity is retained until this succeeds; it never deletes a live slot.
func (o *TaskOwner) DeleteArchive(ctx context.Context, key TaskKey, revision string) (sessiond.Management, error) {
	o.mu.Lock()
	defer o.mu.Unlock()
	_, record, err := o.record(key)
	if err != nil {
		return sessiond.Management{}, err
	}
	if record.cleanupUncertain {
		return sessiond.Management{}, sessiond.ErrRecovery
	}
	if record.archive == "" {
		return sessiond.Management{}, sessiond.ErrUnsafe
	}
	result, err := o.vault.Manage(ctx, "delete-archive", record.archive, revision)
	if err == nil {
		record.deleted = true
	}
	return result, err
}

// Close retires only the empty native pool. Results/archives remain charged in
// the caller-owned vault and may still be explicitly inspected and released.
func (o *TaskOwner) Close() error {
	if o == nil {
		return nil
	}
	o.mu.Lock()
	defer o.mu.Unlock()
	for _, record := range o.tasks {
		if record.running || record.leaf != nil || record.lease != nil {
			return sessiond.ErrBusy
		}
	}
	if err := o.pool.Close(); err != nil {
		return err
	}
	o.closed = true
	var result error
	for _, record := range o.tasks {
		if record.brokerHold != nil {
			result = errors.Join(result, record.brokerHold.Close())
			record.brokerHold = nil
		}
	}
	return result
}

// Retain the inode while its identity is in the attempt history, even after the
// host unlinks the endpoint. A cached FileInfo alone can match a reused inode.
// This duplicate belongs to the owner, not to the caller or any worker exec.
func holdTaskBroker(file *os.File) (*os.File, error) {
	raw, err := file.SyscallConn()
	if err != nil {
		return nil, err
	}
	var duplicate uintptr
	var failure error
	err = raw.Control(func(fd uintptr) {
		n, _, e := syscall.Syscall(syscall.SYS_FCNTL, fd, syscall.F_DUPFD_CLOEXEC, 0)
		if e != 0 {
			failure = e
			return
		}
		duplicate = n
	})
	if err != nil || failure != nil {
		return nil, errors.Join(err, failure)
	}
	return os.NewFile(duplicate, "task-broker-identity"), nil
}
