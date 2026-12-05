export const mutations = [
  {
    "name": "S1 persistence ignores aggregate quota",
    "file": "carrier/transcriptstore/store_linux.go",
    "find": "size-old <= s.limits.Bytes-s.bytes",
    "replace": "true",
    "expect": "TestStoreContentAndFileQuotasSurviveReopen",
    "runner": "go"
  },
  {
    "name": "S1 persistence ignores per-file quota",
    "file": "carrier/transcriptstore/store_linux.go",
    "find": "size <= s.limits.FileBytes",
    "replace": "true",
    "expect": "TestStoreContentAndFileQuotasSurviveReopen",
    "runner": "go"
  },
  {
    "name": "S1 persistence ignores file count",
    "file": "carrier/transcriptstore/store_linux.go",
    "find": "(exists || len(s.files) < s.limits.Files)",
    "replace": "true",
    "expect": "TestStoreContentAndFileQuotasSurviveReopen",
    "runner": "go"
  },
  {
    "name": "S1 persistence loses reopened byte count",
    "file": "carrier/transcriptstore/store_linux.go",
    "find": "store.bytes += info.Size()",
    "replace": "// byte count lost",
    "expect": "TestStoreContentAndFileQuotasSurviveReopen",
    "runner": "go"
  },
  {
    "name": "S1 persistence loses reopened file count",
    "file": "carrier/transcriptstore/store_linux.go",
    "find": "store.files[item.Name()] = entry{info.Size(), info}",
    "replace": "// file count lost",
    "expect": "TestStoreContentAndFileQuotasSurviveReopen",
    "runner": "go"
  },
  {
    "name": "S1 persistence admits oversized budget",
    "file": "carrier/transcriptstore/store_linux.go",
    "find": "l.Bytes <= 1<<30",
    "replace": "true",
    "expect": "TestStoreAdmissionRefusesUnsafeEntriesAndBudgets",
    "runner": "go"
  },
  {
    "name": "S1 persistence admits zero file budget",
    "file": "carrier/transcriptstore/store_linux.go",
    "find": "l.FileBytes > 0",
    "replace": "true",
    "expect": "TestStoreAdmissionRefusesUnsafeEntriesAndBudgets",
    "runner": "go"
  },
  {
    "name": "S1 persistence admits oversized file budget",
    "file": "carrier/transcriptstore/store_linux.go",
    "find": "l.FileBytes <= 256<<20",
    "replace": "true",
    "expect": "TestStoreAdmissionRefusesUnsafeEntriesAndBudgets",
    "runner": "go"
  },
  {
    "name": "S1 persistence admits file over total",
    "file": "carrier/transcriptstore/store_linux.go",
    "find": "l.FileBytes <= l.Bytes",
    "replace": "true",
    "expect": "TestStoreAdmissionRefusesUnsafeEntriesAndBudgets",
    "runner": "go"
  },
  {
    "name": "S1 persistence admits zero count",
    "file": "carrier/transcriptstore/store_linux.go",
    "find": "l.Files > 0",
    "replace": "true",
    "expect": "TestStoreAdmissionRefusesUnsafeEntriesAndBudgets",
    "runner": "go"
  },
  {
    "name": "S1 persistence admits excessive count",
    "file": "carrier/transcriptstore/store_linux.go",
    "find": "l.Files <= 1024",
    "replace": "true",
    "expect": "TestStoreAdmissionRefusesUnsafeEntriesAndBudgets",
    "runner": "go"
  },
  {
    "name": "S1 persistence ignores persisted count",
    "file": "carrier/transcriptstore/store_linux.go",
    "find": "if len(entries) > limits.Files {",
    "replace": "if false && len(entries) > limits.Files {",
    "expect": "TestStoreAdmissionRefusesUnsafeEntriesAndBudgets",
    "runner": "go"
  },
  {
    "name": "S1 persistence ignores persisted size",
    "file": "carrier/transcriptstore/store_linux.go",
    "find": "if info.Size() > limits.FileBytes || info.Size() > limits.Bytes-store.bytes {",
    "replace": "if false {",
    "expect": "TestStoreAdmissionRefusesUnsafeEntriesAndBudgets",
    "runner": "go"
  },
  {
    "name": "S1 persistence admits aliases",
    "file": "carrier/transcriptstore/store_linux.go",
    "find": "(directory || stat.Nlink == 1)",
    "replace": "true",
    "expect": "TestStoreAdmissionRefusesUnsafeEntriesAndBudgets",
    "runner": "go"
  },
  {
    "name": "S1 persistence admits shared modes",
    "file": "carrier/transcriptstore/store_linux.go",
    "find": "info.Mode() == mode",
    "replace": "info.Mode() == mode || info.Mode() == 0644",
    "expect": "TestStoreAdmissionRefusesUnsafeEntriesAndBudgets",
    "runner": "go"
  },
  {
    "name": "S1 persistence admits parent segments",
    "file": "carrier/transcriptstore/store_linux.go",
    "find": "return !strings.Contains(name, \"..\")",
    "replace": "return true",
    "expect": "TestStoreRejectsUnsafeNamesAndChangedInodes",
    "runner": "go"
  },
  {
    "name": "S1 persistence adopts replaced inode",
    "file": "carrier/transcriptstore/store_linux.go",
    "find": "!os.SameFile(old.info, info) || old.size != info.Size()",
    "replace": "old.size != info.Size()",
    "expect": "TestStoreRejectsUnsafeNamesAndChangedInodes",
    "runner": "go"
  },
  {
    "name": "S1 persistence adopts changed length",
    "file": "carrier/transcriptstore/store_linux.go",
    "find": "|| old.size != info.Size()",
    "replace": "",
    "expect": "TestStoreRejectsUnsafeNamesAndChangedInodes",
    "runner": "go"
  },
  {
    "name": "S1 persistence omits newline charge",
    "file": "carrier/transcriptstore/store_linux.go",
    "find": "size := old.size + int64(len(body)) + prefix",
    "replace": "size := old.size + int64(len(body))",
    "expect": "TestStoreAppendRepairsMissingNewlineWithinQuota",
    "runner": "go"
  },
  {
    "name": "S1 persistence omits newline repair",
    "file": "carrier/transcriptstore/store_linux.go",
    "find": "body = append([]byte{'\\n'}, body...)",
    "replace": "// newline not inserted",
    "expect": "TestStoreAppendRepairsMissingNewlineWithinQuota",
    "runner": "go"
  },
  {
    "name": "S1 persistence retries uncertain writes",
    "file": "carrier/transcriptstore/store_linux.go",
    "find": "if s.poisoned {\n\t\treturn entry{}, false, ErrRecovery",
    "replace": "if false && s.poisoned {\n\t\treturn entry{}, false, ErrRecovery",
    "expect": "TestStoreFailedPersistencePoisonsFurtherWrites",
    "runner": "go"
  },
  {
    "name": "S1 persistence ignores publication fsync",
    "file": "carrier/transcriptstore/store_linux.go",
    "find": "if err = s.syncFile(f); err != nil {\n\t\treturn s.uncertain(err)\n\t}\n\tinfo, err := f.Stat()",
    "replace": "if err = error(nil); err != nil {\n\t\treturn s.uncertain(err)\n\t}\n\tinfo, err := f.Stat()",
    "expect": "TestStoreFailedPersistencePoisonsFurtherWrites",
    "runner": "go"
  },
  {
    "name": "S1 persistence ignores directory fsync",
    "file": "carrier/transcriptstore/store_linux.go",
    "find": "if err = s.syncFile(s.directory); err != nil {",
    "replace": "if err = error(nil); err != nil {",
    "expect": "TestStoreFailedPersistencePoisonsFurtherWrites",
    "runner": "go"
  },
  {
    "name": "S1 persistence ignores append fsync",
    "file": "carrier/transcriptstore/store_linux.go",
    "find": "if err = s.syncFile(f); err != nil {\n\t\treturn s.uncertain(err)\n\t}\n\ts.bytes += size - old.size",
    "replace": "if err = error(nil); err != nil {\n\t\treturn s.uncertain(err)\n\t}\n\ts.bytes += size - old.size",
    "expect": "TestStoreFailedPersistencePoisonsFurtherWrites",
    "runner": "go"
  },
  {
    "name": "S1 persistence forgets poisoned close",
    "file": "carrier/transcriptstore/store_linux.go",
    "find": "if s.poisoned {\n\t\terr = errors.Join(ErrRecovery, err)",
    "replace": "if false && s.poisoned {\n\t\terr = errors.Join(ErrRecovery, err)",
    "expect": "TestStoreFailedPersistencePoisonsFurtherWrites",
    "runner": "go"
  },
  {
    "name": "S1 persistence ignores protocol magic",
    "file": "carrier/transcriptstore/channel_linux.go",
    "find": "string(header[:4]) != \"SPST\"",
    "replace": "false",
    "expect": "TestStoreChannelRejectsMalformedRequestsBeforeAnyMutation",
    "runner": "go"
  },
  {
    "name": "S1 persistence ignores protocol version",
    "file": "carrier/transcriptstore/channel_linux.go",
    "find": "header[4] != 1",
    "replace": "false",
    "expect": "TestStoreChannelRejectsMalformedRequestsBeforeAnyMutation",
    "runner": "go"
  },
  {
    "name": "S1 persistence admits unknown operation",
    "file": "carrier/transcriptstore/channel_linux.go",
    "find": "header[5] > 3",
    "replace": "false",
    "expect": "TestStoreChannelRejectsMalformedRequestsBeforeAnyMutation",
    "runner": "go"
  },
  {
    "name": "S1 persistence admits oversized body",
    "file": "carrier/transcriptstore/channel_linux.go",
    "find": "size > uint64(s.store.limits.FileBytes)",
    "replace": "false",
    "expect": "TestStoreChannelBoundsBeforeReadingPayload",
    "runner": "go"
  },
  {
    "name": "S1 persistence ignores request termination",
    "file": "carrier/transcriptstore/channel_linux.go",
    "find": "n != 0 || err != io.EOF",
    "replace": "false && (n != 0 || err != io.EOF)",
    "expect": "TestStoreChannelRejectsMalformedRequestsBeforeAnyMutation",
    "runner": "go"
  },
  {
    "name": "S1 persistence ignores connection budget",
    "file": "carrier/transcriptstore/channel_linux.go",
    "find": "if s.closed || admitted >= s.requests {",
    "replace": "if s.closed || admitted > s.requests {",
    "expect": "TestStoreChannelBudgetCountsInvalidConnectionsAndDrainsActive",
    "runner": "go"
  },
  {
    "name": "S1 persistence loses recovery response",
    "file": "carrier/transcriptstore/channel_linux.go",
    "find": "code = \"RECOVERY\\n\"",
    "replace": "code = \"REFUSED\\n\"",
    "expect": "TestStoreChannelPropagatesUncertainPersistence",
    "runner": "go"
  },
  {
    "name": "S1 persistence accepts foreign session storage",
    "file": "carrier/sessiond/lifecycle_linux_amd64.go",
    "find": "spec.Storage != nil && !spec.Storage.Owns(lease.data)",
    "replace": "false && spec.Storage != nil && !spec.Storage.Owns(lease.data)",
    "expect": "TestWorkerRejectsAnotherSessionsPersistence",
    "runner": "go"
  },
  {
    "name": "S1 persistence abandons storage on reap",
    "file": "carrier/sessiond/lifecycle_linux_amd64.go",
    "find": "if err := w.storage.Close(); err != nil {",
    "replace": "if err := error(nil); err != nil {",
    "expect": "TestWorkerClosesPersistenceBeforeReleasingSession",
    "runner": "go"
  },
  {
    "name": "S1 persistence releases dirty persistence",
    "file": "carrier/sessiond/lifecycle_linux_amd64.go",
    "find": "if err := w.storage.Close(); err != nil {",
    "replace": "if err := w.storage.Close(); false && err != nil {",
    "expect": "TestWorkerUncertainPersistenceKeepsDirtyReservation",
    "runner": "go"
  },
  {
    "name": "S1 persistence inherits helper environment",
    "file": "bin/remote-session-storage.mjs",
    "find": "input: body, env: {},",
    "replace": "input: body, env: { SEPIA_UNEXPECTED: \"inherited\" },",
    "expect": "remote transcript transport sends only a scoped operation and no inherited environment",
    "tests": [
      "test/remote-session-storage.test.ts"
    ]
  },
  {
    "name": "S1 persistence ignores helper failure",
    "file": "bin/remote-session-storage.mjs",
    "find": "result.error || result.signal || result.status !== 0 || result.stdout || result.stderr",
    "replace": "false",
    "expect": "remote transcript transport refuses failed or ambiguous helper acknowledgement",
    "tests": [
      "test/remote-session-storage.test.ts"
    ]
  },
  {
    "name": "S1 persistence writes broker publication locally",
    "file": "bin/session-storage.mjs",
    "find": "remote.publish(file, Buffer.concat(chunks, remoteBytes), replace);",
    "replace": "throw new Error(\"local publication\");",
    "expect": "pinned transcript writer routes bounded validated records without opening writable files",
    "tests": [
      "test/remote-session-storage.test.ts"
    ]
  },
  {
    "name": "S1 persistence ignores remote publication bound",
    "file": "bin/session-storage.mjs",
    "find": "if (remoteBytes > maxBytes) throw new Error('SEPIA_SESSION_TOO_LARGE');",
    "replace": "",
    "expect": "pinned transcript writer routes bounded validated records without opening writable files",
    "tests": [
      "test/remote-session-storage.test.ts"
    ]
  },
  {
    "name": "S1 persistence ignores remote append bound",
    "file": "bin/session-storage.mjs",
    "find": "if (bytes.length > maxBytes) throw new Error('SEPIA_SESSION_TOO_LARGE');",
    "replace": "",
    "expect": "pinned transcript writer routes bounded validated records without opening writable files",
    "tests": [
      "test/remote-session-storage.test.ts"
    ]
  },
  {
    "name": "S1 persistence omits packaged storage client",
    "file": "scripts/payload.mjs",
    "find": "if (transcriptClient !== undefined) {",
    "replace": "if (false && transcriptClient !== undefined) {",
    "expect": "carries the native init by explicit source and replaces its payload tree",
    "tests": [
      "test/payload.test.ts"
    ]
  },
  {
    "name": "S1 persistence leaves persistent mount writable",
    "file": "carrier/product/session_linux_amd64.go",
    "find": "\"--ro-bind-fd\", \"3\", \"/session\"",
    "replace": "\"--bind-fd\", \"3\", \"/session\"",
    "expect": "complete immutable runtime runs real CLI sessions and resumes their private transcript through the broker",
    "tests": [
      "test/e2e/runtime-session.e2e.ts"
    ]
  },
  {
    "name": "S1 persistence omits writer transport",
    "file": "carrier/product/session_linux_amd64.go",
    "find": "\"--setenv\", \"SEPIA_SESSION_STORAGE\", \"broker\",",
    "replace": "",
    "expect": "complete immutable runtime runs real CLI sessions and resumes their private transcript through the broker",
    "tests": [
      "test/e2e/runtime-session.e2e.ts"
    ]
  },
  {
    "name": "S1 persistence opens special inode before inspection",
    "file": "carrier/transcriptstore/store_linux.go",
    "find": "if err != nil || !safe(before, false) {",
    "replace": "if err != nil {",
    "expect": "TestStoreAdmissionDoesNotOpenUnsafeEntry",
    "runner": "go"
  }
];
