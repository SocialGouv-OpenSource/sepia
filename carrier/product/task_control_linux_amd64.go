//go:build linux && amd64

package product

import (
	"bufio"
	"bytes"
	"context"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"os"
	"sync"
	"time"

	"sepia/carrier/immutable"
	"sepia/carrier/resource"
	"sepia/carrier/sessiond"
)

// A private host channel, never mounted in a worker. Worker bytes are framed as
// data. This owner emits receipts after native reap and publication. A session
// can run two independent turns in one batch and retain up to eight attempts.
type TaskCommand struct {
	Version  int
	Sequence uint64
	Action   string
	Key      TaskKey
	Revision string
	Start    *TaskStart `json:",omitempty"`
	Data     []byte     `json:",omitempty"`
}
type TaskStart struct {
	Broker, Settings, Models, Profiles, Context, Language string
	LimitMS                                               int64
}
type TaskEvent struct {
	Version  int                  `json:"version"`
	Sequence uint64               `json:"sequence,omitempty"`
	Kind     string               `json:"kind"`
	Key      TaskKey              `json:"key,omitempty"`
	Data     []byte               `json:"data,omitempty"`
	ID       string               `json:"id,omitempty"`
	OK       bool                 `json:"ok"`
	Code     string               `json:"code,omitempty"`
	Report   *sessiond.Management `json:"report,omitempty"`
}

const taskFrameLimit = 2 << 20

func decodeTaskCommand(data []byte) (TaskCommand, error) {
	var c TaskCommand
	d := json.NewDecoder(bytes.NewReader(data))
	d.DisallowUnknownFields()
	if len(data) > taskFrameLimit || d.Decode(&c) != nil || d.Decode(new(any)) != io.EOF || c.Version != 1 || c.Sequence == 0 || c.Sequence > 1_000_000 {
		return c, sessiond.ErrUnsafe
	}
	if _, err := taskID(c.Key); err != nil {
		return c, err
	}
	switch c.Action {
	case "start":
		s := c.Start
		if s == nil || c.Revision != "" || len(c.Data) != 0 || len(s.Settings) > 1<<20 || len(s.Models) > 256<<10 || len(s.Profiles) > 512<<10 || len(s.Context) == 0 || len(s.Context) > 16384 || s.Language != "en" && s.Language != "fr" || s.LimitMS < 1 || s.LimitMS > 3_600_000 {
			return c, sessiond.ErrUnsafe
		}
	case "input":
		if c.Start != nil || c.Revision != "" || len(c.Data) == 0 || len(c.Data) > 16384 {
			return c, sessiond.ErrUnsafe
		}
	case "eof", "stop", "inspect", "retry-cleanup":
		if c.Start != nil || c.Revision != "" || len(c.Data) != 0 {
			return c, sessiond.ErrUnsafe
		}
	case "release", "delete-archive":
		decoded, invalidRevision := hex.DecodeString(c.Revision)
		if c.Start != nil || len(c.Data) != 0 || len(decoded) != 32 || invalidRevision != nil || hex.EncodeToString(decoded) != c.Revision {
			return c, sessiond.ErrUnsafe
		}
	default:
		return c, sessiond.ErrUnsafe
	}
	return c, nil
}

type taskTurn struct {
	key    TaskKey
	cancel context.CancelFunc
	input  chan []byte
	eof    bool
}

