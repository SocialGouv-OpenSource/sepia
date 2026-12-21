// The engine starts no worker until this guard has put the whole process tree
// under OS control. EOF (including the engine being killed) closes the scope.
package main

import (
	"io"
	"os"
)

func main() {
	if len(os.Args) != 1 || os.Getppid() <= 1 {
		os.Exit(1)
	}
	input, err := os.Stdin.Stat()
	if err != nil || input.Mode()&(os.ModeNamedPipe|os.ModeSocket) == 0 {
		os.Exit(1)
	}
	// Only arm after a private pipe handshake, never from a terminal.
	var hello [1]byte
	if _, err := io.ReadFull(os.Stdin, hello[:]); err != nil || hello[0] != 1 {
		os.Exit(1)
	}
	end, err := arm()
	if err != nil {
		os.Exit(1)
	}
	defer end()
	if _, err := os.Stdout.Write([]byte{1}); err == nil {
		_, _ = io.Copy(io.Discard, os.Stdin)
	}
}
