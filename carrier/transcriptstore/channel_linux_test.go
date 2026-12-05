//go:build linux

package transcriptstore

import (
	"encoding/binary"
	"errors"
	"io"
	"net"
	"os"
	"path/filepath"
	"syscall"
	"testing"
	"time"
)

func serverFixture(t *testing.T, requests int) (*Server, string, string) {
	t.Helper()
	store, root := testStore(t, Limits{Bytes: 32, FileBytes: 16, Files: 2})
	directory, err := os.MkdirTemp("/tmp", "sepia-store-")
	require(t, err)
	t.Cleanup(func() { os.RemoveAll(directory) })
	endpoint := filepath.Join(directory, "socket")
	listener, err := net.ListenUnix("unix", &net.UnixAddr{Name: endpoint, Net: "unix"})
	require(t, err)
	server, err := Serve(store, listener, requests, 200*time.Millisecond)
	require(t, err)
	t.Cleanup(func() { server.Close() })
	return server, endpoint, root
}
func connect(t *testing.T, endpoint string) *net.UnixConn {
	t.Helper()
	conn, err := net.DialUnix("unix", nil, &net.UnixAddr{Name: endpoint, Net: "unix"})
	require(t, err)
	require(t, conn.SetDeadline(time.Now().Add(2*time.Second)))
	t.Cleanup(func() { conn.Close() })
	return conn
}
func packet(op byte, name string, body []byte) []byte {
	b := make([]byte, 16)
	copy(b, "SPST")
	b[4] = 1
	b[5] = op
	binary.BigEndian.PutUint16(b[6:], uint16(len(name)))
	binary.BigEndian.PutUint64(b[8:], uint64(len(body)))
	return append(append(b, []byte(name)...), body...)
}
func TestStoreChannelPersistsBeforeAcknowledgingAndClosesAuthority(t *testing.T) {
	server, endpoint, root := serverFixture(t, 10)
	require(t, Exchange(connect(t, endpoint), 1, "one.jsonl", []byte("first\n")))
	require(t, Exchange(connect(t, endpoint), 3, "one.jsonl", []byte("last\n")))
	if contents(t, root, "one.jsonl") != "first\nlast\n" {
		t.Fatal("ack preceded publication")
	}
	if err := Exchange(connect(t, endpoint), 3, "one.jsonl", []byte("too large\n")); !errors.Is(err, ErrQuota) {
		t.Fatal("quota not relayed", err)
	}
	require(t, Exchange(connect(t, endpoint), 2, "one.jsonl", []byte("new\n")))
	dir, err := os.Open(root)
	require(t, err)
	defer dir.Close()
	if !server.Owns(dir) {
		t.Fatal("lost storage identity")
	}
	other, err := os.Open(t.TempDir())
	require(t, err)
	defer other.Close()
	if server.Owns(other) {
		t.Fatal("foreign directory admitted")
	}
	require(t, server.Close())
	require(t, server.Close())
	if server.Owns(dir) {
		t.Fatal("closed authority reusable")
	}
	if err := Exchange(connectAfterClose(t, endpoint), 1, "new.jsonl", nil); err == nil {
		t.Fatal("closed server wrote")
	}
}
func connectAfterClose(t *testing.T, endpoint string) *net.UnixConn {
	t.Helper()
	conn, err := net.DialUnix("unix", nil, &net.UnixAddr{Name: endpoint, Net: "unix"})
	if err == nil {
		conn.Close()
		t.Fatal("closed listener accepted connection")
	}
	return nil
}
func TestStoreChannelRejectsMalformedRequestsBeforeAnyMutation(t *testing.T) {
	for _, kind := range []string{"magic", "version", "operation", "name-length", "body-length", "path", "trailing", "truncated", "no-eof"} {
		t.Run(kind, func(t *testing.T) {
			server, endpoint, root := serverFixture(t, 2)
			b := packet(1, "one.jsonl", []byte("body"))
			switch kind {
			case "magic":
				b[0] = 'X'
			case "version":
				b[4] = 2
			case "operation":
				require(t, server.store.Publish("one.jsonl", []byte("old\n"), false))
				b[5] = 4
			case "name-length":
				binary.BigEndian.PutUint16(b[6:], 161)
			case "body-length":
				binary.BigEndian.PutUint64(b[8:], 17)
			case "path":
				b = packet(1, "../a.jsonl", nil)
			case "trailing":
				b = append(b, 'x')
			case "truncated":
				b = b[:len(b)-1]
			}
			conn := connect(t, endpoint)
			_, err := conn.Write(b)
			require(t, err)
			if kind != "no-eof" {
				require(t, conn.CloseWrite())
			}
			response, err := io.ReadAll(io.LimitReader(conn, 32))
			if err != nil && !errors.Is(err, syscall.ECONNRESET) {
				t.Fatal(err)
			}
			if string(response) == "OK\n" {
				t.Fatal("malformed request acknowledged")
			}
			entries, err := os.ReadDir(root)
			require(t, err)
			if kind == "operation" {
				if contents(t, root, "one.jsonl") != "old\n" {
					t.Fatal("malformed operation wrote")
				}
			} else if len(entries) != 0 {
				t.Fatal("malformed input wrote files")
			}
		})
	}
}
func TestStoreChannelBudgetCountsInvalidConnectionsAndDrainsActive(t *testing.T) {
	server, endpoint, root := serverFixture(t, 1)
	first := connect(t, endpoint)
	first.CloseWrite()
	io.ReadAll(first)
	first.Close()
	next := connect(t, endpoint)
	err := Exchange(next, 1, "one.jsonl", []byte("not written"))
	if err == nil {
		t.Fatal("connection budget ignored")
	}
	require(t, server.Close())
	entries, e := os.ReadDir(root)
	require(t, e)
	if len(entries) != 0 {
		t.Fatal("exhausted scope wrote")
	}
	server, endpoint, _ = serverFixture(t, 10)
	active := connect(t, endpoint)
	_, e = active.Write([]byte("SP"))
	require(t, e)
	// Close is allowed before Accept: either path must revoke the request.
	require(t, server.Close())
	if e := server.store.Publish("one.jsonl", nil, false); !errors.Is(e, ErrClosed) {
		t.Fatal("store survived server", e)
	}
}
func TestStoreChannelPropagatesUncertainPersistence(t *testing.T) {
	server, endpoint, _ := serverFixture(t, 3)
	server.store.syncFile = func(*os.File) error { return io.ErrUnexpectedEOF }
	if err := Exchange(connect(t, endpoint), 1, "one.jsonl", []byte("x")); !errors.Is(err, ErrRecovery) {
		t.Fatal("uncertainty hidden", err)
	}
	if err := server.Close(); !errors.Is(err, ErrRecovery) {
		t.Fatal("dirty storage closed cleanly", err)
	}
}

type headerOnly struct {
	body  []byte
	reads int
}

func (r *headerOnly) Read(p []byte) (int, error) {
	r.reads++
	if len(r.body) == 0 {
		return 0, io.ErrUnexpectedEOF
	}
	n := copy(p, r.body)
	r.body = r.body[n:]
	return n, nil
}
func TestStoreChannelBoundsBeforeReadingPayload(t *testing.T) {
	server, _, _ := serverFixture(t, 1)
	header := packet(1, "one.jsonl", nil)[:16]
	binary.BigEndian.PutUint64(header[8:], 17)
	reader := &headerOnly{body: header}
	if err := server.request(reader); !errors.Is(err, ErrUnsafe) {
		t.Fatal("oversized request admitted", err)
	}
	if reader.reads != 1 {
		t.Fatal("read beyond oversized declaration", reader.reads)
	}
}
