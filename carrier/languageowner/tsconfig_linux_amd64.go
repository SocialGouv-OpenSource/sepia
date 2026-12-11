//go:build linux && amd64

package languageowner

import (
	"encoding/json"
	"strings"
	"unicode/utf8"
)

const MaxPathPatterns = 64
const MaxPathTargets = 8

// Options are the optional, validated project settings of one request.
type Options struct {
	// Module names a Go projection's module.
	Module string
	// TypeScriptPaths are path aliases whose targets are relative to the
	// projection root, where the synthetic tsconfig stands.
	TypeScriptPaths map[string][]string
}

// ValidatePaths checks TypeScript path aliases before any file is created. Only a
// TypeScript projection receives them; a target cannot leave the projection, be
// absolute, or name a hidden or package folder, as no projected source can.
func ValidatePaths(language string, paths map[string][]string) error {
	if paths == nil {
		return nil
	}
	if language != "typescript" || len(paths) == 0 || len(paths) > MaxPathPatterns {
		return ErrRefused
	}
	for pattern, targets := range paths {
		if !aliasText(pattern, 256) || len(targets) == 0 || len(targets) > MaxPathTargets {
			return ErrRefused
		}
		for _, target := range targets {
			if !aliasText(target, 512) {
				return ErrRefused
			}
			segments := strings.Split(target, "/")
			if len(segments) > 24 {
				return ErrRefused
			}
			for _, segment := range segments {
				if segment == "" || segment[0] == '.' || segment == "node_modules" {
					return ErrRefused
				}
			}
		}
	}
	return nil
}

// aliasText bounds a pattern or a target in characters, which never exceed the
// UTF-16 units the host counts: what the host accepts, the owner accepts too.
func aliasText(text string, limit int) bool {
	if text == "" || !utf8.ValidString(text) || utf8.RuneCountInString(text) > limit || strings.Count(text, "*") > 1 {
		return false
	}
	for _, r := range text {
		if r < 32 || r == 127 || r == '\\' {
			return false
		}
	}
	return true
}

type typescriptOptions struct {
	Strict           bool                `json:"strict"`
	AllowJs          bool                `json:"allowJs"`
	CheckJs          bool                `json:"checkJs"`
	NoEmit           bool                `json:"noEmit"`
	Module           string              `json:"module"`
	ModuleResolution string              `json:"moduleResolution"`
	Types            []string            `json:"types"`
	Paths            map[string][]string `json:"paths,omitempty"`
}
type typescriptProject struct {
	CompilerOptions typescriptOptions `json:"compilerOptions"`
	Include         []string          `json:"include"`
}

// typescriptConfig is the synthetic project of a TypeScript projection: fixed
// options, never extends, plugins or type acquisition. Without a baseUrl, tsc reads
// a `paths` target relative to the config only when it starts with "./".
func typescriptConfig(paths map[string][]string) ([]byte, error) {
	var rebased map[string][]string
	if paths != nil {
		rebased = make(map[string][]string, len(paths))
		for pattern, targets := range paths {
			for _, target := range targets {
				rebased[pattern] = append(rebased[pattern], "./"+target)
			}
		}
	}
	return json.Marshal(typescriptProject{
		CompilerOptions: typescriptOptions{Strict: true, AllowJs: true, CheckJs: true, NoEmit: true, Module: "esnext", ModuleResolution: "bundler", Types: []string{}, Paths: rebased},
		Include:         []string{"**/*"},
	})
}
