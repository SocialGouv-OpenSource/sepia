//go:build desktop && webkit2_41

package main

// The Go side of the window's gestures (bring.go), called by GTK's main loop: what a native drop or
// paste brought is kept in broughtStore, which the binding Brought gives the page once.

/*
#include <stdlib.h>
*/
import "C"

import (
	"fmt"
	"os"
	"unsafe"

	"sepia/desktop/internal/brought"
)

// broughtStore keeps what the latest native gesture brought to the window.
var broughtStore = brought.New(nil)

//export sepiaDropped
func sepiaDropped(paths **C.char, count C.int) {
	var held []string
	if count > 0 {
		for _, path := range unsafe.Slice(paths, int(count)) {
			held = append(held, C.GoString(path))
		}
	}
	broughtStore.Dropped(held)
}

//export sepiaPasted
func sepiaPasted(data unsafe.Pointer, length C.int) {
	if length < 0 || int(length) > brought.MostBytes {
		broughtStore.Pasted(nil)
		return
	}
	broughtStore.Pasted(C.GoBytes(data, length))
}

//export sepiaGesturesHeard
func sepiaGesturesHeard(webviews C.int) {
	if webviews == 0 {
		fmt.Fprintln(os.Stderr, "sepia-desktop: la fenêtre n'a pas de vue web à écouter : une image déposée ou collée n'y rejoint pas un message")
	}
}
