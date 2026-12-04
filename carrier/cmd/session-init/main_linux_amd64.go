//go:build linux && amd64

// Internal lifecycle init. Not a general user-facing launcher.
//
package main

import (
	"os"
	"sepia/carrier/sessiond"
)

func main() { os.Exit(sessiond.Init(os.Args[1:])) }
