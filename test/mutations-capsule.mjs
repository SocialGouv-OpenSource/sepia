// Sealed runtime capsule admission and private expansion.
export const mutations = [
  {
    "name": "GIT2-D ordinary mount drops language assets",
    "file": "carrier/capsule/archive_linux_amd64.go",
    "find": "return a.expand(output, false)",
    "replace": "return a.expand(output, true)",
    "expect": "TestArchiveTaskProjectionRetainsOrdinaryRuntime",
    "runner": "go"
  },
  {
    "name": "GIT2-D private mount keeps language assets",
    "file": "carrier/capsule/archive_linux_amd64.go",
    "find": "return a.expand(output, true)",
    "replace": "return a.expand(output, false)",
    "expect": "TestArchiveTaskProjectionRetainsOrdinaryRuntime",
    "runner": "go"
  },
  {
    "name": "GIT2-D private mount omits non-runtime paths",
    "file": "carrier/capsule/archive_linux_amd64.go",
    "find": "if !ok {\n\t\treturn false\n\t}\n\tcomponent",
    "replace": "if !ok {\n\t\treturn true\n\t}\n\tcomponent",
    "expect": "TestArchiveTaskProjectionRetainsOrdinaryRuntime",
    "runner": "go"
  },
  {
    "name": "GIT2-D private mount drops similarly named programs",
    "file": "carrier/capsule/archive_linux_amd64.go",
    "find": "component == \"gopls\"",
    "replace": "strings.HasPrefix(component, \"gopls\")",
    "expect": "TestArchiveTaskProjectionRetainsOrdinaryRuntime",
    "runner": "go"
  },
  {
    "name": "GIT2-D private mount includes TypeScript",
    "file": "carrier/capsule/archive_linux_amd64.go",
    "find": "component == \"typescript\"",
    "replace": "false",
    "expect": "TestArchiveTaskProjectionRetainsOrdinaryRuntime",
    "runner": "go"
  },
  {
    "name": "GIT2-D private mount includes Pyright",
    "file": "carrier/capsule/archive_linux_amd64.go",
    "find": "component == \"pyright\"",
    "replace": "false",
    "expect": "TestArchiveTaskProjectionRetainsOrdinaryRuntime",
    "runner": "go"
  },
  {
    "name": "GIT2-D private mount includes Go tools",
    "file": "carrier/capsule/archive_linux_amd64.go",
    "find": "component == \"gopls\"",
    "replace": "false",
    "expect": "TestArchiveTaskProjectionRetainsOrdinaryRuntime",
    "runner": "go"
  },
  {
    "name": "GIT2-D private mount changes missing directory modes",
    "file": "carrier/capsule/archive_linux_amd64.go",
    "find": "if e.directory && !(task && languageAsset(e.name)) {",
    "replace": "if e.directory {",
    "expect": "TestArchiveTaskProjectionRetainsOrdinaryRuntime",
    "runner": "go"
  },
  {
    "name": "GIT2-D private mount skips parents only",
    "file": "carrier/capsule/archive_linux_amd64.go",
    "find": "if task && languageAsset(e.name) {",
    "replace": "if task && e.directory && languageAsset(e.name) {",
    "expect": "TestArchiveTaskProjectionRetainsOrdinaryRuntime",
    "runner": "go"
  },
  {
    "name": "S1 capsule ignores trusted digest",
    "file": "carrier/capsule/archive_linux_amd64.go",
    "find": "if string(hash.Sum(nil)) != string(expected[:]) {",
    "replace": "if false && string(hash.Sum(nil)) != string(expected[:]) {",
    "expect": "TestArchiveRequiresSealsDigestAndExactSize",
    "runner": "go"
  },
  {
    "name": "S1 capsule accepts incomplete seals",
    "file": "carrier/capsule/archive_linux_amd64.go",
    "find": "seals&requiredSeals != requiredSeals",
    "replace": "false && seals&requiredSeals != requiredSeals",
    "expect": "TestArchiveRejectsIncompleteKernelSeals",
    "runner": "go"
  },
  {
    "name": "S1 capsule reopens inherited FIFO before validation",
    "file": "carrier/capsule/archive_linux_amd64.go",
    "find": "\t\tduplicate, _, errno := syscall.Syscall(syscall.SYS_FCNTL, fd, syscall.F_DUPFD_CLOEXEC, 0)\n\t\tif errno != 0 {\n\t\t\topened = errno\n\t\t\treturn\n\t\t}\n\t\tfile = os.NewFile(duplicate, \"sepia-runtime\")",
    "replace": "\t\tfile, opened = os.Open(fmt.Sprintf(\"/proc/self/fd/%d\", fd))",
    "expect": "TestArchiveInheritedFIFOIsRejectedWithoutBlocking",
    "runner": "go"
  },
  {
    "name": "S1 capsule accepts partial tar block",
    "file": "carrier/capsule/archive_linux_amd64.go",
    "find": "if size%512 != 0 {",
    "replace": "if false && size%512 != 0 {",
    "expect": "TestArchiveRejectsUnterminatedAndHiddenHeaders",
    "runner": "go"
  },
  {
    "name": "S1 capsule accepts nonzero trailing data",
    "file": "carrier/capsule/archive_linux_amd64.go",
    "find": "if !zeroTail(io.NewSectionReader(file, nextHeader, size-nextHeader), padding) {",
    "replace": "if false && !zeroTail(io.NewSectionReader(file, nextHeader, size-nextHeader), padding) {",
    "expect": "TestArchiveRefusesNonClosedLayouts",
    "runner": "go"
  },
  {
    "name": "S1 capsule accepts duplicate entries",
    "file": "carrier/capsule/archive_linux_amd64.go",
    "find": "exists || !seen[path.Dir(name)]",
    "replace": "false && exists || !seen[path.Dir(name)]",
    "expect": "TestArchiveRefusesNonClosedLayouts",
    "runner": "go"
  },
  {
    "name": "S1 capsule accepts missing parents",
    "file": "carrier/capsule/archive_linux_amd64.go",
    "find": "exists || !seen[path.Dir(name)]",
    "replace": "exists || false && !seen[path.Dir(name)]",
    "expect": "TestArchiveRefusesNonClosedLayouts",
    "runner": "go"
  },
  {
    "name": "S1 capsule accepts unclean paths",
    "file": "carrier/capsule/archive_linux_amd64.go",
    "find": "path.Clean(name) != name",
    "replace": "false",
    "expect": "TestArchiveRefusesNonClosedLayouts",
    "runner": "go"
  },
  {
    "name": "S1 capsule ignores depth budget",
    "file": "carrier/capsule/archive_linux_amd64.go",
    "find": "strings.Count(name, \"/\")+1 > limits.Depth",
    "replace": "false",
    "expect": "TestArchiveBudgetsAndPrivateExpansion",
    "runner": "go"
  },
  {
    "name": "S1 capsule ignores entry budget",
    "file": "carrier/capsule/archive_linux_amd64.go",
    "find": "len(entries) >= limits.Entries",
    "replace": "false",
    "expect": "TestArchiveBudgetsAndPrivateExpansion",
    "runner": "go"
  },
  {
    "name": "S1 capsule ignores byte budget",
    "file": "carrier/capsule/archive_linux_amd64.go",
    "find": "h.Size > limits.Bytes-bytes",
    "replace": "false",
    "expect": "TestArchiveBudgetsAndPrivateExpansion",
    "runner": "go"
  },
  {
    "name": "S1 capsule accepts writable data",
    "file": "carrier/capsule/archive_linux_amd64.go",
    "find": "if h.Mode != 0444 && h.Mode != 0555 {",
    "replace": "if false && h.Mode != 0444 && h.Mode != 0555 {",
    "expect": "TestArchiveRefusesNonClosedLayouts",
    "runner": "go"
  },
  {
    "name": "S1 capsule omits required launcher",
    "file": "carrier/capsule/archive_linux_amd64.go",
    "find": "if !bootstrap {",
    "replace": "if false && !bootstrap {",
    "expect": "TestArchiveRefusesNonClosedLayouts",
    "runner": "go"
  },
  {
    "name": "S1 capsule accepts dynamic launcher",
    "file": "carrier/capsule/archive_linux_amd64.go",
    "find": "if kind == elf.PT_INTERP || kind == elf.PT_DYNAMIC {",
    "replace": "if false && (kind == elf.PT_INTERP || kind == elf.PT_DYNAMIC) {",
    "expect": "TestArchiveRequiresLoadableStaticBootstrap",
    "runner": "go"
  },
  {
    "name": "S1 capsule accepts unloaded entry",
    "file": "carrier/capsule/archive_linux_amd64.go",
    "find": "return entryLoaded",
    "replace": "return entryLoaded || true",
    "expect": "TestArchiveRequiresLoadableStaticBootstrap",
    "runner": "go"
  },
  {
    "name": "S1 capsule ignores executable segment",
    "file": "carrier/capsule/archive_linux_amd64.go",
    "find": "flags&elf.PF_X != 0",
    "replace": "(true || flags&elf.PF_X != 0)",
    "expect": "TestArchiveRequiresLoadableStaticBootstrap",
    "runner": "go"
  },
  {
    "name": "S1 capsule ignores segment extent",
    "file": "carrier/capsule/archive_linux_amd64.go",
    "find": "filesz > memsz || off > uint64(reader.Size()) || filesz > uint64(reader.Size())-off || vaddr+memsz < vaddr",
    "replace": "false && (filesz > memsz || off > uint64(reader.Size()) || filesz > uint64(reader.Size())-off || vaddr+memsz < vaddr)",
    "expect": "TestArchiveRequiresLoadableStaticBootstrap",
    "runner": "go"
  },
  {
    "name": "S1 capsule retains closed authority",
    "file": "carrier/capsule/archive_linux_amd64.go",
    "find": "a.file = nil",
    "replace": "a.file = a.file",
    "expect": "TestArchiveSnapshotSurvivesInputReplacementAndClosesAuthority",
    "runner": "go"
  },
  {
    "name": "S1 capsule accepts public destination",
    "file": "carrier/capsule/archive_linux_amd64.go",
    "find": "info.Mode().Perm() != 0700",
    "replace": "false",
    "expect": "TestArchiveBudgetsAndPrivateExpansion",
    "runner": "go"
  },
  {
    "name": "S1 capsule accepts populated destination",
    "file": "carrier/capsule/archive_linux_amd64.go",
    "find": "len(names) != 0",
    "replace": "false && len(names) != 0",
    "expect": "TestArchiveBudgetsAndPrivateExpansion",
    "runner": "go"
  },
  {
    "name": "S1 capsule loses copied contents",
    "file": "carrier/capsule/archive_linux_amd64.go",
    "find": "io.NewSectionReader(a.file, e.offset, e.size)",
    "replace": "io.NewSectionReader(a.file, e.offset, 0)",
    "expect": "TestArchiveSnapshotSurvivesInputReplacementAndClosesAuthority",
    "runner": "go"
  },
  {
    "name": "S1 capsule forgets normalized file modes",
    "file": "carrier/capsule/archive_linux_amd64.go",
    "find": "err = f.Chmod(e.mode)",
    "replace": "err = f.Chmod(0600)",
    "expect": "TestArchiveSnapshotSurvivesInputReplacementAndClosesAuthority",
    "runner": "go"
  },
  {
    "name": "S1 capsule forgets normalized directory modes",
    "file": "carrier/capsule/archive_linux_amd64.go",
    "find": "output.Chmod(e.name, e.mode)",
    "replace": "output.Chmod(e.name, 0700)",
    "expect": "TestArchiveSnapshotSurvivesInputReplacementAndClosesAuthority",
    "runner": "go"
  },
  {
    "name": "S1 capsule loses private directory traversal under umask",
    "file": "carrier/capsule/archive_linux_amd64.go",
    "find": "if err := output.Chmod(e.name, 0700); err != nil {",
    "replace": "if err := error(nil); err != nil {",
    "expect": "TestArchiveBudgetsAndPrivateExpansion",
    "runner": "go"
  },
  {
    "name": "S1 capsule accepts hidden metadata headers",
    "file": "carrier/capsule/archive_linux_amd64.go",
    "find": "\t\tif block[156] != tar.TypeReg && block[156] != tar.TypeDir {\n\t\t\treturn nil, 0, ErrArchive\n\t\t}\n\t\th, err := reader.Next()\n\t\tif err != nil {\n\t\t\treturn nil, 0, ErrArchive\n\t\t}\n\t\tif input.n != nextHeader+512 {\n\t\t\treturn nil, 0, ErrArchive\n\t\t}\n\t\tdirectory := h.Typeflag == tar.TypeDir\n\t\tif !directory && h.Typeflag != tar.TypeReg {\n\t\t\treturn nil, 0, ErrArchive\n\t\t}\n\t\tname := h.Name\n\t\tif directory {\n\t\t\tname = strings.TrimSuffix(name, \"/\")\n\t\t}\n\t\tif name == \"\" || name == \".\" || name == \"..\" || len(name) > 4096 || !utf8.ValidString(name) || path.IsAbs(name) || path.Clean(name) != name || strings.HasPrefix(name, \"../\") || strings.ContainsAny(name, \"\\x00\\\\\") {\n\t\t\treturn nil, 0, ErrArchive\n\t\t}\n\t\tif _, exists := seen[name]; exists || !seen[path.Dir(name)] {\n\t\t\treturn nil, 0, ErrArchive\n\t\t}\n\t\tif strings.Count(name, \"/\")+1 > limits.Depth || len(entries) >= limits.Entries {\n\t\t\treturn nil, 0, ErrArchive\n\t\t}\n\t\tif h.Linkname != \"\" || len(h.Xattrs) != 0 || h.Devmajor != 0 || h.Devminor != 0 {\n\t\t\treturn nil, 0, ErrArchive\n\t\t}\n\t\tif h.Format != tar.FormatUSTAR {\n\t\t\treturn nil, 0, ErrArchive\n\t\t}",
    "replace": "\t\tif false && block[156] != tar.TypeReg && block[156] != tar.TypeDir {\n\t\t\treturn nil, 0, ErrArchive\n\t\t}\n\t\th, err := reader.Next()\n\t\tif err != nil {\n\t\t\treturn nil, 0, ErrArchive\n\t\t}\n\t\tif false && input.n != nextHeader+512 {\n\t\t\treturn nil, 0, ErrArchive\n\t\t}\n\t\tdirectory := h.Typeflag == tar.TypeDir\n\t\tif !directory && h.Typeflag != tar.TypeReg {\n\t\t\treturn nil, 0, ErrArchive\n\t\t}\n\t\tname := h.Name\n\t\tif directory {\n\t\t\tname = strings.TrimSuffix(name, \"/\")\n\t\t}\n\t\tif name == \"\" || name == \".\" || name == \"..\" || len(name) > 4096 || !utf8.ValidString(name) || path.IsAbs(name) || path.Clean(name) != name || strings.HasPrefix(name, \"../\") || strings.ContainsAny(name, \"\\x00\\\\\") {\n\t\t\treturn nil, 0, ErrArchive\n\t\t}\n\t\tif _, exists := seen[name]; exists || !seen[path.Dir(name)] {\n\t\t\treturn nil, 0, ErrArchive\n\t\t}\n\t\tif strings.Count(name, \"/\")+1 > limits.Depth || len(entries) >= limits.Entries {\n\t\t\treturn nil, 0, ErrArchive\n\t\t}\n\t\tif h.Linkname != \"\" || len(h.Xattrs) != 0 || h.Devmajor != 0 || h.Devminor != 0 {\n\t\t\treturn nil, 0, ErrArchive\n\t\t}\n\t\tif false && h.Format != tar.FormatUSTAR {\n\t\t\treturn nil, 0, ErrArchive\n\t\t}",
    "expect": "TestArchiveRejectsUnterminatedAndHiddenHeaders",
    "runner": "go"
  },
  {
    "name": "S1 capsule accepts one terminator block",
    "file": "carrier/capsule/archive_linux_amd64.go",
    "find": "\t\tif zero {\n\t\t\tif size-nextHeader < 1024 {\n\t\t\t\treturn nil, 0, ErrArchive\n\t\t\t}\n\t\t\tif !zeroTail(io.NewSectionReader(file, nextHeader, size-nextHeader), padding) {\n\t\t\t\treturn nil, 0, ErrArchive\n\t\t\t}\n\t\t\tbreak\n\t\t}\n\t\tif block[156] != tar.TypeReg && block[156] != tar.TypeDir {\n\t\t\treturn nil, 0, ErrArchive\n\t\t}\n\t\th, err := reader.Next()\n\t\tif err != nil {\n\t\t\treturn nil, 0, ErrArchive\n\t\t}\n\t\tif input.n != nextHeader+512 {\n\t\t\treturn nil, 0, ErrArchive\n\t\t}\n\t\tdirectory := h.Typeflag == tar.TypeDir\n\t\tif !directory && h.Typeflag != tar.TypeReg {\n\t\t\treturn nil, 0, ErrArchive\n\t\t}\n\t\tname := h.Name\n\t\tif directory {\n\t\t\tname = strings.TrimSuffix(name, \"/\")\n\t\t}\n\t\tif name == \"\" || name == \".\" || name == \"..\" || len(name) > 4096 || !utf8.ValidString(name) || path.IsAbs(name) || path.Clean(name) != name || strings.HasPrefix(name, \"../\") || strings.ContainsAny(name, \"\\x00\\\\\") {\n\t\t\treturn nil, 0, ErrArchive\n\t\t}\n\t\tif _, exists := seen[name]; exists || !seen[path.Dir(name)] {\n\t\t\treturn nil, 0, ErrArchive\n\t\t}\n\t\tif strings.Count(name, \"/\")+1 > limits.Depth || len(entries) >= limits.Entries {\n\t\t\treturn nil, 0, ErrArchive\n\t\t}\n\t\tif h.Linkname != \"\" || len(h.Xattrs) != 0 || h.Devmajor != 0 || h.Devminor != 0 {\n\t\t\treturn nil, 0, ErrArchive\n\t\t}\n\t\tif h.Format != tar.FormatUSTAR {\n\t\t\treturn nil, 0, ErrArchive\n\t\t}\n\t\tif h.Mode != 0444 && h.Mode != 0555 {\n\t\t\treturn nil, 0, ErrArchive\n\t\t}\n\t\tif directory && (h.Mode != 0555 || h.Size != 0) {\n\t\t\treturn nil, 0, ErrArchive\n\t\t}\n\t\tif h.Size < 0 || h.Size > limits.Bytes-bytes {\n\t\t\treturn nil, 0, ErrArchive\n\t\t}\n\t\tseen[name] = directory\n\t\te := entry{name: name, mode: os.FileMode(h.Mode), size: h.Size, offset: input.n, directory: directory}\n\t\tnextHeader = e.offset + (h.Size+511)/512*512\n\t\tif nextHeader > size-1024 {\n\t\t\treturn nil, 0, ErrArchive\n\t\t}\n\t\tif !zeroTail(io.NewSectionReader(file, e.offset+e.size, nextHeader-e.offset-e.size), padding) {\n\t\t\treturn nil, 0, ErrArchive\n\t\t}",
    "replace": "\t\tif zero {\n\t\t\tif false && size-nextHeader < 1024 {\n\t\t\t\treturn nil, 0, ErrArchive\n\t\t\t}\n\t\t\tif !zeroTail(io.NewSectionReader(file, nextHeader, size-nextHeader), padding) {\n\t\t\t\treturn nil, 0, ErrArchive\n\t\t\t}\n\t\t\tbreak\n\t\t}\n\t\tif block[156] != tar.TypeReg && block[156] != tar.TypeDir {\n\t\t\treturn nil, 0, ErrArchive\n\t\t}\n\t\th, err := reader.Next()\n\t\tif err != nil {\n\t\t\treturn nil, 0, ErrArchive\n\t\t}\n\t\tif input.n != nextHeader+512 {\n\t\t\treturn nil, 0, ErrArchive\n\t\t}\n\t\tdirectory := h.Typeflag == tar.TypeDir\n\t\tif !directory && h.Typeflag != tar.TypeReg {\n\t\t\treturn nil, 0, ErrArchive\n\t\t}\n\t\tname := h.Name\n\t\tif directory {\n\t\t\tname = strings.TrimSuffix(name, \"/\")\n\t\t}\n\t\tif name == \"\" || name == \".\" || name == \"..\" || len(name) > 4096 || !utf8.ValidString(name) || path.IsAbs(name) || path.Clean(name) != name || strings.HasPrefix(name, \"../\") || strings.ContainsAny(name, \"\\x00\\\\\") {\n\t\t\treturn nil, 0, ErrArchive\n\t\t}\n\t\tif _, exists := seen[name]; exists || !seen[path.Dir(name)] {\n\t\t\treturn nil, 0, ErrArchive\n\t\t}\n\t\tif strings.Count(name, \"/\")+1 > limits.Depth || len(entries) >= limits.Entries {\n\t\t\treturn nil, 0, ErrArchive\n\t\t}\n\t\tif h.Linkname != \"\" || len(h.Xattrs) != 0 || h.Devmajor != 0 || h.Devminor != 0 {\n\t\t\treturn nil, 0, ErrArchive\n\t\t}\n\t\tif h.Format != tar.FormatUSTAR {\n\t\t\treturn nil, 0, ErrArchive\n\t\t}\n\t\tif h.Mode != 0444 && h.Mode != 0555 {\n\t\t\treturn nil, 0, ErrArchive\n\t\t}\n\t\tif directory && (h.Mode != 0555 || h.Size != 0) {\n\t\t\treturn nil, 0, ErrArchive\n\t\t}\n\t\tif h.Size < 0 || h.Size > limits.Bytes-bytes {\n\t\t\treturn nil, 0, ErrArchive\n\t\t}\n\t\tseen[name] = directory\n\t\te := entry{name: name, mode: os.FileMode(h.Mode), size: h.Size, offset: input.n, directory: directory}\n\t\tnextHeader = e.offset + (h.Size+511)/512*512\n\t\tif false && nextHeader > size-1024 {\n\t\t\treturn nil, 0, ErrArchive\n\t\t}\n\t\tif !zeroTail(io.NewSectionReader(file, e.offset+e.size, nextHeader-e.offset-e.size), padding) {\n\t\t\treturn nil, 0, ErrArchive\n\t\t}",
    "expect": "TestArchiveRejectsUnterminatedAndHiddenHeaders",
    "runner": "go"
  },
  {
    "name": "S1 capsule accepts misaligned load segments",
    "file": "carrier/capsule/archive_linux_amd64.go",
    "find": "if off%4096 != vaddr%4096 || (align > 1 && (align&(align-1) != 0 || off%align != vaddr%align)) {",
    "replace": "if false && (off%4096 != vaddr%4096 || (align > 1 && (align&(align-1) != 0 || off%align != vaddr%align))) {",
    "expect": "TestArchiveRequiresLoadableStaticBootstrap",
    "runner": "go"
  },
  {
    "name": "S1 capsule accepts nonzero member padding",
    "file": "carrier/capsule/archive_linux_amd64.go",
    "find": "if !zeroTail(io.NewSectionReader(file, e.offset+e.size, nextHeader-e.offset-e.size), padding) {",
    "replace": "if false && !zeroTail(io.NewSectionReader(file, e.offset+e.size, nextHeader-e.offset-e.size), padding) {",
    "expect": "TestArchiveRejectsUnterminatedAndHiddenHeaders",
    "runner": "go"
  },
  {
    "name": "S1 capsule ignores program table count bound",
    "file": "carrier/capsule/archive_linux_amd64.go",
    "find": "count > 1024",
    "replace": "false",
    "expect": "TestArchiveRequiresLoadableStaticBootstrap",
    "runner": "go"
  }
];
