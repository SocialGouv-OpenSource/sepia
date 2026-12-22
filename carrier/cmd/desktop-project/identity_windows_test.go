package main

import "testing"

func TestWindowsComponent(t *testing.T) {
	for _, name := range []string{"con.txt", "file:stream", "file.", "name ", "LPT1", "Com0", "LpT² .txt", "CONOUT$.dat"} {
		if validName(name) {
			t.Fatal("ambiguous component", name)
		}
	}
	for _, name := range []string{".sepia-writer.lock", "texte été.txt", "context.md"} {
		if !validName(name) {
			t.Fatal("ordinary component refused", name)
		}
	}
}
