package window

import (
	"strings"
	"testing"
)

func TestNativeRefusalsFollowTheChoiceWithoutChangingTheSystem(t *testing.T) {
	t.Setenv("LC_ALL", "C.UTF-8")
	language := "fr"
	b := &Bindings{Spoken: func() string { return language }}
	for _, row := range []struct{ language, fragment string }{{"fr", "Adresse refusée"}, {"en", "Address refused"}, {"fr", "Adresse refusée"}} {
		language = row.language
		if err := b.OpenExternal("javascript:alert(1)"); err == nil || !strings.Contains(err.Error(), row.fragment) {
			t.Fatalf("%s: %v", language, err)
		}
	}
}
