package instance

import (
	"errors"
	"testing"
)

func TestSandboxAdmissionHasNoImplicitFallback(t *testing.T) {
	if e := SandboxAdmission("", false); e != nil {
		t.Fatal(e)
	}
	for _, value := range []string{"required", "", "auto", "off", " required", "REQUIRED", "private-value"} {
		e := SandboxAdmission(value, true)
		var message *MessageError
		key := "sandbox.selection"
		if value == "required" {
			key = "sandbox.unavailable"
		}
		if !errors.As(e, &message) || message.Key != key {
			t.Fatalf("selection did not refuse with %s", key)
		}
	}
}
