// Test-only adapter: hold a transcript lease until the namespace launcher exits.
// This is not the product lifecycle owner (no restart/recovery or crash fencing).
package main

import (
	"fmt"
	"os"
	"os/exec"
	"sepia/carrier/sessiond"
)

func run() error {
	if len(os.Args) < 5 {
		return fmt.Errorf("vault, identity and launcher arguments required")
	}
	lease, err := sessiond.OpenTranscript(os.Args[1], os.Args[2])
	if err != nil {
		return err
	}
	defer lease.Close()
	data, err := lease.Data()
	if err != nil {
		return err
	}
	defer data.Close()
	args := os.Args[4:]
	at := -1
	for i, arg := range args {
		if arg == "--" {
			at = i
			break
		}
	}
	if at < 0 {
		return fmt.Errorf("missing command separator")
	}
	mounted := append([]string{}, args[:at]...)
	mounted = append(mounted, "--bind-fd", "3", sessiond.GuestDirectory)
	mounted = append(mounted, args[at:]...)
	command := exec.Command(os.Args[3], mounted...)
	command.ExtraFiles = []*os.File{data}
	command.Stdin = os.Stdin
	command.Stdout = os.Stdout
	command.Stderr = os.Stderr
	return command.Run()
}
func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
