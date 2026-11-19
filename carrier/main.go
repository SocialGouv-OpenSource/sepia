// pi-claw: one static file that holds node, pi and the pi-claw package, puts them once in a
// read-only store named by its content, checks the store at every start and hands over to
// node on pi.
//
// Its own words, as the first words of its command line:
//
//	--pi=embedded      the node and the pi of the payload (the default)
//	--pi=system        the first pi of the PATH, once it is seen to be the pi the gate certified
//	--pi=system-untested   the same, of any version, saying what is not held
//	--                 the end of its own words: everything after is pi's
//	self …             its own commands: verify, path, version, gc
//
// Everything else is pi's, unchanged.
package main

import (
	"errors"
	"fmt"
	"io"
	"os"
	"strings"
	"time"
)

// carrierVersion is the version of this program; a build may set it with -ldflags.
var carrierVersion = "dev"

func main() {
	chosen, err := parseArguments(os.Args[1:])
	if err != nil {
		stop(2, err.Error())
	}
	if chosen.Own {
		os.Exit(self(chosen.Rest))
	}
	if !carriesPayload {
		stop(70, "this binary was built without a payload: `task payload` makes one, and `task standalone` puts it in")
	}
	manifest, err := parseManifest(manifestRaw)
	if err != nil {
		stop(70, "this binary's own manifest is not valid: "+err.Error())
	}
	data, err := dataRoot()
	if err != nil {
		stop(78, err.Error())
	}
	store, hold, err := prepare(manifest, manifestRaw, openPayload, data, time.Now())
	if err != nil {
		end(err)
	}
	for _, warning := range startDefaults(data, os.Environ(), store) {
		fmt.Fprintln(os.Stderr, "pi-claw: "+warning)
	}
	if err := run(chosen, data, store, manifest, hold); err != nil {
		stop(126, "pi could not be started: "+err.Error())
	}
}

// prepare is what a start does before pi: the folder of stores opened, the extractions of dead
// starts removed, the lock of the store taken, and the store extracted if it is not there and
// verified. It answers the store and the lock, held.
func prepare(m *Manifest, raw []byte, payload func() (io.Reader, error), data string, now time.Time) (string, *storeHold, error) {
	stores, err := openStores(data, true)
	if err != nil {
		return "", nil, err
	}
	defer stores.Close()
	cleanCut(stores, now)
	hold, err := holdStore(stores.Name(), m.id)
	if err != nil {
		return "", nil, failed(78, err.Error())
	}
	store, err := ensureStore(m, raw, payload, data, stores)
	if err != nil {
		hold.release()
		return "", nil, err
	}
	return store, hold, nil
}

// ensureStore extracts the store if it is not there, verifies it, and returns its folder. A
// store that does not hold is refused, with what is wrong: nothing is repaired, and `self gc`
// removes it. A store that cannot be looked at is no store that does not hold: the data root
// cannot be used.
func ensureStore(m *Manifest, raw []byte, payload func() (io.Reader, error), data string, stores *os.Root) (string, error) {
	store := storeDir(data, m.id)
	_, err := stores.Lstat(m.id)
	switch {
	case errors.Is(err, os.ErrNotExist):
		archive, err := payload()
		if err != nil {
			return "", failed(70, "the embedded payload cannot be opened: "+err.Error())
		}
		err = extract(m, raw, archive, stores)
		switch {
		case errors.Is(err, errLostRace):
			// Another start put the same store there first, whole.
		case err != nil:
			return "", failed(74, "the store could not be extracted: "+err.Error())
		}
	case err != nil:
		return "", unusable(data, err)
	}
	if problems := verifyStore(store, m, raw); len(problems) > 0 {
		return "", refusal(store, problems)
	}
	return store, nil
}

// refusal says what of the store is not as this binary made it, and starts nothing.
func refusal(store string, problems []problem) error {
	var said strings.Builder
	fmt.Fprintf(&said, "the store %s is not as this binary made it; pi is not started.\n", store)
	said.WriteString("  `pi-claw self gc` removes it, and the next start extracts it again.")
	for i, p := range problems {
		if i == 20 {
			fmt.Fprintf(&said, "\n  … and %d more", len(problems)-20)
			break
		}
		said.WriteString("\n  " + p.String())
	}
	return failed(65, said.String())
}

