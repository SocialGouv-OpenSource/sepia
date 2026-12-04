// Session directory ownership and the real-runtime isolation oracle.
export const mutations = [
  {
    "name": "S1 transcript accepts a short identity",
    "file": "carrier/sessiond/transcript_linux.go",
    "find": "len(id) < 16",
    "replace": "len(id) < 1",
    "expect": "TestTranscriptIdentityBoundaries",
    "runner": "go"
  },
  {
    "name": "S1 transcript accepts an oversized identity",
    "file": "carrier/sessiond/transcript_linux.go",
    "find": "len(id) > 64",
    "replace": "len(id) > 128",
    "expect": "TestTranscriptIdentityBoundaries",
    "runner": "go"
  },
  {
    "name": "S1 transcript accepts punctuation in identity",
    "file": "carrier/sessiond/transcript_linux.go",
    "find": "c == '_' || c == '-'",
    "replace": "c == '_' || c == '-' || c == '.'",
    "expect": "TestTranscriptIdentityBoundaries",
    "runner": "go"
  },
  {
    "name": "S1 transcript ignores directory permissions",
    "file": "carrier/sessiond/transcript_linux.go",
    "find": "expected = os.ModeDir | 0700",
    "replace": "expected = info.Mode()",
    "expect": "TestTranscriptRejectsInvalidIdentitiesAndExposedVaults",
    "runner": "go"
  },
  {
    "name": "S1 transcript accepts exposed regular lock",
    "file": "carrier/sessiond/transcript_linux.go",
    "find": "expected := os.FileMode(0600)",
    "replace": "expected := info.Mode()",
    "expect": "TestTranscriptRefusesExposedControlAndLock",
    "runner": "go"
  },
  {
    "name": "S1 transcript accepts hardlinked lock",
    "file": "carrier/sessiond/transcript_linux.go",
    "find": "(dir || stat.Nlink == 1)",
    "replace": "true",
    "expect": "TestTranscriptRejectsLinksAndSpecialLockFiles",
    "runner": "go"
  },
  {
    "name": "S1 transcript does not acquire exclusive ownership",
    "file": "carrier/sessiond/transcript_linux.go",
    "find": "syscall.LOCK_EX|syscall.LOCK_NB",
    "replace": "syscall.LOCK_SH|syscall.LOCK_NB",
    "expect": "TestTranscriptLockHeldAcrossProcesses",
    "runner": "go"
  },
  {
    "name": "S1 transcript retains ownership after close",
    "file": "carrier/sessiond/transcript_linux.go",
    "find": "l.lock.Close()",
    "replace": "error(nil)",
    "expect": "TestTranscriptOwnershipIsExclusiveUntilClose",
    "runner": "go"
  },
  {
    "name": "S1 transcript leaks ownership after a failed open",
    "file": "carrier/sessiond/transcript_linux.go",
    "find": "if result != nil {\n\t\t\tlock.Close()",
    "replace": "if false && result != nil {\n\t\t\tlock.Close()",
    "expect": "TestTranscriptFailedOpenReleasesLock",
    "runner": "go"
  },
  {
    "name": "S1 transcript exports parent instead of data",
    "file": "carrier/sessiond/transcript_linux.go",
    "find": "return os.Open(fmt.Sprintf(\"/proc/self/fd/%d\", l.data.Fd()))",
    "replace": "return os.Open(fmt.Sprintf(\"/proc/self/fd/%d/..\", l.data.Fd()))",
    "expect": "TestTranscriptResumeUsesOnlyItsPrivateDirectory",
    "runner": "go"
  },
  {
    "name": "S1 transcript exports a closed lease",
    "file": "carrier/sessiond/transcript_linux.go",
    "find": "if l.data == nil {\n\t\treturn nil, ErrClosed",
    "replace": "if false && l.data == nil {\n\t\treturn nil, ErrClosed",
    "expect": "TestTranscriptResumeUsesOnlyItsPrivateDirectory",
    "runner": "go"
  },
  {
    "name": "S1 transcript fixture exposes whole vault",
    "file": "test/e2e/isolated-transcript.ts",
    "find": "if (censusDirectory) args.push(\"--bind\", censusDirectory, censusDirectory);",
    "replace": "args.push(\"--bind\", box.vault, box.vault); if (censusDirectory) args.push(\"--bind\", censusDirectory, censusDirectory);",
    "expect": "resumes real pi through a held session directory without exposing another history or the controller lock",
    "tests": [
      "test/e2e/session-isolation.e2e.ts"
    ]
  },
  {
    "name": "S1 transcript leaves created directory subject to umask",
    "file": "carrier/sessiond/transcript_linux.go",
    "find": "e = os.Chmod(fmt.Sprintf(\"/proc/self/fd/%d\", held.Fd()), 0700)",
    "replace": "e = nil",
    "expect": "TestTranscriptCreationIgnoresRestrictiveUmask",
    "runner": "go"
  },
  {
    "name": "S1 transcript leaves created lock subject to umask",
    "file": "carrier/sessiond/transcript_linux.go",
    "find": "if e := f.Chmod(0600); e != nil {",
    "replace": "if e := error(nil); e != nil {",
    "expect": "TestTranscriptCreationIgnoresRestrictiveUmask",
    "runner": "go"
  },
  {
    "name": "S1 transcript census loses external target",
    "file": "test/e2e/isolated-transcript.ts",
    "find": "for (const target of censusTargets) args.push(\"--ro-bind\", target, target);",
    "replace": "for (const target of censusTargets) void target;",
    "expect": "goes through the launcher the environment names: to its end, in print mode, over RPC and on a terminal",
    "tests": [
      "test/e2e/pi-under-test.e2e.ts"
    ]
  }
];
