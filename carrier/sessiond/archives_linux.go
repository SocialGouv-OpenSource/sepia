//go:build linux

package sessiond

import (
	"encoding/hex"
	"os"
	"strings"
)

func archiveID(id string) (string, bool) {
	parts := strings.Split(id, ".")
	if len(parts) != 2 || !validID(parts[0]) || len(parts[1]) != 64 {
		return "", false
	}
	b, err := hex.DecodeString(parts[1])
	return parts[0], err == nil && len(b) == 32 && hex.EncodeToString(b) == parts[1]
}
func (v *Vault) archiveNames() ([]string, error) {
	info, err := v.root.Lstat("archives")
	if os.IsNotExist(err) {
		return nil, nil
	}
	if err != nil || !private(info, true) {
		return nil, ErrRecovery
	}
	root, err := v.root.OpenRoot("archives")
	if err != nil {
		return nil, err
	}
	defer root.Close()
	names, err := boundedNames(root, 1024)
	if err != nil {
		return nil, err
	}
	for _, name := range names {
		info, err := root.Lstat(name)
		_, ok := archiveID(name)
		if err != nil || !ok || !private(info, true) {
			return nil, ErrRecovery
		}
	}
	return names, nil
}
