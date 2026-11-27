package supervisor

// The two decisions the user takes in the desktop: ending an interface a browser or a terminal
// holds so that the window holds it (D1), and closing the window while a session works or waits
// for an answer (D2).

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"sepia/carrier/instance"
	"sepia/desktop/internal/bridge"
)

// TakeOverQuestion is D1's question.
const TakeOverQuestion = "sepia est déjà ouvert dans votre navigateur (ou dans un terminal). Le fermer et ouvrir sepia ici ? Ses sessions en cours seront arrêtées ; leurs transcriptions restent."

// takeLockOver is D1: another interface held the lock when the desktop started. It looks again
// before it asks and once « Oui » is answered: a lock freed meanwhile is taken, a desktop that now
// answers `window` — one that took the lock and had not bound its socket yet at the first look —
// is handed the folders, and nothing is asked or ended. « Non » brings that interface's page
// forward where a launcher answers, and quits. « Oui » runs the carrier's own `self quit` and
// waits for the lock. A lock another start took meanwhile is read again; a lock still held past
// TakeOverWaits is said, and the desktop exits with 1. It answers whether the desktop now holds
// the lock.
func (s *Supervisor) takeLockOver() bool {
	for {
		if settled, holds := s.lookAgain(); settled {
			return holds
		}
		yes, asked := s.ask(s.staying, TakeOverQuestion)
		if !asked {
			return false
		}
		if !yes {
			s.bringForward()
			s.quit(0, nil)
			return false
		}
		if settled, holds := s.lookAgain(); settled {
			return holds
		}
		before := lockPid(s.dir)
		said := s.selfQuit()
		again := false
		for deadline := time.Now().Add(s.options.TakeOverWaits); time.Now().Before(deadline); time.Sleep(100 * time.Millisecond) {
			lock, held, err := instance.TakeLock(s.dir, true)
			if err == nil && !held {
				said()
				return s.holdOrQuit(lock)
			}
			if lockPid(s.dir) != before {
				again = true
				break
			}
		}
		said()
		if again {
			continue
		}
		s.tell(s.staying, fmt.Sprintf("L’interface déjà ouverte ne s’est pas arrêtée en %d s : sepia ne peut pas s’ouvrir ici.", int(s.options.TakeOverWaits/time.Second)))
		s.quit(1, nil)
		return false
	}
}

// lookAgain looks at the lock again: a lock freed is taken and held; a desktop that holds it is
// handed the folders, and this desktop quits. settled says that the look decided, holds whether
// this desktop now holds the lock.
func (s *Supervisor) lookAgain() (settled, holds bool) {
	lock, held, err := instance.TakeLock(s.dir, true)
	if err != nil {
		s.tell(s.staying, "Le verrou de l’interface ne peut pas être pris : "+err.Error())
		s.quit(1, nil)
		return true, false
	}
	if !held {
		return true, s.holdOrQuit(lock)
	}
	if s.handOff() {
		s.quit(0, nil)
		return true, false
	}
	return false, false
}

// holdOrQuit holds a lock taken over, or says why it cannot and quits.
func (s *Supervisor) holdOrQuit(lock *os.File) bool {
	if err := s.hold(lock); err != nil {
		s.tell(s.staying, "L’interface ne peut pas être préparée : "+err.Error())
		s.quit(1, nil)
		return false
	}
	return true
}

// lockPid is the first line of the lock: the pid of the server that holds it, "" when none is
// written or the lock cannot be read.
func lockPid(dir string) string {
	file, err := instance.OpenPrivate(filepath.Join(dir, instance.LockName), os.O_RDONLY)
	if err != nil {
		return ""
	}
	defer file.Close()
	head := make([]byte, 64)
	n, _ := file.Read(head)
	line, _, _ := strings.Cut(string(head[:n]), "\n")
	return line
}

// selfQuit starts the carrier's own `self quit`, with its checks of the command line and the user
// of what it ends, and answers a function that writes what it said on the desktop's error output,
// spelled out and its codes cut, once it has ended or the wait is over.
func (s *Supervisor) selfQuit() func() {
	quitter := exec.Command(s.options.Carrier, "self", "quit")
	quitter.Env = s.options.Environment
	var out bytes.Buffer
	var mu sync.Mutex
	writer := &bounded{buffer: &out, mu: &mu, most: 16 * 1024}
	quitter.Stdout, quitter.Stderr = writer, writer
	if err := quitter.Start(); err != nil {
		return func() { fmt.Fprintf(s.options.Log, "sepia-desktop: self quit ne peut pas être lancé : %v\n", err) }
	}
	go quitter.Wait()
	return func() {
		mu.Lock()
		defer mu.Unlock()
		for _, line := range strings.Split(strings.TrimRight(out.String(), "\n"), "\n") {
			if line != "" {
				fmt.Fprintf(s.options.Log, "sepia-desktop: self quit : %s\n", bridge.Printable(instance.Redacted(line)))
			}
		}
		out.Reset()
	}
}