// end stops with the status a failure carries.
func end(err error) {
	var ending *exitError
	if errors.As(err, &ending) {
		stop(ending.code, ending.message)
	}
	stop(70, err.Error())
}

func self(words []string) int {
	if len(words) == 0 {
		return say("pi-claw self: verify, path, version or gc")
	}
	switch words[0] {
	case "version":
		fmt.Printf("pi-claw carrier %s\n", carrierVersion)
		if !carriesPayload {
			fmt.Println("payload: none (built without -tags pi_claw_payload)")
			return 0
		}
		manifest, err := parseManifest(manifestRaw)
		if err != nil {
			return say("the manifest of this binary is not valid: " + err.Error())
		}
		fmt.Printf("payload %s (%d entries)\n", manifest.id, len(manifest.Entries))
		for _, key := range []string{"pi", "node", "package", "rg", "fd"} {
			if value, there := manifest.Carries[key]; there {
				fmt.Printf("%s %s\n", key, value)
			}
		}
		return 0
	case "path":
		manifest, data, ok := payloadAndData()
		if !ok {
			return 70
		}
		store := storeDir(data, manifest.id)
		state, err := extractedOrNot(data, store)
		if err != nil {
			return say(err.Error())
		}
		fmt.Println(store)
		fmt.Fprintln(os.Stderr, state)
		return 0
	case "verify":
		manifest, data, ok := payloadAndData()
		if !ok {
			return 70
		}
		store := storeDir(data, manifest.id)
		problems := verifyStore(store, manifest, manifestRaw)
		if len(problems) > 0 {
			fmt.Printf("%s does not hold:\n", store)
			for i, p := range problems {
				if i == 20 {
					fmt.Printf("  … and %d more\n", len(problems)-20)
					break
				}
				fmt.Println("  " + p.String())
			}
			return 1
		}
		fmt.Printf("%s holds (%d entries)\n", store, len(manifest.Entries))
		return 0
	case "gc":
		data, err := dataRoot()
		if err != nil {
			return say(err.Error())
		}
		done, err := gc(data)
		if err != nil {
			return say("nothing was removed: " + err.Error())
		}
		for _, path := range done.removed {
			fmt.Println(path)
		}
		fmt.Fprintf(os.Stderr, "%d removed\n", len(done.removed))
		for _, left := range done.kept {
			fmt.Fprintf(os.Stderr, "pi-claw: %s is not removed: %s\n", left.path, left.why)
		}
		if len(done.kept) > 0 {
			return 1
		}
		return 0
	}
	return say(fmt.Sprintf("pi-claw self: %q is not known: verify, path, version or gc", words[0]))
}

func payloadAndData() (*Manifest, string, bool) {
	if !carriesPayload {
		say("this binary was built without a payload")
		return nil, "", false
	}
	manifest, err := parseManifest(manifestRaw)
	if err != nil {
		say("the manifest of this binary is not valid: " + err.Error())
		return nil, "", false
	}
	data, err := dataRoot()
	if err != nil {
		say(err.Error())
		return nil, "", false
	}
	return manifest, data, true
}

// extractedOrNot says whether the store is there yet. A store that cannot be looked at is
// neither: the data root cannot be used.
func extractedOrNot(data, store string) (string, error) {
	_, err := os.Lstat(store)
	switch {
	case err == nil:
		return "extracted", nil
	case errors.Is(err, os.ErrNotExist):
		return "not extracted yet", nil
	}
	return "", unusable(data, err)
}

// say writes one line of what cannot be done, and answers the status of a word that was not
// understood or could not be done.
func say(message string) int {
	fmt.Fprintln(os.Stderr, "pi-claw: "+message)
	return 2
}

func stop(code int, message string) {
	fmt.Fprintln(os.Stderr, "pi-claw: "+message)
	os.Exit(code)
}
