//go:build linux && amd64

package main

import (
	"os"
	"sepia/carrier/bootstrap"
)

func main() { os.Exit(bootstrap.Init()) }
