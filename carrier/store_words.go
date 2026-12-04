package main

import (
	"archive/tar"
	"fmt"
	"io/fs"

	"sepia/carrier/instance"
)

func storeParams(values ...any) map[string]any {
	params := make(map[string]any, len(values))
	for i, value := range values {
		params[fmt.Sprintf("value%d", i+1)] = value
	}
	return params
}
func storeError(key string, values ...any) error {
	return instance.Error("store."+key, storeParams(values...))
}
func storeCause(key string, cause error, values ...any) error {
	return instance.WrappedError("store."+key, storeParams(values...), cause)
}
func storeText(key string, values ...any) string {
	return instance.ProcessText("store."+key, storeParams(values...))
}

// Kinds used in validation remain stable IDs. Only their presentation is localized.
func storeKind(kind string) error { return storeError("kind." + kind) }
func modeDescription(mode fs.FileMode) error {
	if mode.IsRegular() || mode.IsDir() || mode&fs.ModeSymlink != 0 {
		return storeKind(kindOf(mode))
	}
	return storeError("specialKind", mode.Type().String())
}
func archiveDescription(flag byte) error {
	switch flag {
	case tar.TypeReg, tar.TypeDir, tar.TypeSymlink, tar.TypeLink, tar.TypeChar, tar.TypeBlock, tar.TypeFifo:
		return storeKind(kindOfTar(flag))
	}
	// This description sits inside the quoted kind in archiveKind. Keep the escaping
	// of the previous %q rendering even for an unknown archive type byte.
	quoted := fmt.Sprintf("%q", fmt.Sprintf("%q", string(flag)))
	return storeError("tarType", quoted[1:len(quoted)-1])
}
func startDescription(starts string) any {
	if starts == "the local interface" || starts == "l’interface locale" {
		return instance.Error("carrier.localInterface", nil)
	}
	return starts
}
