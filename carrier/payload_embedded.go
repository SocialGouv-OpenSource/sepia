//go:build pi_claw_payload

package main

// A binary built with `-tags pi_claw_payload` carries a payload: the manifest, and the
// archive of node, of this package and of the two search programs (`task payload` writes
// both under payload/). Without the tag the carrier is a program that says so: a binary that
// looked like a carrier and held nothing would be worse than no binary.

import (
	"bytes"
	"compress/gzip"
	_ "embed"
	"io"
)

const carriesPayload = true

//go:embed payload/MANIFEST.json
var manifestRaw []byte

//go:embed payload/payload.tar.gz
var payloadArchive []byte

func openPayload() (io.Reader, error) { return gzip.NewReader(bytes.NewReader(payloadArchive)) }
