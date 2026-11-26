package main

// The comfort files of the binary's own agent directory: pi's settings and its key bindings,
// as the package ships them, written once where the agent directory has none. They carry no
// rule and no instruction — the binary writes nothing that carries security into a folder pi
// and the user write too — so nothing is merged and nothing is replaced: a file the user has,
// changed or emptied, is theirs, and a file that cannot be written is said and the start goes
// on.
//
// An agent directory the caller names (PI_CODING_AGENT_DIR) is the caller's to set up: nothing
// is written there.

import (
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"

	"sepia/carrier/instance"
)

// comfortFiles are the files written, by their name in the agent directory and in the
// package's `config` folder.
var comfortFiles = []string{"settings.json", "keybindings.json"}

// startDefaults writes the comfort files a start owes the agent directory it hands pi, when it
// is the binary's own, and answers what could not be done.
func startDefaults(data string, from []string, store string) []string {
	agent, own := instance.OwnAgentDirectory(data, from)
	if !own {
		return nil
	}
	return comfortDefaults(agent, store)
}

// comfortDefaults writes each comfort file the agent directory lacks, from the store, and
// answers what could not be done.
func comfortDefaults(agent, store string) []string {
	if err := os.Mkdir(agent, 0o700); err != nil && !errors.Is(err, fs.ErrExist) {
		return []string{fmt.Sprintf("the agent directory %s cannot be made, and the default settings are not written there: %v", agent, err)}
	}
	var warnings []string
	for _, name := range comfortFiles {
		if err := createOnce(filepath.Join(agent, name), filepath.Join(storePackage(store), "config", name)); err != nil {
			warnings = append(warnings, fmt.Sprintf("%s is not written from the package's defaults: %v", filepath.Join(agent, name), err))
		}
	}
	return warnings
}

// createOnce writes a file from the store where nothing stands under its name: a file, a link
// — to a file or to nothing — or anything else that is there is left as it is. O_EXCL creates
// nothing where a link stands, and follows none.
func createOnce(file, from string) error {
	body, err := readNoFollow(from, 1<<20)
	if err != nil {
		return fmt.Errorf("the package's copy %s cannot be read: %w", from, err)
	}
	out, err := os.OpenFile(file, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
	if errors.Is(err, fs.ErrExist) {
		return nil
	}
	if err != nil {
		return err
	}
	if _, err := out.Write(body); err != nil {
		out.Close()
		return fmt.Errorf("written in part, and left so: %w", err)
	}
	return out.Close()
}