// TaskControl owns its TaskOwner until the root's independent lifetime closes.
// Output queues and worker input queues are bounded; a blocked reader cancels
// the service instead of preventing cancellation or retaining unbounded data.
func TaskControl(parentContext context.Context, r ControlRequest, commands, events *os.File) (result error) {
	if r.Version != 1 || r.Operation != "tasks" || len(r.Args) != 0 {
		return sessiond.ErrUnsafe
	}
	ctx, cancel := context.WithCancel(parentContext)
	defer cancel()
	project, err := directoryInput(r.Project)
	if err != nil {
		return err
	}
	defer project.Close()
	vault, err := sessiond.OpenVault(r.Vault, r.Policy)
	if err != nil {
		return err
	}
	defer vault.Close()
	parent, err := directoryInput(r.Cgroup)
	if err != nil {
		return err
	}
	defer parent.Close()
	runtime, err := runtimeInput(r.Runtime, r.RuntimeLimits)
	if err != nil {
		return err
	}
	defer runtime.Close()
	source, hash, err := artifactInput(r.Init)
	if err != nil {
		return err
	}
	defer source.Close()
	init, err := immutable.Seal(source, hash, r.Init.Size)
	if err != nil {
		return err
	}
	defer init.Close()
	owner, err := NewTaskOwner(vault, parent, project, r.Selection, 8, resource.Limits{MemoryBytes: 2 << 30, Pids: 256, CPUQuotaMicros: 200000})
	if owner != nil {
		defer func() { result = errors.Join(result, owner.Close()) }()
	}
	if err != nil {
		return err
	}
	outgoing := make(chan TaskEvent, 16)
	writerDone := make(chan struct{})
	go func() {
		defer close(writerDone)
		encoder := json.NewEncoder(events)
		for {
			select {
			case e := <-outgoing:
				if encoder.Encode(e) != nil {
					cancel()
					return
				}
			case <-ctx.Done():
				return
			}
		}
	}()
	// Closing a pipe on cancellation also interrupts a blocked encode/read. This
	// watcher is independent of the command reader and of worker output pressure.
	watchDone := make(chan struct{})
	go func() { defer close(watchDone); <-ctx.Done(); commands.Close(); events.Close() }()
	defer func() { cancel(); <-writerDone; <-watchDone }()
	emit := func(e TaskEvent) bool {
		e.Version = 1
		select {
		case outgoing <- e:
			return true
		case <-ctx.Done():
			return false
		default:
			cancel()
			return false
		}
	}
	var mu sync.Mutex
	active := make(map[TaskKey]*taskTurn)
	var workers sync.WaitGroup
	defer func() { cancel(); workers.Wait() }()
	if !emit(TaskEvent{Kind: "ready", OK: true}) {
		return sessiond.ErrUnsafe
	}
	scanner := bufio.NewScanner(commands)
	scanner.Buffer(make([]byte, 4096), taskFrameLimit+1)
	var last uint64
	for scanner.Scan() {
		c, err := decodeTaskCommand(scanner.Bytes())
		if err != nil || c.Sequence <= last {
			return sessiond.ErrUnsafe
		}
		last = c.Sequence
		if ctx.Err() != nil {
			if parentContext.Err() != nil {
				return nil
			}
			return sessiond.ErrUnsafe
		}
		reply := TaskEvent{Sequence: c.Sequence, Key: c.Key, Kind: "reply", OK: true}
		mu.Lock()
		turn := active[c.Key]
		full := len(active) >= 2
		mu.Unlock()
		switch c.Action {
		case "start":
			if turn != nil || full {
				err = sessiond.ErrBusy
				break
			}
			runContext, stop := context.WithCancel(ctx)
			current := &taskTurn{key: c.Key, cancel: stop, input: make(chan []byte, 4)}
			mu.Lock()
			active[c.Key] = current
			mu.Unlock()
			if !emit(reply) {
				return sessiond.ErrUnsafe
			}
			workers.Add(1)
			go func(command TaskCommand) {
				defer workers.Done()
				defer stop()
				spec := Spec{Runtime: runtime, InitImage: init, Language: command.Start.Language, Args: []string{"--mode", "rpc", "--no-session", "--no-mcp", "--no-approve", "--tools", "read,edit,write"}, Limit: time.Duration(command.Start.LimitMS) * time.Millisecond}
				var held []*os.File
				defer func() {
					for _, f := range held {
						f.Close()
					}
				}()
				open := func(body string) (*os.File, error) {
					f, e := publicFile(body)
					if f != nil {
						held = append(held, f)
					}
					return f, e
				}
				runErr := error(nil)
				spec.Broker, runErr = directoryInput(command.Start.Broker)
				if spec.Broker != nil {
					held = append(held, spec.Broker)
				}
				if runErr == nil {
					spec.Settings, runErr = open(command.Start.Settings)
				}
				if runErr == nil {
					spec.BrokerConfig, runErr = open(command.Start.Models)
				}
				if runErr == nil && command.Start.Profiles != "" {
					spec.Profiles, runErr = open(command.Start.Profiles)
				}
				if runErr == nil {
					spec.TaskContext, runErr = open(command.Start.Context)
				}
				var id string
				if runErr == nil {
					id, runErr = taskPipes(runContext, stop, current.input, &spec, func(e TaskEvent) bool { e.Key = command.Key; e.Sequence = command.Sequence; return emit(e) }, func() (string, error) { return owner.Run(runContext, command.Key, spec) })
				}
				event := TaskEvent{Kind: "settled", Sequence: command.Sequence, Key: command.Key, ID: id, OK: runErr == nil}
				if runErr != nil {
					event.Code = ControlCode(runErr)
				}
				mu.Lock()
				delete(active, command.Key)
				emit(event)
				mu.Unlock()
			}(c)
			continue
		case "input", "eof", "stop":
			if turn == nil || turn.key != c.Key {
				err = sessiond.ErrUnsafe
				break
			}
			if c.Action == "stop" {
				turn.cancel()
				break
			}
			if turn.eof {
				err = sessiond.ErrUnsafe
				break
			}
			if c.Action == "eof" {
				turn.eof = true
				close(turn.input)
				break
			}
			select {
			case turn.input <- append([]byte{}, c.Data...):
			default:
				turn.cancel()
				err = sessiond.ErrCapacity
			}
		default:
			if turn != nil {
				err = sessiond.ErrBusy
				break
			}
			management, done := context.WithTimeout(ctx, 120*time.Second)
			var report sessiond.Management
			switch c.Action {
			case "inspect":
				report, err = owner.Inspect(management, c.Key)
			case "release":
				report, err = owner.Release(management, c.Key, c.Revision)
			case "delete-archive":
				report, err = owner.DeleteArchive(management, c.Key, c.Revision)
			case "retry-cleanup":
				err = owner.RetryCleanup(management, c.Key)
			}
			done()
			if err == nil {
				reply.Report = &report
			}
		}
		if err != nil {
			reply.OK = false
			reply.Code = ControlCode(err)
		}
		if !emit(reply) {
			return sessiond.ErrUnsafe
		}
	}
	if ctx.Err() != nil {
		if parentContext.Err() != nil {
			return nil
		}
		return sessiond.ErrUnsafe
	}
	return scanner.Err()
}

