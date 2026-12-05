//go:build linux

package transcriptstore

import (
	"bytes"
	"encoding/binary"
	"errors"
	"io"
	"net"
	"os"
	"sync"
	"time"
)

// Server owns one scoped Unix listener and a single sequential storage writer.
// The listener must be private to this worker and inaccessible to other sessions.
// Closing it drains admitted operations before closing storage authority.
type Server struct {
	mu       sync.Mutex
	listener *net.UnixListener
	active   *net.UnixConn
	store    *Store
	done     chan struct{}
	closed   bool
	result   error
	timeout  time.Duration
	requests int
}

func Serve(store *Store, listener *net.UnixListener, requests int, timeout time.Duration) (*Server, error) {
	if store == nil || listener == nil || requests < 1 || requests > 65536 || timeout < 10*time.Millisecond || timeout > 30*time.Second {
		return nil, ErrUnsafe
	}
	store.mu.Lock()
	valid := store.root != nil && !store.poisoned
	store.mu.Unlock()
	if !valid {
		return nil, ErrClosed
	}
	s := &Server{store: store, listener: listener, done: make(chan struct{}), requests: requests, timeout: timeout}
	go s.loop()
	return s, nil
}
func (s *Server) loop() {
	defer close(s.done)
	for admitted := 0; ; admitted++ {
		conn, err := s.listener.AcceptUnix()
		if err != nil {
			return
		}
		s.mu.Lock()
		if s.closed || admitted >= s.requests {
			s.mu.Unlock()
			conn.Close()
			if admitted >= s.requests {
				s.listener.Close()
				return
			}
			continue
		}
		s.active = conn
		s.mu.Unlock()
		conn.SetDeadline(time.Now().Add(s.timeout))
		code := "OK\n"
		if err := s.request(conn); err != nil {
			code = "REFUSED\n"
			if errors.Is(err, ErrQuota) {
				code = "QUOTA\n"
			}
			if errors.Is(err, ErrRecovery) {
				code = "RECOVERY\n"
			}
		}
		io.WriteString(conn, code)
		conn.Close()
		s.mu.Lock()
		s.active = nil
		s.mu.Unlock()
	}
}
func (s *Server) request(conn io.Reader) error {
	var header [16]byte
	if _, err := io.ReadFull(conn, header[:]); err != nil {
		return ErrUnsafe
	}
	nameSize := int(binary.BigEndian.Uint16(header[6:8]))
	size := binary.BigEndian.Uint64(header[8:])
	if string(header[:4]) != "SPST" || header[4] != 1 || header[5] < 1 || header[5] > 3 || nameSize < 7 || nameSize > 160 || size > uint64(s.store.limits.FileBytes) {
		return ErrUnsafe
	}
	name := make([]byte, nameSize)
	if _, err := io.ReadFull(conn, name); err != nil || !validName(string(name)) {
		return ErrUnsafe
	}
	body := make([]byte, int(size))
	if _, err := io.ReadFull(conn, body); err != nil {
		return ErrUnsafe
	}
	// The client half-closes after exactly one request. Trailing or incomplete
	// input never mutates disk, and no diagnostic includes protocol contents.
	var extra [1]byte
	if n, err := conn.Read(extra[:]); n != 0 || err != io.EOF {
		return ErrUnsafe
	}
	switch header[5] {
	case 1:
		return s.store.Publish(string(name), body, false)
	case 2:
		return s.store.Publish(string(name), body, true)
	default:
		return s.store.Append(string(name), body)
	}
}
func (s *Server) Owns(directory *os.File) bool {
	if s == nil || directory == nil {
		return false
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed {
		return false
	}
	s.store.mu.Lock()
	defer s.store.mu.Unlock()
	if s.store.root == nil || s.store.poisoned {
		return false
	}
	a, err := directory.Stat()
	if err != nil {
		return false
	}
	b, err := s.store.directory.Stat()
	return err == nil && os.SameFile(a, b)
}
func (s *Server) Close() error {
	if s == nil {
		return nil
	}
	s.mu.Lock()
	if !s.closed {
		s.closed = true
		s.listener.Close()
		if s.active != nil {
			s.active.Close()
		}
	}
	s.mu.Unlock()
	<-s.done
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.result == nil {
		s.result = s.store.Close()
	}
	return s.result
}

// Exchange sends one bounded request, half-closes, and accepts only a complete
// fixed acknowledgement. Its caller owns the connection and deadline.
func Exchange(conn *net.UnixConn, operation byte, name string, body []byte) error {
	if conn == nil || operation < 1 || operation > 3 || !validName(name) || len(body) > 256<<20 {
		return ErrUnsafe
	}
	var header [16]byte
	copy(header[:4], "SPST")
	header[4] = 1
	header[5] = operation
	binary.BigEndian.PutUint16(header[6:8], uint16(len(name)))
	binary.BigEndian.PutUint64(header[8:], uint64(len(body)))
	for _, part := range [][]byte{header[:], []byte(name), body} {
		if _, err := io.Copy(conn, bytes.NewReader(part)); err != nil {
			return err
		}
	}
	if err := conn.CloseWrite(); err != nil {
		return err
	}
	response, err := io.ReadAll(io.LimitReader(conn, 10))
	if err != nil {
		return err
	}
	switch string(response) {
	case "OK\n":
		return nil
	case "QUOTA\n":
		return ErrQuota
	case "RECOVERY\n":
		return ErrRecovery
	default:
		return ErrUnsafe
	}
}
