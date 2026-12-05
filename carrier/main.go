// sepia: one static file that holds node, pi and the sepia package, puts them once in a
// read-only store named by its content, checks the store at every start and hands over to
// node on pi.
//
// Its own words, as the first words of its command line:
//
//	--pi=embedded      the node and the pi of the payload (the default)
//	--pi=system        the first pi of the PATH, once it is seen to be the pi the gate certified
//	--pi=system-untested   the same, of any version, saying what is not held
//	--                 the end of its own words: everything after is pi's
//	self …             its own commands: verify, path, version, gc, gui, launch, quit
//
// Everything else is pi's, unchanged.
package main

import (
	"errors"
	"fmt"
	"io"
	"os"
	"runtime"
	"strings"
	"time"

	"sepia/carrier/instance"
)

// init keeps the main goroutine on the main thread, so that the exec into node leaves from the
// thread the process started on. The kernel gives every new thread a parent-death signal of 0,
// and an exec from another thread makes that thread the leader with it: a starter that asked
// for a signal at its own death (the desktop does) would lose it, and the server and its pi
// would outlive it. A caller that set no such signal sees nothing change.
func init() { runtime.LockOSThread() }

// carrierVersion is the version of this program; a build may set it with -ldflags.
var carrierVersion = "dev"

// ownCommands are the carrier's own commands, the words `self` takes: what the carrier says it
// knows is this list, and the package comment names it.
var ownCommands = []string{"verify", "path", "version", "gc", "gui", "launch", "quit"}

// ownCommandList is the list as a sentence says it: "verify, path, version, gc or gui".
func ownCommandList() string {
	return strings.Join(ownCommands[:len(ownCommands)-1], ", ") + instance.ProcessText("carrier.commandOr", nil) + ownCommands[len(ownCommands)-1]
}

// whatStarts names what a command line of the carrier starts, as a refusal before the start says
// it: the local interface for `self gui`, pi for anything else.
func whatStarts(chosen Selection) string {
	if guiCommand(chosen) {
		return instance.ProcessText("carrier.localInterface", nil)
	}
	return "pi"
}

func main() {
	if os.Getenv("SEPIA_SANDBOX") == "required" && strictAvailable {
		os.Exit(strictLaunch(os.Args[1:]))
	}
	if err := instance.SandboxAdmission(os.LookupEnv("SEPIA_SANDBOX")); err != nil {
		stop(78, err.Error())
	}
	chosen, err := parseArguments(os.Args[1:])
	if err != nil {
		stop(2, err.Error())
	}
	var gui *guiHold
	if guiCommand(chosen) {
		if _, err := guiPort(chosen); err != nil {
			stop(2, err.Error())
		}
		// One interface per agent directory: a second start under the same folder of locks is
		// refused before the store is touched (gui.go).
		data, err := instance.DataRoot()
		if err != nil {
			stop(78, err.Error())
		}
		if gui, err = holdGui(data); err != nil {
			end(err)
		}
	} else if chosen.Own {
		os.Exit(self(chosen.Rest))
	}
	if !carriesPayload {
		stop(70, instance.ProcessText("carrier.noPayloadBuild", nil))
	}
	manifest, err := parseManifest(manifestRaw)
	if err != nil {
		stop(70, instance.ProcessText("carrier.ownManifestInvalid", map[string]any{"value1": err}))
	}
	data, err := instance.DataRoot()
	if err != nil {
		stop(78, err.Error())
	}
	store, hold, err := prepare(manifest, manifestRaw, openPayload, data, time.Now(), whatStarts(chosen))
	if err != nil {
		end(err)
	}
	for _, warning := range startDefaults(data, os.Environ(), store) {
		fmt.Fprintln(os.Stderr, "sepia: "+warning.Error())
	}
	if err := run(chosen, data, store, manifest, hold, gui); err != nil {
		if guiCommand(chosen) {
			stop(126, instance.ProcessText("carrier.interfaceCannotStart", map[string]any{"value1": err}))
		}
		stop(126, instance.ProcessText("carrier.piCannotStart", map[string]any{"value1": err}))
	}
}

// prepare is what a start does before pi: the folder of stores opened, the extractions of dead
// starts removed, the store extracted if it is not there and locked, then verified. It answers
// the store and the lock, held. A store that does not hold is refused, with what is wrong:
// nothing is repaired, and `self gc` removes it. `starts` is what the start starts (`whatStarts`),
// as a refusal names what is not started.
func prepare(m *Manifest, raw []byte, payload func() (io.Reader, error), data string, now time.Time, starts string) (string, *storeHold, error) {
	stores, err := openStores(data, true)
	if err != nil {
		return "", nil, err
	}
	defer stores.Close()
	cleanCut(stores, now)
	hold, err := holdStore(m, raw, payload, data, stores, starts)
	if err != nil {
		return "", nil, err
	}
	store := storeDir(data, m.id)
	if problems := verifyStore(store, m, raw); len(problems) > 0 {
		hold.release()
		return "", nil, refusal(store, problems, starts)
	}
	return store, hold, nil
}