func taskPipes(ctx context.Context, cancel context.CancelFunc, input <-chan []byte, spec *Spec, emit func(TaskEvent) bool, run func() (string, error)) (string, error) {
	in, write, err := os.Pipe()
	if err != nil {
		return "", err
	}
	defer in.Close()
	defer write.Close()
	out, output, err := os.Pipe()
	if err != nil {
		return "", err
	}
	defer out.Close()
	defer output.Close()
	logs, logWrite, err := os.Pipe()
	if err != nil {
		return "", err
	}
	defer logs.Close()
	defer logWrite.Close()
	spec.Stdin, spec.Stdout, spec.Stderr = in, output, logWrite
	pipeContext, done := context.WithCancel(ctx)
	defer done()
	var outputErrors [2]error
	var pumps, drains sync.WaitGroup
	pumps.Add(1)
	drains.Add(2)
	inputDone := make(chan struct{})
	go func() {
		defer pumps.Done()
		defer write.Close()
		for {
			select {
			case data, ok := <-input:
				if !ok {
					return
				}
				if _, e := write.Write(data); e != nil {
					return
				}
			case <-inputDone:
				return
			case <-pipeContext.Done():
				return
			}
		}
	}()
	pump := func(reader *os.File, kind string, index int) {
		defer drains.Done()
		buffer := make([]byte, 16384)
		for {
			n, e := reader.Read(buffer)
			if n > 0 && !emit(TaskEvent{Kind: kind, Data: append([]byte{}, buffer[:n]...), OK: true}) {
				cancel()
				return
			}
			if e != nil {
				if e != io.EOF {
					outputErrors[index] = e
				}
				return
			}
		}
	}
	go pump(out, "stdout", 0)
	go pump(logs, "stderr", 1)
	watch := make(chan struct{})
	go func() { defer close(watch); <-pipeContext.Done(); write.Close(); out.Close(); logs.Close() }()
	id, runErr := run()
	// Native reap guarantees no writer remains. Drain both streams before the
	// trusted final frame, even when output looks like a forged native receipt.
	output.Close()
	logWrite.Close()
	write.Close()
	close(inputDone)
	// The input pump may still await a host frame after worker exit.
	drains.Wait()
	done()
	pumps.Wait()
	<-watch
	return id, errors.Join(runErr, outputErrors[0], outputErrors[1], ctx.Err())
}
