package instance

// What the server prints, as the supervisors read it: the shape of an address, and the code of
// one cut wherever it stands.

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// aCode is a code as secret() of gui/server.ts makes it: 32 bytes in base64url, 43 characters.
const aCode = "Ab12Cd34Ef56Gh78Ij90Kl12Mn34Op56Qr78St01Uv2"

// TestRedactedCutsEveryCode: a code is cut wherever it stands in a line, not only behind `/#`.
func TestRedactedCutsEveryCode(t *testing.T) {
	for _, line := range []string{
		"http://127.0.0.1:41111/#" + aCode,
		"xdg-open: no method available for opening 'http://127.0.0.1:41111/#" + aCode + "'",
		"une page a demandé #" + aCode + " ici",
		"code=127.0.0.1:41111#" + aCode + "-tail",
	} {
		if got := Redacted(line); strings.Contains(got, aCode[:20]) {
			t.Fatalf("the code stays in %q", got)
		}
	}
	if got := Redacted("une ligne sans adresse"); got != "une ligne sans adresse" {
		t.Fatalf("a line without a code is changed: %q", got)
	}
}

// TestTheAddressOfTheServerIsTheOneTheLauncherOpens: the shape of an address is the one the
// server prints — its origin and its fragment are held against the source of the server —
// and nothing else of what it writes is taken for one.
func TestTheAddressOfTheServerIsTheOneTheLauncherOpens(t *testing.T) {
	source, err := os.ReadFile(filepath.Join("..", "..", "gui", "server.ts"))
	if err != nil {
		t.Fatal(err)
	}
	for _, written := range []string{
		"origin = `http://127.0.0.1:${address.port}`",
		"`${origin}/#${code}`",
	} {
		if !strings.Contains(string(source), written) {
			t.Fatalf("the server does not write %q any more: the launcher would not read its addresses", written)
		}
	}
	// The code of an address is what secret() makes of it: the encoding it names must stay
	// inside what the regex of the launcher reads, or no address would ever be known and the
	// launcher would end a perfectly healthy server after its minute.
	made := ""
	for _, line := range strings.Split(string(source), "\n") {
		if strings.Contains(line, "function secret()") {
			made = line
		}
	}
	if made == "" {
		t.Fatalf("the server does not make its secrets with a function secret() any more: the launcher would not know what an address is made of")
	}
	if !strings.Contains(made, "base64url") {
		t.Fatalf("the secret of the server is not made of base64url any more (%q): the regex of the launcher does not read it", strings.TrimSpace(made))
	}
	address := "http://127.0.0.1:41111/#Ab12Cd34Ef56Gh78Ij90Kl12Mn34Op56Qr78St01"
	if !SepiaAddress.MatchString(address) {
		t.Fatalf("%q is not an address of the launcher", address)
	}
	for _, other := range []string{
		"Cette adresse a servi. Pour une autre page, ou une page rechargée, qui perd sa clé :",
		"Ouvrez cette adresse privée dans votre navigateur ; elle ne sert qu'une fois :",
		"http://127.0.0.1:41111/",
		"http://other.host:41111/#Ab12Cd34Ef56Gh78Ij90Kl12Mn34Op56Qr78St01",
	} {
		if SepiaAddress.MatchString(other) {
			t.Fatalf("%q is taken for an address", other)
		}
	}
}
