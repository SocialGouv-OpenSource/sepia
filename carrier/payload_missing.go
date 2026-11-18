//go:build !pi_claw_payload

package main

// The carrier without its payload: the Go tests of this module run on it, and `self version`
// says what it is. Every start refuses, naming the task that makes one.

import (
	"errors"
	"io"
)

const carriesPayload = false

var manifestRaw []byte

func openPayload() (io.Reader, error) {
	return nil, errors.New("this binary was built without a payload")
}
