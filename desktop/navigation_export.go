//go:build desktop && webkit2_41

package main

// The Go side of the navigation policy (navigation.go), called by GTK's main loop: the decision is
// window.MayNavigate's, and what is said goes to the desktop's error output.

import "C"

import (
	"fmt"
	"os"
	"sepia/carrier/instance"

	"sepia/desktop/internal/bridge"
	"sepia/desktop/internal/window"
)

//export sepiaMayNavigate
func sepiaMayNavigate(address *C.char) C.int {
	if window.MayNavigate(C.GoString(address)) {
		return 1
	}
	return 0
}

//export sepiaNavigationRefused
func sepiaNavigationRefused(address *C.char) {
	fmt.Fprintln(os.Stderr, instance.ProcessText("desktop.navigationRefused", map[string]any{"address": bridge.Printable(window.NavigationTarget(C.GoString(address)))}))
}

//export sepiaNavigationGuarded
func sepiaNavigationGuarded(webviews C.int) {
	if webviews == 0 {
		fmt.Fprintln(os.Stderr, instance.ProcessText("desktop.navigationMissing", nil))
	}
}
