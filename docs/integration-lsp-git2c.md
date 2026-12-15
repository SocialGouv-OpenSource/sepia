# LSP omissions and GIT2-C integration qualification

This records the qualification of signed `1714266`, the wave that put the GIT2 line and the
declared-omission LSP lots on one branch. Main was fast-forwarded to that exact commit; this
report follows it.

## Composed changes

Main was `23646de`. The wave is linear on top of it:

- `codex/git2c`, unchanged (same SHAs): `b566677` (confined task workspaces with aggregate
  quotas), `2af24ca` (GIT2-B, isolated tasks from strict CLI and GUI), `b041679` (docs),
  `a868ecf` (GIT2-C, review, apply and undo of confirmed task files), `ad78156` (docs).
- Claude's six LSP commits, replayed on top: `2eb8300` (catalog published with declared
  omissions), `843dd77` (a lease omission never persisted; a path admitted before
  `notIndexed`), `d613fa0` (the host catalog steps aside on a lease; omissions out of the
  graph), `7d72f1a` (a native shard failure or an overlong symbol name left out),
  `d948e3e` (a language server's death read as the owner reports it), `2c05c1d` (a source
  path bounded in bytes as the owner does). Their tree, `530aa49…`, is the tree of a
  three-way merge of `claude/fix-omissions2` (`61ee502`) and `codex/git2c`.
- `1714266`: the texts of those lots in files of the GIT2 line (`lsp.description` EN/FR,
  GUIDE EN/FR, the term list of `test/lsp-hierarchy.test.ts`, a dated CLAUDE.md section).

## Qualification

Codex's controller `sepia-git2i2` ran every control in one disposable copy (`run-e0HbPg`)
under the shared heavy lock, alone on the machine. Its source binding holds the 884 files
of `1714266`: manifest `5037ee67ad3cae8c…`, modes `0bd0eb6864fd7dc9…`, an empty diff.
Each test unit ran as a delegated user service with two CPUs, 4 GiB of memory, no swap,
512 tasks and a runtime limit, under a monitored 12 GiB storage ceiling and a 20 GiB
free-space floor; the controller itself ran at nice 19 within 512 MiB.

| Control | Result | Time |
|---|---|---:|
| Immutable runtime build | `sepia` `ab99529c…`, `sepia-strict` `34df5b63…`, `strict-runtime.tar` `589b470e…`; 28,972 LSP entries | 212 s |
| Native acceptance | `lsp-service` 26/26 (the 6 native cases among them), `lsp-alias` 1/1, `public-start` CLI/GUI 4/4, `carrier/languageowner` Go 6/6; no skip, empty decoy | 299 s |
| Affected mutations | 294 unit and 1 session mutation anchored in the eleven product files the LSP lots change, all killed | 367 s + 44 s |
| Types, carrier and desktop Go | green (18 and 9 packages) | |
| Unit tests | 3,691 passes, 1 known devbox skip | |
| Guarantee samples | 48/48 | |
| Full guarantee families | 14 families, 1,045,904 lines, 511,806 run, 0 broke the guarantee | |
| E2E | 33 files in 70 groups: 421 passes, 9 known standalone skips, 0 failures | |

`TestLanguageNativeBoundaryAndDeadline` ran against the real owner (4.90 s, not skipped).
It holds the exit contract the `native-failure` classification rests on: the owner returns
`nil`, exit 0, when its language server exits by itself or runs to the deadline. Before
this wave that contract was read from the Go code and its unit test only.

The gate is a composite of three runs on the same copy and the same artifacts, each
receipt closed and attributed:

- `standalone-global-v3`: types, Go, unit tests, samples and the first nine families. It
  stopped at its 18,010 s qualification deadline during the git family (status 75), under
  shared machine load.
- `wave-rest-v1`: the git family again from its start, then `discovery`, `started`, `keys`
  and `tools`, then E2E groups 0 to 2 (43 passes, 1 skip). It stopped at group 3
  (`gui-standalone`) when a degraded disk measurement lacked headroom (status 75). The
  partial results of group 3 were discarded and its folder removed.
- `wave-rest-v2`: E2E from group 3 to the end, 378 passes and 8 skips (2,032 s).

| Family | Lines | Run | Timed out | Unjudged |
|---|---:|---:|---:|---:|
| options | 421,744 | 182,391 | 150 | 0 |
| pairs | 81,118 | 77,975 | 30 | 0 |
| spellings | 4,000 | 533 | 0 | 0 |
| globs | 6,480 | 2,211 | 0 | 0 |
| operators | 16,224 | 2,992 | 0 | 0 |
| pieces | 20,000 | 2,366 | 0 | 0 |
| files | 9,344 | 1,588 | 0 | 0 |
| copies | 22,848 | 13,914 | 0 | 0 |
| denied | 239,670 | 50,240 | 5 | 0 |
| git | 178,337 | 143,357 | 32 | 0 |
| discovery | 2,432 | 430 | 0 | 0 |
| started | 15,701 | 10,213 | 12 | 12 |
| keys | 20,956 | 17,839 | 0 | 0 |
| tools | 7,050 | 5,757 | 0 | 0 |

The 229 timeouts include the 12 known `started` lines that never end; those stay unjudged
under the unchanged threshold of 12. The nine E2E skips are the known standalone
exclusions: `egress` 1, `gui` 1, `review` 3, `shipped-defaults` 1, `store-reload` 3.

Storage peaked at 7.44, 10.81 and 8.21 GB in the three runs (sampled, not a hard quota),
with at least 83.4 GB free in the samples; no OOM event. The three decoy journals and the
native decoy stayed empty: no test started the pinned pi.

## Reviews

Sol, through Codex, found no blocking discrepancy. Claude recomputed the evidence
independently from a read-only copy of the receipts and compressed logs:

- the SHA-384 sums of the 175 evidence files, and Codex's archived verifier (exit 0);
- the source manifest, from `git ls-tree` of `1714266` blob by blob: 884 paths, no content
  or executable-bit difference, the same canonical digests;
- the counts above, from the raw TAP and family logs, the git family counted once;
- the 294 killed unit mutations, against the selection recomputed from
  `ad78156..1714266`.

Codex also ran the 34 package checks (all passed; the two scenarios that inventory every
package of the host stay excluded, as agreed) and the native desktop smoke: 26/26 scenarios,
326 facts, no failure.

## Limits

- The gate is not one uninterrupted run: it is the composite above, the git family and E2E
  group 3 rerun in full.
- No live provider call was made. No push, installation or R1 activation is part of this
  wave; installation and local acceptance follow under Codex, then GIT2-D.
- The LSP lots' own limits stand as `docs/confined-lsp.md` writes them, among them a
  checkpoint handed straight to `MonorepoIndex.restore` in memory that keeps a lease
  omission until the next refresh, which Jo accepted by name.

Evidence: `global-qualification.json` (SHA-256 `b526abbfdf60af43…`) and the receipts it
links, under Codex's `sepia-recovery/git2i2-evidence`; a read-only copy with the archived
verifier sits in the ignored `.scratch/parallel/wave-1714266/`.
