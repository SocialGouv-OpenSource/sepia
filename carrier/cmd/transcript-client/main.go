//go:build linux

// transcript-client is the synchronous, credential-free worker storage transport.
package main

import (
	"fmt"
	"io"
	"net"
	"os"
	"sepia/carrier/transcriptstore"
	"time"
)

func run() error {
	if len(os.Args) != 3 {
		return transcriptstore.ErrUnsafe
	}
	operations := map[string]byte{"create": 1, "replace": 2, "append": 3}
	operation := operations[os.Args[1]]
	if operation == 0 {
		return transcriptstore.ErrUnsafe
	}
	body, err := io.ReadAll(io.LimitReader(os.Stdin, (256<<20)+1))
	if err != nil || len(body) > 256<<20 {
		return transcriptstore.ErrUnsafe
	}
	conn, err := net.DialTimeout("unix", "/run/session.sock", 5*time.Second)
	if err != nil {
		return err
	}
	defer conn.Close()
	socket, ok := conn.(*net.UnixConn)
	if !ok {
		return transcriptstore.ErrUnsafe
	}
	if err = socket.SetDeadline(time.Now().Add(30 * time.Second)); err != nil {
		return err
	}
	return transcriptstore.Exchange(socket, operation, os.Args[2], body)
}
func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, "SEPIA_SESSION_STORAGE_REFUSED")
		os.Exit(1)
	}
}
