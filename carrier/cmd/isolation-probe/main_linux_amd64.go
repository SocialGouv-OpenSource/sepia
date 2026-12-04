//go:build linux && amd64

// A static, trusted diagnostic fixture; never a launcher for worker code.
package main

import (
	"encoding/json"
	"os"
	"sepia/carrier/isolation"
)

func main() {
	if len(os.Args) == 2 && os.Args[1] == "--nested-user-probe" {
		return
	}
	facts, err := isolation.Observe()
	if err != nil {
		os.Exit(78)
	}
	if json.NewEncoder(os.Stdout).Encode(facts) != nil {
		os.Exit(74)
	}
}
