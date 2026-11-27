package bridge

import (
	"bytes"
	"testing"
)

// TestTheLoggerWritesNothingAtTrace holds that what Wails writes at trace level, the result of each
// binding the page calls, never reaches the desktop's error output, whatever level a page set.
func TestTheLoggerWritesNothingAtTrace(t *testing.T) {
	var out bytes.Buffer
	logger := NewLogger(&out)
	logger.Trace(`json call result data: {"result":"Vh6zPC3d-one-time-code","callbackid":"main.Desktop.Code-1"}`)
	if out.Len() != 0 {
		t.Fatalf("a trace line is written: %q", out.String())
	}
	logger.Debug("d")
	logger.Print("p")
	if out.String() != "sepia-desktop: debug: d\nsepia-desktop: print: p\n" {
		t.Errorf("the other levels write %q", out.String())
	}
}