// refusal says what of the store is not as this binary made it, and starts nothing.
func refusal(store string, problems []problem, starts string) error {
	var said error = storeError("join", instance.Error("carrier.storeInvalid", map[string]any{"value1": store, "value2": startDescription(starts)}), instance.Error("carrier.removeStore", nil))
	for i, p := range problems {
		if i == 20 {
			// Bound the displayed details, not the structured causes available to callers.
			causes := []error{said}
			for _, hidden := range problems[i:] {
				causes = append(causes, hidden.what)
			}
			said = storeCause("join", errors.Join(causes...), said, instance.Error("carrier.moreProblems", map[string]any{"value1": len(problems) - 20}))
			break
		}
		said = storeCause("join", errors.Join(said, p.what), said, storeError("problemLine", p.message()))
	}
	return failed(65, said)
}

// end stops with the status a failure carries.
func end(err error) {
	var ending *exitError
	if errors.As(err, &ending) {
		stop(ending.code, ending.Error())
	}
	stop(70, err.Error())
}

func self(words []string) int {
	if len(words) == 0 {
		return say("sepia self: " + ownCommandList())
	}
	switch words[0] {
	case "version":
		fmt.Printf("sepia carrier %s\n", carrierVersion)
		if !carriesPayload {
			fmt.Println(instance.ProcessText("carrier.payloadNone", nil))
			return 0
		}
		manifest, err := parseManifest(manifestRaw)
		if err != nil {
			return say(instance.ProcessText("carrier.manifestInvalid", map[string]any{"value1": err}))
		}
		fmt.Print(instance.ProcessText("carrier.payloadEntries", map[string]any{"value1": manifest.id, "value2": len(manifest.Entries)}))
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
		return verifySelf(store, manifest, manifestRaw)
	case "gc":
		data, err := instance.DataRoot()
		if err != nil {
			return say(err.Error())
		}
		done, err := gc(data)
		if err != nil {
			return say(instance.ProcessText("carrier.nothingRemoved", map[string]any{"value1": err}))
		}
		for _, path := range done.removed {
			fmt.Println(path)
		}
		fmt.Fprint(os.Stderr, instance.ProcessText("carrier.removedCount", map[string]any{"value1": len(done.removed)}))
		for _, left := range done.kept {
			fmt.Fprint(os.Stderr, instance.ProcessText("carrier.notRemoved", map[string]any{"value1": left.path, "value2": left.why}))
		}
		if len(done.kept) > 0 {
			return 1
		}
		return 0
	case "launch":
		if len(words) > 1 {
			return say(instance.ProcessText("carrier.launchUsage", nil))
		}
		return launch()
	case "quit":
		if len(words) > 1 {
			return say(instance.ProcessText("carrier.quitUsage", nil))
		}
		return quit()
	}
	return say(instance.ProcessText("carrier.unknownCommand", map[string]any{"value1": fmt.Sprintf("%q", words[0]), "value2": ownCommandList()}))
}

// verifySelf is the stdout/status contract of self verify, also exercised with a tiny payload.
func verifySelf(store string, manifest *Manifest, raw []byte) int {
	problems := verifyStore(store, manifest, raw)
	if len(problems) > 0 {
		fmt.Print(instance.ProcessText("carrier.storeDoesNotHold", map[string]any{"value1": store}))
		for i, p := range problems {
			if i == 20 {
				fmt.Print(instance.ProcessText("carrier.moreLines", map[string]any{"value1": len(problems) - 20}))
				break
			}
			fmt.Println("  " + p.String())
		}
		return 1
	}
	fmt.Print(instance.ProcessText("carrier.storeHolds", map[string]any{"value1": store, "value2": len(manifest.Entries)}))
	return 0
}

func payloadAndData() (*Manifest, string, bool) {
	if !carriesPayload {
		say(instance.ProcessText("carrier.noPayload", nil))
		return nil, "", false
	}
	manifest, err := parseManifest(manifestRaw)
	if err != nil {
		say(instance.ProcessText("carrier.manifestInvalid", map[string]any{"value1": err}))
		return nil, "", false
	}
	data, err := instance.DataRoot()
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
		return instance.ProcessText("carrier.extracted", nil), nil
	case errors.Is(err, os.ErrNotExist):
		return instance.ProcessText("carrier.notExtracted", nil), nil
	}
	return "", unusable(data, err)
}

// say writes one line of what cannot be done, and answers the status of a word that was not
// understood or could not be done.
func say(message string) int {
	fmt.Fprintln(os.Stderr, "sepia: "+message)
	return 2
}

func stop(code int, message string) {
	fmt.Fprintln(os.Stderr, "sepia: "+message)
	os.Exit(code)
}
