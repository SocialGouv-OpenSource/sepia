package main

import (
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"syscall"
)

// guiCommand leaves the outer grammar unchanged: only self gui belongs to this path.
func guiCommand(chosen Selection) bool {
	return chosen.Own && len(chosen.Rest) > 0 && chosen.Rest[0] == "gui"
}

// guiPort validates before the payload, data root or defaults are touched.
func guiPort(chosen Selection) (string, error) {
	if chosen.selectsSystem() {
		return "", fmt.Errorf("self gui exige --pi=embedded ; le mode --pi=%s est refusé", chosen.Mode)
	}
	words := chosen.Rest
	if len(words) == 1 {
		return "0", nil
	}
	usage := fmt.Errorf("usage : pi-claw self gui [--port N], avec N entre 0 et 65535")
	if len(words) != 3 || words[1] != "--port" || words[2] == "" {
		return "", usage
	}
	for _, char := range words[2] {
		if char < '0' || char > '9' {
			return "", usage
		}
	}
	port, err := strconv.ParseUint(words[2], 10, 16)
	if err != nil {
		return "", usage
	}
	return strconv.FormatUint(port, 10), nil
}

// runGui becomes the store's Node. The directory hold belongs to this process across exec;
// every later thread re-enters the carrier and takes an independent hold.
func runGui(chosen Selection, data, store string, hold *storeHold) error {
	port, err := guiPort(chosen)
	if err != nil {
		return err
	}
	launcher, err := os.Executable()
	if err != nil {
		return err
	}
	launcher, err = filepath.EvalSymlinks(launcher)
	if err != nil {
		return err
	}
	program := storeNode(store)
	argv := []string{program, filepath.Join(storePackage(store), "gui", "server.ts"), "--launcher", launcher, "--package-root", storePackage(store), "--port", port}
	if err := hold.keepAcrossExec(); err != nil {
		return err
	}
	return syscall.Exec(program, argv, environment(data, store, os.Environ()))
}
