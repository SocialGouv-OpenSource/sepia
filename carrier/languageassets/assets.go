// Package languageassets verifies pinned release inputs before extracting them.
package languageassets

import (
	"archive/tar"
	"bytes"
	"compress/gzip"
	"crypto/sha512"
	"encoding/base64"
	"errors"
	"io"
	"os"
	"path"
	"path/filepath"
	"strings"
	"unicode/utf8"
)

const PyrightVersion = "1.1.407"
const PyrightIntegrity = "zU+peTFEVUdokNQyUBhGQYt+NWI/3aiNlvBbDBSsn5Ti334XElFUs+GDjQzCbchYfkT+DvMAT3OkMcV4CuEfDg=="

var ErrRefused = errors.New("language asset refused")

func ExtractPyright(input io.Reader, target string) error {
	body, err := io.ReadAll(io.LimitReader(input, (32<<20)+1))
	if err != nil || len(body) > 32<<20 {
		return ErrRefused
	}
	sum := sha512.Sum512(body)
	if base64.StdEncoding.EncodeToString(sum[:]) != PyrightIntegrity {
		return ErrRefused
	}
	return extract(body, target)
}
func extract(body []byte, target string) error {
	compressed, err := gzip.NewReader(bytes.NewReader(body))
	if err != nil {
		return ErrRefused
	}
	defer compressed.Close()
	reader := tar.NewReader(io.LimitReader(compressed, 64<<20))
	if os.Mkdir(target, 0700) != nil {
		return ErrRefused
	}
	seen := map[string]bool{}
	var total int64
	count := 0
	for {
		h, err := reader.Next()
		if err == io.EOF {
			return nil
		}
		if err != nil {
			return ErrRefused
		}
		count++
		if count > 10000 {
			return ErrRefused
		}
		name := strings.TrimPrefix(h.Name, "package/")
		if name == h.Name || !utf8.ValidString(name) || name == "" || path.Clean(name) != name || strings.ContainsAny(name, "\\\x00\r\n") || strings.HasPrefix(name, "/") || name == ".." || strings.HasPrefix(name, "../") || seen[name] {
			return ErrRefused
		}
		seen[name] = true
		if h.Typeflag != tar.TypeReg || h.Size < 0 || h.Size > 16<<20 {
			return ErrRefused
		}
		total += h.Size
		if total > 32<<20 {
			return ErrRefused
		}
		if !strings.HasPrefix(name, "dist/") && name != "LICENSE.txt" && name != "package.json" {
			continue
		}
		if strings.HasSuffix(name, ".map") {
			continue
		}
		destination := filepath.Join(target, filepath.FromSlash(name))
		if os.MkdirAll(filepath.Dir(destination), 0700) != nil {
			return ErrRefused
		}
		file, err := os.OpenFile(destination, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
		if err != nil {
			return ErrRefused
		}
		_, copyErr := io.CopyN(file, reader, h.Size)
		closeErr := file.Close()
		if copyErr != nil || closeErr != nil {
			return ErrRefused
		}
	}
}