// bounded keeps at most most bytes of what is written to it.
type bounded struct {
	buffer *bytes.Buffer
	mu     *sync.Mutex
	most   int
}

func (b *bounded) Write(p []byte) (int, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	if room := b.most - b.buffer.Len(); room > 0 {
		b.buffer.Write(p[:min(room, len(p))])
	}
	return len(p), nil
}

// The questions of D2.
const (
	AtWorkQuestion     = "%d session(s) travaillent ou attendent votre réponse : quitter les arrête. Quitter ?"
	UnreadableQuestion = "L’état des sessions n’a pas pu être lu : quitter arrête celles qui tournent. Quitter ?"
)

// MostSnapshot bounds the line of the attention snapshot D2 reads.
const MostSnapshot = 16 << 20

// BeforeClose is D2, for the window's OnBeforeClose: true keeps the window. One decision at a
// time: while one reads or asks, another keeps the window and asks nothing; once the desktop
// quits, the window goes at once. While a server is ready it reads how many sessions work or wait
// for an answer, and asks when one does or when that cannot be read; then everything is let go.
func (s *Supervisor) BeforeClose() bool {
	if s.quitting.Load() {
		return false
	}
	if !s.closing.CompareAndSwap(false, true) {
		return true
	}
	defer s.closing.Store(false)
	s.mu.Lock()
	server := s.server
	s.mu.Unlock()
	if server[0] != "" {
		question := ""
		if atWork, err := ReadAtWork(server[0], server[1], s.options.CloseWaits); err != nil {
			question = UnreadableQuestion
		} else if atWork > 0 {
			question = fmt.Sprintf(AtWorkQuestion, atWork)
		}
		if question != "" {
			yes, asked := s.ask(s.staying, question)
			if !asked {
				return false
			}
			if !yes {
				return true
			}
		}
	}
	s.Shutdown()
	return false
}

// snapshotClient reaches the server the desktop started, and nothing else.
var snapshotClient = &http.Client{Transport: &http.Transport{Proxy: nil, DisableCompression: true}}

// ReadAtWork reads the `atWork` of one attention snapshot straight from the server, with its key:
// within one deadline over the dial, the headers and the first line, the first line alone and
// within MostSnapshot, the answer closed in every outcome so that it holds none of the server's
// attention streams. A count that is missing, or no integer of at least 0, is an error.
func ReadAtWork(origin, key string, waits time.Duration) (int, error) {
	ctx, cancel := context.WithTimeout(context.Background(), waits)
	defer cancel()
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, origin+"/api/attention", strings.NewReader("{}"))
	if err != nil {
		return 0, err
	}
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Origin", origin)
	request.Header.Set("X-Sepia-Key", key)
	answer, err := snapshotClient.Do(request)
	if err != nil {
		return 0, err
	}
	defer answer.Body.Close()
	if answer.StatusCode != http.StatusOK {
		return 0, fmt.Errorf("statut %d", answer.StatusCode)
	}
	line, err := firstLine(bufio.NewReaderSize(answer.Body, 64*1024), MostSnapshot)
	if err != nil {
		return 0, err
	}
	var snapshot struct {
		Type   string          `json:"type"`
		AtWork json.RawMessage `json:"atWork"`
	}
	if err := json.Unmarshal(line, &snapshot); err != nil || snapshot.Type != "snapshot" {
		return 0, errors.New("the first record is no snapshot")
	}
	atWork, err := strconv.Atoi(string(snapshot.AtWork))
	if err != nil || atWork < 0 {
		return 0, errors.New("atWork is no integer of at least 0")
	}
	return atWork, nil
}

// firstLine reads up to the first line end, within most bytes: a line cut, or longer, is an error.
func firstLine(source *bufio.Reader, most int) ([]byte, error) {
	var kept []byte
	for {
		chunk, err := source.ReadSlice('\n')
		if len(kept)+len(chunk) > most {
			return nil, errors.New("the first line passes its bound")
		}
		kept = append(kept, chunk...)
		switch {
		case err == nil:
			return kept, nil
		case errors.Is(err, bufio.ErrBufferFull):
			continue
		case errors.Is(err, io.EOF):
			return nil, errors.New("the first line is cut")
		default:
			return nil, err
		}
	}
}
