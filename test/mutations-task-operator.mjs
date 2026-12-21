// Owned task/operator boundaries, exercised only inside qualification.
export const mutations = [
  {
    "file": "gui/page/profiles-panel.js",
    "name": "GIT2-E integration translated draft model filter",
    "find": "previous?.value ?? current ?? \"\"",
    "replace": "current ?? \"\"",
    "expect": "filters local built-in models with saved accounts beyond the initial draft list",
    "tests": [
      "test/gui-profile-page.test.ts"
    ]
  },
  {
    "file": "gui/page/style.css",
    "name": "GIT2-E integration picker over Studio",
    "find": ":has(#picker[hidden]) .dock { display: none; }",
    "replace": " .dock { display: none; }",
    "expect": "Studio GUI previews a chat-built composer, retains placement on refinement and reviews execution separately",
    "tests": [
      "test/e2e/gui-browser.e2e.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 confirmed publication",
    "find": "record.publication !== \"confirmed\" || ",
    "replace": "",
    "expect": "only eligible primary slots and matching installed views can start a block review",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 completed result",
    "find": "record.outcome !== \"completed\" || ",
    "replace": "",
    "expect": "only eligible primary slots and matching installed views can start a block review",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 terminal attempt",
    "find": "![\"settled\", \"archived\"].includes(record.phase) ||",
    "replace": "false ||",
    "expect": "only eligible primary slots and matching installed views can start a block review",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 known task number",
    "find": "Number(value.slice(1)) <= 128",
    "replace": "Number(value.slice(1)) <= 129",
    "expect": "only eligible primary slots and matching installed views can start a block review",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 summary source",
    "find": "answer.version !== 1 || ",
    "replace": "",
    "expect": "only eligible primary slots and matching installed views can start a block review",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 summary status",
    "find": "answer.status !== \"review\" || ",
    "replace": "",
    "expect": "only eligible primary slots and matching installed views can start a block review",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 summary completion",
    "find": "!empty(answer.completed) || ",
    "replace": "",
    "expect": "only eligible primary slots and matching installed views can start a block review",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 absolute original",
    "find": "!project.startsWith(\"/\") ||",
    "replace": "false ||",
    "expect": "only eligible primary slots and matching installed views can start a block review",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 summary revision",
    "find": "!/^[a-f0-9]{64}(?:[a-f0-9]{32})?$/.test(answer.revision)",
    "replace": "false",
    "expect": "only eligible primary slots and matching installed views can start a block review",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 distinct peer",
    "find": " && other !== task",
    "replace": "",
    "expect": "only eligible primary slots and matching installed views can start a block review",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 archive transition",
    "find": "&& !newlyArchived",
    "replace": "",
    "expect": "only a refreshed review may follow the current native task into its archive",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 archive native slot",
    "find": "attempt.startsWith(id + \".\") && ",
    "replace": "",
    "expect": "only a refreshed review may follow the current native task into its archive",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 archive version",
    "find": "fileID(attempt.slice(id.length + 1))",
    "replace": "true",
    "expect": "only a refreshed review may follow the current native task into its archive",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 task to page binding",
    "find": "report.task === target.attempt &&",
    "replace": "true &&",
    "expect": "only a refreshed review may follow the current native task into its archive",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 file identity",
    "find": "!fileID(file) || ",
    "replace": "",
    "expect": "the block picker never mixes recovery, unsupported or whole-file receipts into a block selection",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 reviewable kind",
    "find": "![\"add\", \"delete\", \"modify\"].includes(kind) ||",
    "replace": "false ||",
    "expect": "the block picker never mixes recovery, unsupported or whole-file receipts into a block selection",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 refuse pending selections",
    "find": " || row.pendingBlocks !== undefined",
    "replace": "",
    "expect": "the block picker never mixes recovery, unsupported or whole-file receipts into a block selection",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 block state allowlist",
    "find": "![\"apply\", \"preview\", \"conflict\", \"blocks\"].includes(row.state)",
    "replace": "false",
    "expect": "the block picker never mixes recovery, unsupported or whole-file receipts into a block selection",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 receipt table",
    "find": "!sequence(row.appliedBlocks) || ",
    "replace": "",
    "expect": "the block picker never mixes recovery, unsupported or whole-file receipts into a block selection",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 active mode allowlist",
    "find": "![\"file\", \"merge\"].includes(row.blockMode)",
    "replace": "false",
    "expect": "the block picker never mixes recovery, unsupported or whole-file receipts into a block selection",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 whole-file installation",
    "find": " || row.lastAction === \"apply\"",
    "replace": "",
    "expect": "the block picker never mixes recovery, unsupported or whole-file receipts into a block selection",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 known active blocks",
    "find": "row.appliedBlocks !== undefined || ",
    "replace": "",
    "expect": "the block picker never mixes recovery, unsupported or whole-file receipts into a block selection",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 keep merged mode",
    "find": "if (row.blockMode !== \"merge\")",
    "replace": "if (true)",
    "expect": "archived merged blocks bind the contributor, preserve split text and separate installation from undo",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 keep individual mode",
    "find": "row.blockMode !== \"file\" && ",
    "replace": "",
    "expect": "the block picker handles inverse creations and deletions without changing an active view",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 scope version",
    "find": "report?.version === 1 &&",
    "replace": "true &&",
    "expect": "the page reader rejects an unrelated or malformed proposal before rendering text",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 original project",
    "find": "report.project === target.project && ",
    "replace": "",
    "expect": "the page reader rejects an unrelated or malformed proposal before rendering text",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 no inline rows",
    "find": "empty(report.changes) && ",
    "replace": "",
    "expect": "the page reader rejects an unrelated or malformed proposal before rendering text",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 no pending response",
    "find": "report.uncertain === undefined",
    "replace": "true",
    "expect": "the page reader rejects an unrelated or malformed proposal before rendering text",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 proposal status",
    "find": "report.status === (plan ? \"plan\" : \"preview\")",
    "replace": "true",
    "expect": "the page reader rejects an unrelated or malformed proposal before rendering text",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 no receipt in preview",
    "find": " && empty(report.completed)",
    "replace": "",
    "expect": "the page reader rejects an unrelated or malformed proposal before rendering text",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 no injected partner",
    "find": " : peer === undefined);",
    "replace": " : true);",
    "expect": "the page reader rejects an unrelated or malformed proposal before rendering text",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 page view",
    "find": "p?.mode === view && ",
    "replace": "",
    "expect": "the page reader rejects an unrelated or malformed proposal before rendering text",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 page path",
    "find": "p.path === path && ",
    "replace": "",
    "expect": "the page reader rejects an unrelated or malformed proposal before rendering text",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 page file",
    "find": "p.file === file && ",
    "replace": "",
    "expect": "the page reader rejects an unrelated or malformed proposal before rendering text",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 page kind",
    "find": "p.kind === kind && ",
    "replace": "",
    "expect": "the page reader rejects an unrelated or malformed proposal before rendering text",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 alignment flag",
    "find": "typeof p.coarse === \"boolean\" && ",
    "replace": "",
    "expect": "the page reader rejects an unrelated or malformed proposal before rendering text",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 page count",
    "find": " && p.blocks.length <= 128",
    "replace": "",
    "expect": "the page reader rejects an unrelated or malformed proposal before rendering text",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 no merge on individual file",
    "find": "else requirePage(p.merge === undefined);",
    "replace": "",
    "expect": "the page reader rejects an unrelated or malformed proposal before rendering text",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 project comparison",
    "find": "projectStates.has(p.projectState) && ",
    "replace": "",
    "expect": "the page reader rejects an unrelated or malformed proposal before rendering text",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 active indices in range",
    "find": "target.active.every(n => n < p.total)",
    "replace": "true",
    "expect": "the page reader rejects an unrelated or malformed proposal before rendering text",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 diff target",
    "find": "p.header === \"--- \" + before + \"\\n+++ \" + after + \"\\n\"",
    "replace": "true",
    "expect": "the page reader rejects an unrelated or malformed proposal before rendering text",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 first proposal index",
    "find": "b.index === (plan ? plan.ids[ordinal] : ordinal)",
    "replace": "true",
    "expect": "the page reader rejects an unrelated or malformed proposal before rendering text",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 continuation byte origin",
    "find": " && b.offset === offset",
    "replace": "",
    "expect": "the page reader rejects an unrelated or malformed proposal before rendering text",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 base line bounds",
    "find": " && b.baseStart + b.baseLines <= 65536",
    "replace": "",
    "expect": "the page reader rejects an unrelated or malformed proposal before rendering text",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 result line bounds",
    "find": "bounded(b.resultLines) && b.resultStart + b.resultLines <= 65536 && ",
    "replace": "",
    "expect": "the page reader rejects an unrelated or malformed proposal before rendering text",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 nonempty change",
    "find": " && b.baseLines + b.resultLines > 0",
    "replace": "",
    "expect": "the page reader rejects an unrelated or malformed proposal before rendering text",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 individual fragment provenance",
    "find": " : b.source === undefined);",
    "replace": " : true);",
    "expect": "the page reader rejects an unrelated or malformed proposal before rendering text",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 nonempty text",
    "find": " && b.text.length > 0",
    "replace": "",
    "expect": "the page reader rejects an unrelated or malformed proposal before rendering text",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 UTF8 text cap",
    "find": "size <= 65536 && ",
    "replace": "",
    "expect": "the page reader rejects an unrelated or malformed proposal before rendering text",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 declared byte length",
    "find": " && offset <= b.bytes",
    "replace": "",
    "expect": "the page reader rejects an unrelated or malformed proposal before rendering text",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 no cursor on final page",
    "find": "requirePage(page.next === undefined);",
    "replace": "",
    "expect": "the page reader rejects an unrelated or malformed proposal before rendering text",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 cursor spelling",
    "find": "cursorPattern.test(page.next) && ",
    "replace": "",
    "expect": "the page reader rejects an unrelated or malformed proposal before rendering text",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 cursor progress",
    "find": " && page.next.startsWith(\"p1.\" + ordinal + \".\" + offset + \".\")",
    "replace": "",
    "expect": "the page reader rejects an unrelated or malformed proposal before rendering text",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 proposal revision family",
    "find": "pattern.test(revision)",
    "replace": "true",
    "expect": "the page reader rejects an unrelated or malformed proposal before rendering text",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 announced sibling",
    "find": "peer?.task === target.other && ",
    "replace": "",
    "expect": "a merged page requires the announced peer, exact provenance and bounded conflict details",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 peer slot distinct",
    "find": "peer.id !== id && ",
    "replace": "",
    "expect": "a merged page requires the announced peer, exact provenance and bounded conflict details",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 peer file",
    "find": " && fileID(peer.file)",
    "replace": "",
    "expect": "a merged page requires the announced peer, exact provenance and bounded conflict details",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 approved contributor",
    "find": "[\"primary\", \"peer\", \"both\"].includes(b.source)",
    "replace": "true",
    "expect": "a merged page requires the announced peer, exact provenance and bounded conflict details",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 clean report",
    "find": "m.reason === undefined && m.conflictCount === 0 && empty(m.conflicts)",
    "replace": "true",
    "expect": "a merged page requires the announced peer, exact provenance and bounded conflict details",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 conflict reason",
    "find": "reasons.has(m.reason) && ",
    "replace": "",
    "expect": "a merged page requires the announced peer, exact provenance and bounded conflict details",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 conflict result",
    "find": "page.projectState === \"not-checked\" &&",
    "replace": "true &&",
    "expect": "a merged page requires the announced peer, exact provenance and bounded conflict details",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 conflict header",
    "find": "page.header === \"\" && ",
    "replace": "",
    "expect": "a merged page requires the announced peer, exact provenance and bounded conflict details",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 bounded conflicts",
    "find": "m.conflicts.length === Math.min(m.conflictCount, 128) && ",
    "replace": "",
    "expect": "a merged page requires the announced peer, exact provenance and bounded conflict details",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 conflicting ranges",
    "find": " && c.baseStart + c.baseLines <= 65536",
    "replace": "",
    "expect": "a merged page requires the announced peer, exact provenance and bounded conflict details",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 whole-file conflicts",
    "find": " && empty(m.conflicts)));",
    "replace": ")));",
    "expect": "a merged page requires the announced peer, exact provenance and bounded conflict details",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 split coordinates",
    "find": "if (split) requirePage(coordinates(b).every((n, i) => n === split[i]));",
    "replace": "",
    "expect": "a split proposal cannot change identity, scope, coordinates or cursor when turning back",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 stable page size",
    "find": "p.total === first.total && ",
    "replace": "",
    "expect": "a split proposal cannot change identity, scope, coordinates or cursor when turning back",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 stable alignment",
    "find": "p.coarse === first.coarse && ",
    "replace": "",
    "expect": "a split proposal cannot change identity, scope, coordinates or cursor when turning back",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 stable local comparison",
    "find": "p.projectState === first.state && ",
    "replace": "",
    "expect": "a split proposal cannot change identity, scope, coordinates or cursor when turning back",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 stable peer scope",
    "find": " && samePeer(peer, first.peer)",
    "replace": "",
    "expect": "a split proposal cannot change identity, scope, coordinates or cursor when turning back",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 stable proposal revision",
    "find": "if (!final) requirePage(revision === first.revision);",
    "replace": "",
    "expect": "a split proposal cannot change identity, scope, coordinates or cursor when turning back",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 cursor chain on previous page",
    "find": "requirePage(next?.cursor === trail[at + 1].cursor);",
    "replace": "{}",
    "expect": "a split proposal cannot change identity, scope, coordinates or cursor when turning back",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 selected range",
    "find": "id < preview.total && ",
    "replace": "",
    "expect": "a block plan rejects mixed, empty, oversized and out of range selections",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 installed set direction",
    "find": "target.active.includes(id) === undo",
    "replace": "true",
    "expect": "a block plan rejects mixed, empty, oversized and out of range selections",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 active plus selected",
    "find": "undo || ids.length + target.active.length <= 128",
    "replace": "true",
    "expect": "a block plan rejects mixed, empty, oversized and out of range selections",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 nonempty choice",
    "find": "ids.length > 0 && ",
    "replace": "",
    "expect": "a block plan rejects mixed, empty, oversized and out of range selections",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 selection size",
    "find": "ids.length <= 128 &&",
    "replace": "true &&",
    "expect": "a block plan rejects mixed, empty, oversized and out of range selections",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 numeric order",
    "find": ".sort((a, b) => a - b)",
    "replace": ".sort()",
    "expect": "a block plan rejects mixed, empty, oversized and out of range selections",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 freeze the selection",
    "find": "selected: new Map(chosen)",
    "replace": "selected: chosen",
    "expect": "only a complete verified plan for the selected indices and peer can grant one confirmation",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 plan peer",
    "find": "if (plan) requirePage(samePeer(peer, plan.peer));",
    "replace": "",
    "expect": "only a complete verified plan for the selected indices and peer can grant one confirmation",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 plan selected count",
    "find": "p.total === plan.ids.length && ",
    "replace": "",
    "expect": "only a complete verified plan for the selected indices and peer can grant one confirmation",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 no advisory in plan",
    "find": " && p.projectState === undefined",
    "replace": "",
    "expect": "only a complete verified plan for the selected indices and peer can grant one confirmation",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 plan block contributors",
    "find": "chosen.source === b.source && ",
    "replace": "",
    "expect": "only a complete verified plan for the selected indices and peer can grant one confirmation",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 plan before range",
    "find": "b.baseLines === (plan.undo ? chosen.resultLines : chosen.baseLines) &&",
    "replace": "true &&",
    "expect": "only a complete verified plan for the selected indices and peer can grant one confirmation",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 plan after range",
    "find": "b.resultLines === (plan.undo ? chosen.baseLines : chosen.resultLines)",
    "replace": "true",
    "expect": "only a complete verified plan for the selected indices and peer can grant one confirmation",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 no early authorization",
    "find": "const final = plan && !next;",
    "replace": "const final = plan;",
    "expect": "only a complete verified plan for the selected indices and peer can grant one confirmation",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 final revision family",
    "find": "/^blocks-v1-[a-f0-9]{96}$/",
    "replace": "/^(?:blocks|block-page)-v1-[a-f0-9]{96}$/",
    "expect": "only a complete verified plan for the selected indices and peer can grant one confirmation",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 stable final revision",
    "find": "!finalRevision || revision === finalRevision",
    "replace": "true",
    "expect": "only a complete verified plan for the selected indices and peer can grant one confirmation",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 current plan page",
    "find": " && current === page",
    "replace": "",
    "expect": "only a complete verified plan for the selected indices and peer can grant one confirmation",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 spent plan navigation",
    "find": "!sent && Number.isInteger(at)",
    "replace": "Number.isInteger(at)",
    "expect": "only a complete verified plan for the selected indices and peer can grant one confirmation",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 irreversible submission",
    "find": "!sent && current === page",
    "replace": "current === page",
    "expect": "a malformed completion or lost response never reports a successful block change",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 completion peer",
    "find": "samePeer(peer, result.peer) && ",
    "replace": "",
    "expect": "a malformed completion or lost response never reports a successful block change",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 completion without preview",
    "find": "result.preview === undefined && ",
    "replace": "",
    "expect": "a malformed completion or lost response never reports a successful block change",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 one receipt",
    "find": "result.completed.length === 1 && ",
    "replace": "",
    "expect": "a malformed completion or lost response never reports a successful block change",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 only complete is success",
    "find": "result.status === \"complete\" && ",
    "replace": "",
    "expect": "a refused plan or an interrupted write leaves only a fresh review, never a retry",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 confirmed revision echoed",
    "find": "result.revision === revision &&",
    "replace": "true &&",
    "expect": "a refused plan or an interrupted write leaves only a fresh review, never a retry",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 completed exact file",
    "find": "result.completed[0] === file",
    "replace": "true",
    "expect": "a refused plan or an interrupted write leaves only a fresh review, never a retry",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 operator confirmation",
    "find": "revision, confirm: true",
    "replace": "revision, confirm: false",
    "expect": "the block picker keeps sparse visible choices across pages and confirms only the reviewed plan",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 no proposed text in request",
    "find": "const identity = { id, file,",
    "replace": "const identity = { id, file, path,",
    "expect": "the block picker keeps sparse visible choices across pages and confirms only the reviewed plan",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 request selection",
    "find": "{ blocks: plan.ids }",
    "replace": "{ blocks: plan.ids.slice(0, 1) }",
    "expect": "the block picker keeps sparse visible choices across pages and confirms only the reviewed plan",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 send the cursor",
    "find": "{ cursor: start.cursor }",
    "replace": "{}",
    "expect": "the block picker keeps sparse visible choices across pages and confirms only the reviewed plan",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 inverse merged plan",
    "find": "(plan.undo ? \"undo-\" : \"\")",
    "replace": "\"\"",
    "expect": "archived merged blocks bind the contributor, preserve split text and separate installation from undo",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 inverse publication",
    "find": "action: plan.undo ? \"undo\" : \"apply\"",
    "replace": "action: \"apply\"",
    "expect": "archived merged blocks bind the contributor, preserve split text and separate installation from undo",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 write view distinct from plan",
    "find": "view: operation, revision",
    "replace": "view, revision",
    "expect": "archived merged blocks bind the contributor, preserve split text and separate installation from undo",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-blocks.js",
    "name": "GIT2-E4 no empty plan",
    "find": "if (!chosen.size) return;",
    "replace": "",
    "expect": "the block picker keeps sparse visible choices across pages and confirms only the reviewed plan",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-blocks.js",
    "name": "GIT2-E4 literal last line",
    "find": "text.slice(start)))",
    "replace": "text.slice(start, -1)))",
    "expect": "the block picker keeps sparse visible choices across pages and confirms only the reviewed plan",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-blocks.js",
    "name": "GIT2-E4 last page only",
    "find": "if (page.confirm) bar.append",
    "replace": "if (true) bar.append",
    "expect": "the block picker keeps sparse visible choices across pages and confirms only the reviewed plan",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-blocks.js",
    "name": "GIT2-E4 explicit final review",
    "find": "primary(control(\"task.blocks.continue\", () => confirm(page)))",
    "replace": "primary(control(\"task.blocks.continue\", () => page.confirm()))",
    "expect": "the block picker keeps sparse visible choices across pages and confirms only the reviewed plan",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-blocks.js",
    "name": "GIT2-E4 active partial conflict",
    "find": " || target.kind === \"modify\"",
    "replace": "",
    "expect": "the block picker keeps sparse visible choices across pages and confirms only the reviewed plan",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-blocks.js",
    "name": "GIT2-E4 checked indices",
    "find": "if (!input.checked) chosen.delete(block.index);",
    "replace": "if (!input.checked) {}",
    "expect": "the block picker keeps sparse visible choices across pages and confirms only the reviewed plan",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-blocks.js",
    "name": "GIT2-E4 continued text colour",
    "find": "block.offset ? page.lead : undefined",
    "replace": "undefined",
    "expect": "archived merged blocks bind the contributor, preserve split text and separate installation from undo",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-blocks.js",
    "name": "GIT2-E4 source label",
    "find": "source === \"peer\" ? target.other : target.task",
    "replace": "source === \"peer\" ? target.task : target.other",
    "expect": "archived merged blocks bind the contributor, preserve split text and separate installation from undo",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-blocks.js",
    "name": "GIT2-E4 undo reset",
    "find": "chosen.clear(); undo = inverse;",
    "replace": "undo = inverse;",
    "expect": "archived merged blocks bind the contributor, preserve split text and separate installation from undo",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-blocks.js",
    "name": "GIT2-E4 only installed can be undone",
    "find": "target.active.includes(block.index) === undo",
    "replace": "true",
    "expect": "archived merged blocks bind the contributor, preserve split text and separate installation from undo",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-blocks.js",
    "name": "GIT2-E4 merge caution",
    "find": "box.append(list, note(t(\"task.blocks.keep\")));",
    "replace": "box.append(list);",
    "expect": "archived merged blocks bind the contributor, preserve split text and separate installation from undo",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-blocks.js",
    "name": "GIT2-E4 refresh selected checks",
    "find": "input.checked = chosen.has(index);",
    "replace": "input.checked = false;",
    "expect": "archived merged blocks bind the contributor, preserve split text and separate installation from undo",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-blocks.js",
    "name": "GIT2-E4 clear marked blocks",
    "find": "\"task.blocks.clear\", () => { chosen.clear(); sync(); }",
    "replace": "\"task.blocks.clear\", () => { sync(); }",
    "expect": "a confirmed merge applies the frozen selection only after editing, replanning and confirming",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-blocks.js",
    "name": "GIT2-E4 edit a fresh selection",
    "find": "const edit = () => choose(original);",
    "replace": "const edit = () => { chosen.clear(); choose(original); };",
    "expect": "a confirmed merge applies the frozen selection only after editing, replanning and confirming",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-blocks.js",
    "name": "GIT2-E4 inverse effect",
    "find": "page.kind === \"add\" ? \"task.add\"",
    "replace": "page.kind === \"delete\" ? \"task.add\"",
    "expect": "the block picker handles inverse creations and deletions without changing an active view",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-blocks.js",
    "name": "GIT2-E4 disable controls beyond limit",
    "find": "chosen.size >= limit && !input.checked",
    "replace": "false",
    "expect": "the block picker observes the 128 installed block limit, including blocks on other pages",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-blocks.js",
    "name": "GIT2-E4 manual count cap",
    "find": "else if (chosen.size < limit) pick(block);",
    "replace": "else pick(block);",
    "expect": "the block picker observes the 128 installed block limit, including blocks on other pages",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-blocks.js",
    "name": "GIT2-E4 page batch cap",
    "find": "if (remaining.length + chosen.size > limit) return;",
    "replace": "",
    "expect": "the block picker observes the 128 installed block limit, including blocks on other pages",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-blocks.js",
    "name": "GIT2-E4 page limit displayed",
    "find": "!remaining || remaining + chosen.size > limit",
    "replace": "!remaining",
    "expect": "the block picker observes the 128 installed block limit, including blocks on other pages",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-blocks.js",
    "name": "GIT2-E4 full receipt cannot add",
    "find": "installed < 128 && ",
    "replace": "",
    "expect": "the block picker observes the 128 installed block limit, including blocks on other pages",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-blocks.js",
    "name": "GIT2-E4 navigation before inputs",
    "find": "if (page.at || page.next) box.append(navigation(page, preview, control));\n\t\t\tif (!page.total)",
    "replace": "if (!page.total)",
    "expect": "the block picker observes the 128 installed block limit, including blocks on other pages",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-blocks.js",
    "name": "GIT2-E4 merge collision detail",
    "find": "for (const c of merge.conflicts)",
    "replace": "for (const c of merge.conflicts.slice(1))",
    "expect": "merge conflicts explain ranges and do not manufacture a merged action from a path overlap",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-blocks.js",
    "name": "GIT2-E4 no action on empty proposal",
    "find": "if (!page.total) {",
    "replace": "if (false) {",
    "expect": "empty, unavailable and already present proposals remain readable without offering a write",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-blocks.js",
    "name": "GIT2-E4 advisory unavailable",
    "find": "installed < 128 && state !== \"unavailable\" &&",
    "replace": "installed < 128 &&",
    "expect": "empty, unavailable and already present proposals remain readable without offering a write",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-blocks.js",
    "name": "GIT2-E4 unavailable undo",
    "find": "const canUndo = undo && state !== \"unavailable\";",
    "replace": "const canUndo = undo;",
    "expect": "empty, unavailable and already present proposals remain readable without offering a write",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-blocks.js",
    "name": "GIT2-E4 already reflected change",
    "find": "state !== \"already-present\" && ",
    "replace": "",
    "expect": "empty, unavailable and already present proposals remain readable without offering a write",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-blocks.js",
    "name": "GIT2-E4 discard late block read",
    "find": " && picker.contains(root)",
    "replace": "",
    "expect": "a late block response never takes over a reopened picker even on the same thread",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-blocks.js",
    "name": "GIT2-E4 only current screen may confirm",
    "find": " && root === frame",
    "replace": "",
    "expect": "only the current thread and screen may confirm even after translation or dismissal",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-blocks.js",
    "name": "GIT2-E4 detached entry cannot request",
    "find": " || !$(\"picker\").contains(open)",
    "replace": "",
    "expect": "only the current thread and screen may confirm even after translation or dismissal",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-blocks.js",
    "name": "GIT2-E4 focus on an enabled control",
    "find": "(title === \"task.blocks.writing\" ? close : back).focus",
    "replace": "back.focus",
    "expect": "a pending write stays single across language changes and has a usable close control",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-blocks.js",
    "name": "GIT2-E4 disable navigation during write",
    "find": "set(back, \"disabled\", title === \"task.blocks.writing\");",
    "replace": "",
    "expect": "a pending write stays single across language changes and has a usable close control",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-blocks.js",
    "name": "GIT2-E4 no retry after refusal",
    "find": "try { complete = await page.confirm(); } catch { complete = false; }",
    "replace": "try { complete = await page.confirm(); } catch { complete = true; }",
    "expect": "a refused plan or an interrupted write leaves only a fresh review, never a retry",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-blocks.js",
    "name": "GIT2-E4 contributor summary",
    "find": "plan.selected.get(id).source === source",
    "replace": "true",
    "expect": "selecting a page adds only eligible blocks on that page and repeats each contributor at confirmation",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-blocks.js",
    "name": "GIT2-E4 only visible eligible blocks",
    "find": "inputs.has(b.index) && !chosen.has(b.index)",
    "replace": "!chosen.has(b.index)",
    "expect": "selecting a page adds only eligible blocks on that page and repeats each contributor at confirmation",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-workspaces.js",
    "name": "GIT2-E4 screen read invalidation",
    "find": "&& !picker.hidden && picker.contains(origin)",
    "replace": "",
    "expect": "a late list, inspection or summary cannot replace a block review or reopen a dismissed picker",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-workspaces.js",
    "name": "GIT2-E4 late inspection check",
    "find": "if(!current())return;",
    "replace": "",
    "expect": "a late list, inspection or summary cannot replace a block review or reopen a dismissed picker",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-workspaces.js",
    "name": "GIT2-E4 latest navigation read",
    "find": " && lastRead === ticket",
    "replace": "",
    "expect": "when two navigation reads overlap on one screen the latest choice wins",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-workspaces.js",
    "name": "GIT2-E4 discard stale whole response",
    "find": "if(selectedThread()!==thread || !$(\"picker\").contains(confirmation))return;",
    "replace": "if(selectedThread()!==thread)return;",
    "expect": "whole-file callbacks from a discarded confirmation cannot write or replace a new block review",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-workspaces.js",
    "name": "GIT2-E4 discard detached file choices",
    "find": " || !$(\"picker\").contains(box)",
    "replace": "",
    "expect": "a confirmed merge applies the frozen selection only after editing, replanning and confirming",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-workspaces.js",
    "name": "GIT2-E4 whole confirmation must still be visible",
    "find": "if(submitted || selectedThread()!==thread || !$(\"picker\").contains(confirmation))return;",
    "replace": "if(submitted || selectedThread()!==thread)return;",
    "expect": "whole-file callbacks from a discarded confirmation cannot write or replace a new block review",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "desktop/internal/proxy/routes.json",
    "name": "GIT2-E4 task-blocks desktop module",
    "find": "\"/task-blocks.js\",",
    "replace": " ",
    "expect": "forward every file of the page but its document, and no other",
    "tests": [
      "test/desktop-routes.test.ts"
    ]
  },
  {
    "file": "gui/server.ts",
    "name": "GIT2-E4 task-blocks exact path",
    "find": "[\"/task-blocks.js\", { file: new URL(\"page/task-blocks.js\", import.meta.url), type: SCRIPT }],",
    "replace": "",
    "expect": "are the files PAGE serves, each reached from index.html by a static import, and every file of the page's folder",
    "tests": [
      "test/gui-page.test.ts"
    ]
  },
  {
    "file": "desktop/internal/proxy/routes.json",
    "name": "GIT2-E4 task-block-pages desktop module",
    "find": "\"/task-block-pages.js\",",
    "replace": " ",
    "expect": "forward every file of the page but its document, and no other",
    "tests": [
      "test/desktop-routes.test.ts"
    ]
  },
  {
    "file": "gui/server.ts",
    "name": "GIT2-E4 task-block-pages exact path",
    "find": "[\"/task-block-pages.js\", { file: new URL(\"page/task-block-pages.js\", import.meta.url), type: SCRIPT }],",
    "replace": "",
    "expect": "are the files PAGE serves, each reached from index.html by a static import, and every file of the page's folder",
    "tests": [
      "test/gui-page.test.ts"
    ]
  },
  {
    "file": "gui/page/fr.js",
    "name": "GIT2-E4 French project effect",
    "find": "Cette action modifie le projet d’origine. La copie de la session et l’index Git restent inchangés.",
    "replace": "{effect}",
    "expect": "hold the same keys in English and French",
    "tests": [
      "test/gui-words.test.ts"
    ]
  },
  {
    "file": "gui/page/en.js",
    "name": "GIT2-E4 English task provenance",
    "find": "Merge of {task} and {other}",
    "replace": "Merge of {task}",
    "expect": "hold the same keys in English and French",
    "tests": [
      "test/gui-words.test.ts"
    ]
  },
  {
    "file": "gui/page/task-blocks.js",
    "name": "GIT2-E4 literal code direction",
    "find": "const diff = make(\"pre\", { class: \"diff literal\" });",
    "replace": "const diff = make(\"pre\", { class: \"diff\" });",
    "expect": "a continued literal diff wraps long lines without adding line breaks between its colour spans",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/style.css",
    "name": "GIT2-E4 wrap long diff lines",
    "find": "#picker .block-card .diff { padding: 8px 10px; white-space: pre-wrap; overflow-wrap: anywhere;",
    "replace": "#picker .block-card .diff { padding: 8px 10px; white-space: pre-wrap;",
    "expect": "a continued literal diff wraps long lines without adding line breaks between its colour spans",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/style.css",
    "name": "GIT2-E4 no artificial line break",
    "find": "#picker .block-card .diff span { display: inline; }",
    "replace": "",
    "expect": "a continued literal diff wraps long lines without adding line breaks between its colour spans",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-workspaces.js",
    "name": "GIT2-E4 action completion scope",
    "find": "if (current()) await showTaskWorkspaces();",
    "replace": "await showTaskWorkspaces();",
    "expect": "a late task action cannot open a list on a different thread or submit twice",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-workspaces.js",
    "name": "GIT2-E4 late summary check",
    "find": "if (!current()) return;\n const selected =",
    "replace": "const selected =",
    "expect": "a late list, inspection or summary cannot replace a block review or reopen a dismissed picker",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-workspaces.js",
    "name": "GIT2-E4 block navigation changes ownership",
    "find": "openPicker(t(\"task.title\"), [], [t(\"task.listLoading\")]);",
    "replace": "if ($(\"picker\").hidden) openPicker(t(\"task.title\"), [], [t(\"task.listLoading\")]);",
    "expect": "returning to the task list retires a pending block page in either response order",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-workspaces.js",
    "name": "GIT2-E4 archive double click",
    "find": "if (!visible(thread, node)) return;",
    "replace": "",
    "expect": "a late task action cannot open a list on a different thread or submit twice",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-workspaces.js",
    "name": "GIT2-E4 offer fresh inspection on a lost task result",
    "find": "if (current()) unavailable(thread, \"task.actionUnconfirmed\", cause);",
    "replace": "if (current()) throw cause;",
    "expect": "a refused task action offers inspection without replaying the old confirmation",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-workspaces.js",
    "name": "GIT2-E4 keep failed lists usable",
    "find": "if (current()) unavailable(thread, \"task.listFailed\", cause);",
    "replace": "if (current()) throw cause;",
    "expect": "failed task list and review reads leave a fresh route back to the list",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-workspaces.js",
    "name": "GIT2-E4 keep failed reviews usable",
    "find": "if (current()) unavailable(thread, \"task.reviewFailed\", cause);",
    "replace": "if (current()) throw cause;",
    "expect": "failed task list and review reads leave a fresh route back to the list",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-workspaces.js",
    "name": "GIT2-E4 ignore detached refresh",
    "find": "if (visible(thread, sheet)) return showTaskWorkspaces();",
    "replace": "return showTaskWorkspaces();",
    "expect": "failed task list and review reads leave a fresh route back to the list",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-workspaces.js",
    "name": "GIT2-E4 late refusal task.listFailed",
    "find": "if (current()) unavailable(thread, \"task.listFailed\", cause);",
    "replace": "unavailable(thread, \"task.listFailed\", cause);",
    "expect": "late task failures cannot replace a block review or fill its error line",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-workspaces.js",
    "name": "GIT2-E4 late refusal task.reviewFailed",
    "find": "if (current()) unavailable(thread, \"task.reviewFailed\", cause);",
    "replace": "unavailable(thread, \"task.reviewFailed\", cause);",
    "expect": "late task failures cannot replace a block review or fill its error line",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-workspaces.js",
    "name": "GIT2-E4 late refusal task.actionUnconfirmed",
    "find": "if (current()) unavailable(thread, \"task.actionUnconfirmed\", cause);",
    "replace": "unavailable(thread, \"task.actionUnconfirmed\", cause);",
    "expect": "late task failures cannot replace a block review or fill its error line",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-workspaces.js",
    "name": "GIT2-E integration visible inspection refusal",
    "find": "if (current()) unavailable(thread, \"task.inspectFailed\", cause);",
    "replace": "if (current()) throw cause;",
    "expect": "a refused inspection reports the failure inside the picker and refreshes the list without a write",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-workspaces.js",
    "name": "GIT2-E4 late inspection refusal",
    "find": "if (current()) unavailable(thread, \"task.inspectFailed\", cause);",
    "replace": "unavailable(thread, \"task.inspectFailed\", cause);",
    "expect": "late task failures cannot replace a block review or fill its error line",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/settings.js",
    "name": "GIT2-E4 draft belongs to the translated panel",
    "find": " || pickerAgain !== redraw",
    "replace": "",
    "expect": "translating task IDs keeps them in the same list and never copies them into Rename",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-workspaces.js",
    "name": "GIT2-E4 translate task list locally",
    "find": "keepPicker(draw);",
    "replace": "keepPicker(showTaskWorkspaces);",
    "expect": "translating task IDs keeps them in the same list and never copies them into Rename",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 never accept a confirmation from page data",
    "find": "p.confirm === undefined && ",
    "replace": "",
    "expect": "the page reader rejects an unrelated or malformed proposal before rendering text",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-block-pages.js",
    "name": "GIT2-E4 reject invalid UTF-8 fragments",
    "find": "!/[\\uD800-\\uDFFF]/u.test(b.text) && ",
    "replace": "",
    "expect": "the page reader rejects an unrelated or malformed proposal before rendering text",
    "tests": [
      "test/gui-task-blocks.test.ts"
    ]
  },
  {
    "file": "carrier/product/control_linux_amd64.go",
    "name": "GIT2-E3 dedicated operation",
    "find": "request.Blocks != nil && (request.Operation != \"task-review\" ||",
    "replace": "request.Blocks != nil && (",
    "expect": "TestControllerTaskBlocksUseDedicatedEnvelope",
    "runner": "go"
  },
  {
    "file": "carrier/product/control_linux_amd64.go",
    "name": "GIT2-E3 separate pages from decisions",
    "find": " || request.Preview != nil || request.Action",
    "replace": " || request.Action",
    "expect": "TestControllerTaskBlocksUseDedicatedEnvelope",
    "runner": "go"
  },
  {
    "file": "carrier/product/control_linux_amd64.go",
    "name": "GIT2-E3 block control verbs",
    "find": "request.Action != \"review\" && request.Action != \"apply\" && request.Action != \"undo\"",
    "replace": "request.Action == \"delete\"",
    "expect": "TestControllerTaskBlocksUseDedicatedEnvelope",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_blocks_linux_amd64.go",
    "name": "GIT2-E3 native preview exclusion",
    "find": "q.Preview != nil || q.Files != nil",
    "replace": "q.Files != nil",
    "expect": "TestTaskBlocksNativeGrammar",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_blocks_linux_amd64.go",
    "name": "GIT2-E3 native file list exclusion",
    "find": "q.Files != nil || ",
    "replace": "",
    "expect": "TestTaskBlocksNativeGrammar",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_blocks_linux_amd64.go",
    "name": "GIT2-E3 native operation context",
    "find": " || !digest384(r.Context)",
    "replace": "",
    "expect": "TestTaskBlocksNativeGrammar",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_blocks_linux_amd64.go",
    "name": "GIT2-E3 native file spelling",
    "find": " || strings.ToLower(r.File) != r.File",
    "replace": "",
    "expect": "TestTaskBlocksNativeGrammar",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_blocks_linux_amd64.go",
    "name": "GIT2-E3 native selection minimum",
    "find": "len(r.Indices) == 0 || ",
    "replace": "",
    "expect": "TestTaskBlocksNativeGrammar",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_blocks_linux_amd64.go",
    "name": "GIT2-E3 native selection maximum",
    "find": "len(r.Indices) > maxPageBlocks",
    "replace": "len(r.Indices) > maxPageBlocks+1",
    "expect": "TestTaskBlocksNativeGrammar",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_blocks_linux_amd64.go",
    "name": "GIT2-E3 native sorted unique set",
    "find": "index <= prior",
    "replace": "index < prior",
    "expect": "TestTaskBlocksNativeGrammar",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_blocks_linux_amd64.go",
    "name": "GIT2-E3 native index limit",
    "find": "index >= maxTaskLines",
    "replace": "index > maxTaskLines",
    "expect": "TestTaskBlocksNativeGrammar",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_blocks_linux_amd64.go",
    "name": "GIT2-E3 different archived slot",
    "find": "other == self",
    "replace": "other == self && false",
    "expect": "TestTaskBlocksNativeGrammar",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_blocks_linux_amd64.go",
    "name": "GIT2-E3 native partner file",
    "find": "!reviewHash(r.Peer.File) || ",
    "replace": "",
    "expect": "TestTaskBlocksNativeGrammar",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_blocks_linux_amd64.go",
    "name": "GIT2-E3 read only plan",
    "find": "return !q.Confirm && q.Revision == \"\"",
    "replace": "return q.Revision == \"\"",
    "expect": "TestTaskBlocksNativeGrammar",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_blocks_linux_amd64.go",
    "name": "GIT2-E3 fresh planning request",
    "find": "return !q.Confirm && q.Revision == \"\"",
    "replace": "return !q.Confirm",
    "expect": "TestTaskBlocksNativeGrammar",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_blocks_linux_amd64.go",
    "name": "GIT2-E3 match direction",
    "find": "q.Action == \"apply\" && !r.Undo",
    "replace": "q.Action == \"apply\"",
    "expect": "TestTaskBlocksNativeGrammar",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_blocks_linux_amd64.go",
    "name": "GIT2-E3 explicit block confirmation",
    "find": " && q.Confirm && r.Cursor",
    "replace": " && r.Cursor",
    "expect": "TestTaskBlocksNativeGrammar",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_blocks_linux_amd64.go",
    "name": "GIT2-E3 confirmation has no cursor",
    "find": " && r.Cursor == \"\" && ok",
    "replace": " && ok",
    "expect": "TestTaskBlocksNativeGrammar",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_blocks_linux_amd64.go",
    "name": "GIT2-E3 confirmation namespace",
    "find": "&& ok && digest384(digest)",
    "replace": "&& (ok || digest384(digest))",
    "expect": "TestTaskBlocksNativeGrammar",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_blocks_linux_amd64.go",
    "name": "GIT2-E3 operator context binding",
    "find": "src.revision, r.Context, r.mode()",
    "replace": "src.revision, r.mode()",
    "expect": "TestTaskBlocksConfirmationScope",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_blocks_linux_amd64.go",
    "name": "GIT2-E3 primary policy binding",
    "find": "q.ID, q.Project, q.Access, src.revision",
    "replace": "q.ID, q.Project, src.revision",
    "expect": "TestTaskBlocksConfirmationScope",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_blocks_linux_amd64.go",
    "name": "GIT2-E3 live identity binding",
    "find": "r.Indices, live.version, sha512.Sum384(live.data)",
    "replace": "r.Indices, sha512.Sum384(live.data)",
    "expect": "TestTaskBlocksConfirmationScope",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_blocks_linux_amd64.go",
    "name": "GIT2-E3 require exact plan",
    "find": "if out.Revision != q.Revision {",
    "replace": "if false {",
    "expect": "TestTaskBlocksConfirmationScope",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_blocks_linux_amd64.go",
    "name": "GIT2-E3 block writer lease",
    "find": "held, err := reserveOriginal(project, &c)",
    "replace": "held, err := (*os.File)(nil),error(nil)",
    "expect": "TestTaskBlocksConfirmationScope",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_blocks_linux_amd64.go",
    "name": "GIT2-E3 bind approved sibling",
    "find": "peer = TaskReviewRequest{ID: ref.ID",
    "replace": "peer = TaskReviewRequest{ID: q.ID",
    "expect": "TestTaskBlocksPairedAndArchive",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_blocks_linux_amd64.go",
    "name": "GIT2-E3 block contributor",
    "find": "page.Blocks[i].Source = d.fragments[block.Index].source",
    "replace": "page.Blocks[i].Source = \"primary\"",
    "expect": "TestTaskBlocksPairedAndArchive",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_blocks_linux_amd64.go",
    "name": "GIT2-E3 active mode",
    "find": "active && old.merged != (r.Peer != nil)",
    "replace": "active && old.merged == (r.Peer != nil)",
    "expect": "TestTaskBlocksPairedAndArchive",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_blocks_linux_amd64.go",
    "name": "GIT2-E3 nonconflicting merge",
    "find": "plan.report.Status != \"clean\"",
    "replace": "plan.report.Status == \"clean\"",
    "expect": "TestTaskBlocksPairedAndArchive",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_blocks_linux_amd64.go",
    "name": "GIT2-E3 confirm inverse effect",
    "find": "c.before, c.after = c.after, c.before",
    "replace": "c.before = c.after",
    "expect": "TestTaskBlocksPairedAndArchive",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_blocks_linux_amd64.go",
    "name": "GIT2-E3 stable proposal labels",
    "find": "page.Blocks[i].Index = r.Indices[block.Index]",
    "replace": "page.Blocks[i].Index = block.Index",
    "expect": "TestTaskBlocksPagesAndLargeInputs",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_blocks_linux_amd64.go",
    "name": "GIT2-E3 withhold intermediate receipt",
    "find": "if out.Preview.Next != \"\" {",
    "replace": "if false {",
    "expect": "TestTaskBlocksPagesAndLargeInputs",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_blocks_linux_amd64.go",
    "name": "GIT2-E3 independent page revision",
    "find": "previewStamp(\"task-block-page-v1\", key)",
    "replace": "previewStamp(\"task-block-confirm-v1\", key)",
    "expect": "TestTaskBlocksPagesAndLargeInputs",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_blocks_linux_amd64.go",
    "name": "GIT2-E3 inverse creation header",
    "find": "kind = \"delete\"",
    "replace": "kind = \"add\"",
    "expect": "TestTaskBlocksCreateAndDelete",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_blocks_linux_amd64.go",
    "name": "GIT2-E3 observe existing addition",
    "find": "observeProject(project, &c, active)",
    "replace": "observeProject(project, &c, false)",
    "expect": "TestTaskBlocksCreateAndDelete",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_blocks_linux_amd64.go",
    "name": "GIT2-E3 preserve active whole file receipt",
    "find": "r.Undo || holdsOriginal(previous)",
    "replace": "r.Undo || !holdsOriginal(previous)",
    "expect": "TestTaskBlocksCreateAndDelete",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_blocks_linux_amd64.go",
    "name": "GIT2-E3 retain earlier seal",
    "find": "intent.Prior = old.prior()",
    "replace": "intent.Prior = \"\"",
    "expect": "TestTaskBlocksPreserveInterruptedTransition",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_blocks_linux_amd64.go",
    "name": "GIT2-E3 retain earlier positions",
    "find": "intent.Positions = old.positions",
    "replace": "intent.Positions = change.next.positions",
    "expect": "TestTaskBlocksPreserveInterruptedTransition",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_blocks_linux_amd64.go",
    "name": "GIT2-E3 mark paired intent",
    "find": "intent.Peer, _, _ = strings.Cut(r.Peer.ID, \".\")",
    "replace": "intent.Peer = \"\"",
    "expect": "TestTaskBlocksPreserveInterruptedTransition",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_blocks_linux_amd64.go",
    "name": "GIT2-E3 write durable intent",
    "find": "receipts[c.ID] = intent.encode()",
    "replace": "receipts[c.ID] = finalReceipt(c.host)",
    "expect": "TestTaskBlocksPreserveInterruptedTransition",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_blocks_linux_amd64.go",
    "name": "GIT2-E3 advertise uncertain effect",
    "find": "if started {",
    "replace": "if started && false {",
    "expect": "TestTaskBlocksPreserveInterruptedTransition",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_blocks_linux_amd64.go",
    "name": "GIT2-E3 check final journal",
    "find": "if err = save(); err != nil {",
    "replace": "if err = save(); false {",
    "expect": "TestTaskBlocksPreserveInterruptedTransition",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_blocks_linux_amd64.go",
    "name": "GIT2-E3 require regular input",
    "find": "input.state != \"present\"",
    "replace": "input.state == \"never\"",
    "expect": "TestTaskBlocksDenyMetadataAndPeers",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_block_plan_linux_amd64.go",
    "name": "GIT2-E3 private preimage gap",
    "find": "gap := pos[1] - len(restored)",
    "replace": "gap := pos[1]",
    "expect": "TestTaskBlocksTransitionOracle",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_block_plan_linux_amd64.go",
    "name": "GIT2-E3 existing range shift",
    "find": "if r.Undo || !selected {",
    "replace": "if r.Undo {",
    "expect": "TestTaskBlocksTransitionOracle",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_block_plan_linux_amd64.go",
    "name": "GIT2-E3 residual active indices",
    "find": "if !selected || !r.Undo {",
    "replace": "if !selected {",
    "expect": "TestTaskBlocksTransitionOracle",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_block_plan_linux_amd64.go",
    "name": "GIT2-E3 copy intervening lines",
    "find": "lines[at:start]...)\n\t\tnext :=",
    "replace": "lines[start:start]...)\n\t\tnext :=",
    "expect": "TestTaskBlocksTransitionOracle",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_block_plan_linux_amd64.go",
    "name": "GIT2-E3 retain file tail",
    "find": "output = append(output, lines[at:]...)",
    "replace": "output = append(output, lines[len(lines):]...)",
    "expect": "TestTaskBlocksTransitionOracle",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_block_plan_linux_amd64.go",
    "name": "GIT2-E3 reverse splices",
    "find": "fragment.inserted, fragment.removed = fragment.removed, fragment.inserted",
    "replace": "fragment.inserted = fragment.removed",
    "expect": "TestTaskBlocksTransitionOracle",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_block_plan_linux_amd64.go",
    "name": "GIT2-E3 line offsets account for local resizing",
    "find": "shift += h.limit - h.next - (h.end - h.start)",
    "replace": "shift += h.limit - h.next",
    "expect": "TestTaskBlocksPreserveLocalEdits",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_block_plan_linux_amd64.go",
    "name": "GIT2-E3 selected hunk coordinates",
    "find": "next := len(output)",
    "replace": "next := start",
    "expect": "TestTaskBlocksPreserveLocalEdits",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_block_plan_linux_amd64.go",
    "name": "GIT2-E3 reverse only installed blocks",
    "find": "if chosen != len(r.Indices) {",
    "replace": "if chosen == 0 {",
    "expect": "TestTaskBlocksPreserveLocalEdits",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_block_plan_linux_amd64.go",
    "name": "GIT2-E3 hunk reports no context",
    "find": "emitLines(w, \"-\", f.removed)",
    "replace": "emitLines(w, \" \", f.removed)",
    "expect": "TestTaskBlocksPreserveLocalEdits",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_block_plan_linux_amd64.go",
    "name": "GIT2-E3 local insertion boundary",
    "find": "if intersects(e, h) {",
    "replace": "if e.start < h.end && h.start < e.end {",
    "expect": "TestTaskBlocksConflictsAreSelective",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_block_plan_linux_amd64.go",
    "name": "GIT2-E3 exact installed seal",
    "find": " || b.digest != p.seal(b, live.version, live.data, original)",
    "replace": "",
    "expect": "TestTaskBlocksLedgerIntegrity",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_block_plan_linux_amd64.go",
    "name": "GIT2-E3 seal action binding",
    "find": "b.target, b.merged, b.undo, b.positions",
    "replace": "b.target, b.merged, b.positions",
    "expect": "TestTaskBlocksLedgerIntegrity",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_block_plan_linux_amd64.go",
    "name": "GIT2-E3 seal live identity",
    "find": "b.positions, version, sha512.Sum384(installed)",
    "replace": "b.positions, sha512.Sum384(installed)",
    "expect": "TestTaskBlocksConfirmationScope",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_block_plan_linux_amd64.go",
    "name": "GIT2-E3 human ambiguity",
    "find": " || !stableEdits(human)",
    "replace": "",
    "expect": "TestTaskBlocksRejectAmbiguityAndOversize",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_block_plan_linux_amd64.go",
    "name": "GIT2-E3 single proposal ambiguity",
    "find": " || !p.aligned && !stableEdits(doc)",
    "replace": "",
    "expect": "TestTaskBlocksRejectAmbiguityAndOversize",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_block_plan_linux_amd64.go",
    "name": "GIT2-E3 partial line budget",
    "find": "len(output) > maxTaskLines",
    "replace": "len(output) > 2*maxTaskLines",
    "expect": "TestTaskBlocksRejectAmbiguityAndOversize",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_block_plan_linux_amd64.go",
    "name": "GIT2-E3 partial byte budget",
    "find": "size > maxTaskFile",
    "replace": "size > 2*maxTaskFile",
    "expect": "TestTaskBlocksRejectAmbiguityAndOversize",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_block_plan_linux_amd64.go",
    "name": "GIT2-E3 cumulative receipt cap",
    "find": "len(union)+len(r.Indices) > maxPageBlocks",
    "replace": "len(union)+len(r.Indices) >= maxPageBlocks",
    "expect": "TestTaskBlocksAtBothLimits",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_block_receipts_linux_amd64.go",
    "name": "GIT2-E3 receipt canonical encoding",
    "find": "if b.encode() != value {",
    "replace": "if false {",
    "expect": "TestTaskBlocksReceiptCapacityAndSyntax",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_block_receipts_linux_amd64.go",
    "name": "GIT2-E3 receipt positions strictly increase",
    "find": "p[0] <= previous",
    "replace": "p[0] < previous",
    "expect": "TestTaskBlocksReceiptCapacityAndSyntax",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_block_receipts_linux_amd64.go",
    "name": "GIT2-E3 receipt positions ordered on disk",
    "find": "p[1] < offset",
    "replace": "p[1] < offset && false",
    "expect": "TestTaskBlocksReceiptCapacityAndSyntax",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_block_receipts_linux_amd64.go",
    "name": "GIT2-E3 receipt position limit",
    "find": "p[1] > maxTaskLines",
    "replace": "p[1] > maxTaskLines+1",
    "expect": "TestTaskBlocksReceiptCapacityAndSyntax",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_block_receipts_linux_amd64.go",
    "name": "GIT2-E3 receipt index limit",
    "find": "p[0] >= maxTaskLines",
    "replace": "p[0] > maxTaskLines",
    "expect": "TestTaskBlocksReceiptCapacityAndSyntax",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_block_receipts_linux_amd64.go",
    "name": "GIT2-E3 receipt entry count",
    "find": "len(positions) > maxPageBlocks",
    "replace": "len(positions) > maxPageBlocks+1",
    "expect": "TestTaskBlocksReceiptCapacityAndSyntax",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_block_receipts_linux_amd64.go",
    "name": "GIT2-E3 receipt file quota",
    "find": "len(next) > maxReceipts",
    "replace": "len(next) >= maxReceipts",
    "expect": "TestTaskBlocksReceiptCapacityAndSyntax",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_block_receipts_linux_amd64.go",
    "name": "GIT2-E3 reserve space for later undo",
    "find": "next[k] = b.largestIntent().encode()",
    "replace": "next[k] = b.encode()",
    "expect": "TestTaskBlocksReceiptCapacityAndSyntax",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_block_receipts_linux_amd64.go",
    "name": "GIT2-E3 enforce receipt byte ceiling",
    "find": "len(body)+extra <= maxReceiptBytes",
    "replace": "len(body)+extra <= maxReceiptBytes*2",
    "expect": "TestTaskBlocksReceiptCapacityAndSyntax",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_block_receipts_linux_amd64.go",
    "name": "GIT2-E3 pending partner spelling",
    "find": "i.Peer != \"\" && !validTaskID(i.Peer) || ",
    "replace": "",
    "expect": "TestTaskBlocksReceiptCapacityAndSyntax",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_block_receipts_linux_amd64.go",
    "name": "GIT2-E3 pending operation kind",
    "find": "i.Action != \"apply\" && i.Action != \"undo\" || ",
    "replace": "",
    "expect": "TestTaskBlocksReceiptCapacityAndSyntax",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_block_receipts_linux_amd64.go",
    "name": "GIT2-E3 pending position membership",
    "find": "if n != len(i.Selected) {",
    "replace": "if n > len(i.Selected) {",
    "expect": "TestTaskBlocksReceiptCapacityAndSyntax",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_block_receipts_linux_amd64.go",
    "name": "GIT2-E3 pending prior seal syntax",
    "find": "!digest384(i.Prior[2:]) || ",
    "replace": "",
    "expect": "TestTaskBlocksReceiptCapacityAndSyntax",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_block_receipts_linux_amd64.go",
    "name": "GIT2-E3 pending tag spelling",
    "find": "hex.DecodeString(i.Tag); err != nil",
    "replace": "hex.DecodeString(i.Tag); err != nil && false",
    "expect": "TestTaskBlocksReceiptCapacityAndSyntax",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_block_receipts_linux_amd64.go",
    "name": "GIT2-E3 previous blocks after interruption",
    "find": "i.Action == \"undo\" || !slices.Contains(i.Selected, p[0])",
    "replace": "!slices.Contains(i.Selected, p[0])",
    "expect": "TestTaskBlocksPreserveInterruptedTransition",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_block_receipts_linux_amd64.go",
    "name": "GIT2-E3 retain pending indices",
    "find": "c.PendingBlocks = i.Selected",
    "replace": "c.PendingBlocks = nil",
    "expect": "TestTaskBlocksPreserveInterruptedTransition",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_review_linux_amd64.go",
    "name": "GIT2-E3 duplicate journal keys",
    "find": "if !bytes.Equal(data, canonical) {",
    "replace": "if !bytes.Equal(data, canonical) && false {",
    "expect": "TestTaskBlocksLedgerIntegrity",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_review_linux_amd64.go",
    "name": "GIT2-E3 internal occupancy metadata",
    "find": "row.Held = holdsOriginal(receipts[row.ID])",
    "replace": "row.Held = false",
    "expect": "TestTaskBlocksPreserveLocalEdits",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_review_linux_amd64.go",
    "name": "GIT2-E3 summarize active blocks",
    "find": "b.describe(row)",
    "replace": "row.State=\"undo\"; _=b",
    "expect": "TestTaskBlocksPreserveLocalEdits",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_review_linux_amd64.go",
    "name": "GIT2-E3 whole file target interlock",
    "find": "if err := v.checkTaskOwners(ctx, q.ID, targets, \"\"); err != nil {",
    "replace": "if err := v.checkTaskOwners(ctx, q.ID, targets, \"\"); err != nil && false {",
    "expect": "TestTaskBlocksNestedDeletionAliases",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_review_linux_amd64.go",
    "name": "GIT2-E3 preserve installed deletion address",
    "find": "receipts[key] = deletionReceipt(row.Path, installed)",
    "replace": "receipts[key] = stamp(installed)",
    "expect": "TestTaskBlocksNestedDeletionAliases",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_review_linux_amd64.go",
    "name": "GIT2-E3 honor exact absent target",
    "find": "&& !sameDeletion {",
    "replace": "&& sameDeletion {",
    "expect": "TestTaskBlocksNestedDeletionAliases",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/maintenance_linux_amd64.go",
    "name": "GIT2-E3 retain peer on unresolved publication",
    "find": "action == \"inspect\" || action == \"delete-archive\"",
    "replace": "action == \"inspect\"",
    "expect": "TestTaskBlocksPreserveInterruptedTransition",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/maintenance_linux_amd64.go",
    "name": "GIT2-E3 show retained partner on inspection",
    "find": "action == \"inspect\" || action == \"delete-archive\"",
    "replace": "action == \"delete-archive\"",
    "expect": "TestTaskBlocksPreserveInterruptedTransition",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_block_ownership_linux_amd64.go",
    "name": "GIT2-E3 protect active blocks across runs",
    "find": "if targets[b.target] {",
    "replace": "if targets[b.target] && false {",
    "expect": "TestTaskBlocksExclusiveAcrossLaunches",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_block_ownership_linux_amd64.go",
    "name": "GIT2-E3 protect archive owners",
    "find": "{\"archives\", archives}",
    "replace": "{\"archives\", archives[:0]}",
    "expect": "TestTaskBlocksExclusiveAcrossLaunches",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_block_ownership_linux_amd64.go",
    "name": "GIT2-E3 protect exact whole file installation",
    "find": "if c.host.Exists {",
    "replace": "if !c.host.Exists {",
    "expect": "TestTaskBlocksExclusiveAcrossLaunches",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_block_ownership_linux_amd64.go",
    "name": "GIT2-E3 protect targeted deletion",
    "find": "if targets[value] {",
    "replace": "if targets[value] && false {",
    "expect": "TestTaskBlocksNestedDeletionAliases",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_block_ownership_linux_amd64.go",
    "name": "GIT2-E3 protect old aliases",
    "find": "if path.Base(name) != path.Base(c.Path) {",
    "replace": "if name != c.Path {",
    "expect": "TestTaskBlocksNestedDeletionAliases",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_block_ownership_linux_amd64.go",
    "name": "GIT2-E3 bind the final component",
    "find": "path.Base(c.Path))",
    "replace": "\"any\")",
    "expect": "TestTaskBlocksNestedDeletionAliases",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_block_ownership_linux_amd64.go",
    "name": "GIT2-E3 preserve unresolved partner",
    "find": "retiring != \"\" && retiring == i.Peer || ",
    "replace": "",
    "expect": "TestTaskBlocksPreserveInterruptedTransition",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_block_ownership_linux_amd64.go",
    "name": "GIT2-E3 block second writer during recovery",
    "find": " || targets[i.Target]",
    "replace": "",
    "expect": "TestTaskBlocksPreserveInterruptedTransition",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_block_ownership_linux_amd64.go",
    "name": "GIT2-E3 protect targeted file intent",
    "find": "if targets[parts[2]] {",
    "replace": "if targets[parts[2]] && false {",
    "expect": "TestTaskBlocksWholeFileIntentInterlock",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_block_ownership_linux_amd64.go",
    "name": "GIT2-E3 protect historical intention",
    "find": "} else if !checkedLegacy {",
    "replace": "} else if !checkedLegacy && false {",
    "expect": "TestTaskBlocksWholeFileIntentInterlock",
    "runner": "go"
  },
  {
    "file": "supervisor/task-service.ts",
    "name": "GIT2-E3 block array nonempty",
    "find": "||!input.blocks.length||",
    "replace": "||",
    "expect": "block plans and confirmations share a closed canonical CLI and GUI grammar",
    "tests": [
      "test/task-blocks.test.ts"
    ]
  },
  {
    "file": "supervisor/task-service.ts",
    "name": "GIT2-E3 block array cap",
    "find": "input.blocks.length>128",
    "replace": "input.blocks.length>129",
    "expect": "block plans and confirmations share a closed canonical CLI and GUI grammar",
    "tests": [
      "test/task-blocks.test.ts"
    ]
  },
  {
    "file": "supervisor/task-service.ts",
    "name": "GIT2-E3 reject negative zero",
    "find": "||Object.is(n,-0)",
    "replace": "",
    "expect": "block plans and confirmations share a closed canonical CLI and GUI grammar",
    "tests": [
      "test/task-blocks.test.ts"
    ]
  },
  {
    "file": "supervisor/task-service.ts",
    "name": "GIT2-E3 require integer indices",
    "find": "!Number.isSafeInteger(n)||",
    "replace": "",
    "expect": "block plans and confirmations share a closed canonical CLI and GUI grammar",
    "tests": [
      "test/task-blocks.test.ts"
    ]
  },
  {
    "file": "supervisor/task-service.ts",
    "name": "GIT2-E3 sorted unique choices",
    "find": "n<=(blocks.at(-1)??-1)",
    "replace": "n<(blocks.at(-1)??-1)",
    "expect": "block plans and confirmations share a closed canonical CLI and GUI grammar",
    "tests": [
      "test/task-blocks.test.ts"
    ]
  },
  {
    "file": "supervisor/task-service.ts",
    "name": "GIT2-E3 selection index ceiling",
    "find": "n>=65536",
    "replace": "n>65536",
    "expect": "block plans and confirmations share a closed canonical CLI and GUI grammar",
    "tests": [
      "test/task-blocks.test.ts"
    ]
  },
  {
    "file": "supervisor/task-service.ts",
    "name": "GIT2-E3 plan input closed",
    "find": "if(keys===\"action,blocks,file,id,view\")",
    "replace": "if(!cursor)",
    "expect": "block plans and confirmations share a closed canonical CLI and GUI grammar",
    "tests": [
      "test/task-blocks.test.ts"
    ]
  },
  {
    "file": "supervisor/task-service.ts",
    "name": "GIT2-E3 write input closed",
    "find": "||keys!==\"action,blocks,confirm,file,id,revision,view\"",
    "replace": "",
    "expect": "block plans and confirmations share a closed canonical CLI and GUI grammar",
    "tests": [
      "test/task-blocks.test.ts"
    ]
  },
  {
    "file": "supervisor/task-service.ts",
    "name": "GIT2-E3 operator confirmation required",
    "find": "||confirm!==true||typeof revision!==\"string\"||!blockConfirmation",
    "replace": "||typeof revision!==\"string\"||!blockConfirmation",
    "expect": "block plans and confirmations share a closed canonical CLI and GUI grammar",
    "tests": [
      "test/task-blocks.test.ts"
    ]
  },
  {
    "file": "supervisor/task-service.ts",
    "name": "GIT2-E3 suppress other revision scopes",
    "find": "||!blockConfirmation.test(revision)",
    "replace": "",
    "expect": "block plans and confirmations share a closed canonical CLI and GUI grammar",
    "tests": [
      "test/task-blocks.test.ts"
    ]
  },
  {
    "file": "supervisor/task-service.ts",
    "name": "GIT2-E3 write operation mode",
    "find": "||(view!==\"blocks\"&&view!==\"merged-blocks\")",
    "replace": "",
    "expect": "block plans and confirmations share a closed canonical CLI and GUI grammar",
    "tests": [
      "test/task-blocks.test.ts"
    ]
  },
  {
    "file": "supervisor/public-start.ts",
    "name": "GIT2-E3 canonical CLI indices",
    "find": "!/^(?:0|[1-9]\\d{0,4})$/.test(n)",
    "replace": "!/^\\d+$/.test(n)",
    "expect": "block plans and confirmations share a closed canonical CLI and GUI grammar",
    "tests": [
      "test/task-blocks.test.ts"
    ]
  },
  {
    "file": "supervisor/public-start.ts",
    "name": "GIT2-E3 review has no confirmation",
    "find": "if(confirmation||args.length!==7",
    "replace": "if(args.length!==7",
    "expect": "block plans and confirmations share a closed canonical CLI and GUI grammar",
    "tests": [
      "test/task-blocks.test.ts"
    ]
  },
  {
    "file": "supervisor/public-start.ts",
    "name": "GIT2-E3 writable flag gate",
    "find": "if(!confirmation||args.length!==8)",
    "replace": "if(args.length!==8)",
    "expect": "block plans and confirmations share a closed canonical CLI and GUI grammar",
    "tests": [
      "test/task-blocks.test.ts"
    ]
  },
  {
    "file": "supervisor/public-start.ts",
    "name": "GIT2-E3 confirmation argument count",
    "find": "if(!confirmation||args.length!==8)",
    "replace": "if(!confirmation)",
    "expect": "block plans and confirmations share a closed canonical CLI and GUI grammar",
    "tests": [
      "test/task-blocks.test.ts"
    ]
  },
  {
    "file": "supervisor/task-service.ts",
    "name": "GIT2-E3 bind page to selected ordinals",
    "find": "selected?selected[index]:index",
    "replace": "index",
    "expect": "block plans verify selection, native scope, page boundaries and permissions",
    "tests": [
      "test/task-blocks.test.ts"
    ]
  },
  {
    "file": "supervisor/task-service.ts",
    "name": "GIT2-E3 selected count on page",
    "find": "if(selected&&p.total!==selected.length)return false;",
    "replace": "",
    "expect": "block plans verify selection, native scope, page boundaries and permissions",
    "tests": [
      "test/task-blocks.test.ts"
    ]
  },
  {
    "file": "supervisor/task-service.ts",
    "name": "GIT2-E3 planned status",
    "find": "report.status!==\"plan\"||",
    "replace": "",
    "expect": "block plans verify selection, native scope, page boundaries and permissions",
    "tests": [
      "test/task-blocks.test.ts"
    ]
  },
  {
    "file": "supervisor/task-service.ts",
    "name": "GIT2-E3 read pages hide write revision",
    "find": "p.next?/^block-page-v1-[a-f0-9]{96}$/:blockConfirmation",
    "replace": "blockConfirmation",
    "expect": "block plans verify selection, native scope, page boundaries and permissions",
    "tests": [
      "test/task-blocks.test.ts"
    ]
  },
  {
    "file": "supervisor/task-service.ts",
    "name": "GIT2-E3 paginate in the selected order",
    "find": "Cursor:op.cursor??\"\"}},{...op,...page}",
    "replace": "Cursor:\"\"}},{...op,...page}",
    "expect": "block plans verify selection, native scope, page boundaries and permissions",
    "tests": [
      "test/task-blocks.test.ts"
    ]
  },
  {
    "file": "supervisor/task-service.ts",
    "name": "GIT2-E3 confirmation receipt revision",
    "find": "||report.revision!==page.revision",
    "replace": "",
    "expect": "block writes require an exact native receipt inside the review transaction",
    "tests": [
      "test/task-blocks.test.ts"
    ]
  },
  {
    "file": "supervisor/task-service.ts",
    "name": "GIT2-E3 confirmation receipt file",
    "find": "!same(report.completed,[page.file])",
    "replace": "report.completed.length!==1",
    "expect": "block writes require an exact native receipt inside the review transaction",
    "tests": [
      "test/task-blocks.test.ts"
    ]
  },
  {
    "file": "supervisor/task-service.ts",
    "name": "GIT2-E3 disallow uncertainty on success",
    "find": "||report.uncertain!==undefined)return refused();",
    "replace": " )return refused();",
    "expect": "block writes require an exact native receipt inside the review transaction",
    "tests": [
      "test/task-blocks.test.ts"
    ]
  },
  {
    "file": "supervisor/task-service.ts",
    "name": "GIT2-E3 uncertain identity",
    "find": "||report.uncertain!==undefined&&report.uncertain!==page.file",
    "replace": "",
    "expect": "block writes require an exact native receipt inside the review transaction",
    "tests": [
      "test/task-blocks.test.ts"
    ]
  },
  {
    "file": "supervisor/task-service.ts",
    "name": "GIT2-E3 no completion on partial write",
    "find": "report.status!==\"partial\"||report.completed.length||",
    "replace": "report.status!==\"partial\"||",
    "expect": "block writes require an exact native receipt inside the review transaction",
    "tests": [
      "test/task-blocks.test.ts"
    ]
  },
  {
    "file": "supervisor/task-service.ts",
    "name": "GIT2-E3 private confirmation payload",
    "find": "Revision:op.revision,Blocks,Confirm:op.confirm",
    "replace": "Revision:op.revision,Blocks,Confirm:false",
    "expect": "block writes require an exact native receipt inside the review transaction",
    "tests": [
      "test/task-blocks.test.ts"
    ]
  },
  {
    "file": "supervisor/task-service.ts",
    "name": "GIT2-E3 closed confirmation reply",
    "find": "!onlyFields(report,fields)||",
    "replace": "",
    "expect": "block writes require an exact native receipt inside the review transaction",
    "tests": [
      "test/task-blocks.test.ts"
    ]
  },
  {
    "file": "supervisor/task-service.ts",
    "name": "GIT2-E3 combined inverse direction",
    "find": "||op.view===\"undo-merged-blocks\";\n    const Blocks",
    "replace": ";\n    const Blocks",
    "expect": "block operations bind the confirmed sibling, including after archival",
    "tests": [
      "test/task-blocks.test.ts"
    ]
  },
  {
    "file": "supervisor/task-service.ts",
    "name": "GIT2-E3 confirmed partner in inverse",
    "find": "op.view===\"merged-blocks\"||op.view===\"undo-merged-blocks\"",
    "replace": "op.view===\"merged-blocks\"",
    "expect": "block operations bind the confirmed sibling, including after archival",
    "tests": [
      "test/task-blocks.test.ts"
    ]
  },
  {
    "file": "supervisor/task-service.ts",
    "name": "GIT2-E3 pair source labels",
    "find": "page.view===\"merged-blocks\"||page.view===\"undo-merged-blocks\"",
    "replace": "page.view===\"undo-merged-blocks\"",
    "expect": "block operations bind the confirmed sibling, including after archival",
    "tests": [
      "test/task-blocks.test.ts"
    ]
  },
  {
    "file": "supervisor/task-service.ts",
    "name": "GIT2-E3 single owner interlock",
    "find": "row.path===page.path&&row.held===true",
    "replace": "row.path===page.path&&row.held===false",
    "expect": "single block plans refuse a sibling owner and bind the registry snapshot",
    "tests": [
      "test/task-blocks.test.ts"
    ]
  },
  {
    "file": "supervisor/task-service.ts",
    "name": "GIT2-E3 interlock on whole file",
    "find": "peer.path===row.path&&peer.held===true",
    "replace": "peer.path===row.path&&peer.held===false",
    "expect": "single block plans refuse a sibling owner and bind the registry snapshot",
    "tests": [
      "test/task-blocks.test.ts"
    ]
  },
  {
    "file": "supervisor/task-service.ts",
    "name": "GIT2-E3 bind peer generation",
    "find": "owner,record,sibling,rival?.revision",
    "replace": "owner,record,null,rival?.revision",
    "expect": "single block plans refuse a sibling owner and bind the registry snapshot",
    "tests": [
      "test/task-blocks.test.ts"
    ]
  },
  {
    "file": "supervisor/task-service.ts",
    "name": "GIT2-E3 recheck single attempt",
    "find": "!fresh.some(row=>same(row,record))||",
    "replace": "",
    "expect": "single block plans refuse a sibling owner and bind the registry snapshot",
    "tests": [
      "test/task-blocks.test.ts"
    ]
  },
  {
    "file": "supervisor/task-service.ts",
    "name": "GIT2-E3 recheck single sibling",
    "find": "||!same(fresh.filter(row=>row.native!==record.native),siblings)",
    "replace": "",
    "expect": "single block plans refuse a sibling owner and bind the registry snapshot",
    "tests": [
      "test/task-blocks.test.ts"
    ]
  },
  {
    "file": "supervisor/task-service.ts",
    "name": "GIT2-E3 retain diagnostic while deleting",
    "find": "const maintenance=sibling?.phase===\"deleting\"||",
    "replace": "const maintenance=",
    "expect": "a second client claiming the archive cannot hide a paired recovery or authorize a write",
    "tests": [
      "test/task-blocks.test.ts"
    ]
  },
  {
    "file": "supervisor/task-service.ts",
    "name": "GIT2-E3 only uncertain diagnostics",
    "find": "row.state!==\"uncertain\"||",
    "replace": "",
    "expect": "a second client claiming the archive cannot hide a paired recovery or authorize a write",
    "tests": [
      "test/task-blocks.test.ts"
    ]
  },
  {
    "file": "supervisor/task-service.ts",
    "name": "GIT2-E3 authorized recovery only",
    "find": "||!packet.Access.Allowed.includes(row.id)",
    "replace": "",
    "expect": "a second client claiming the archive cannot hide a paired recovery or authorize a write",
    "tests": [
      "test/task-blocks.test.ts"
    ]
  },
  {
    "file": "supervisor/task-service.ts",
    "name": "GIT2-E3 read only recovery revision",
    "find": "revision:\"\",changes:recovery",
    "replace": "revision:report.revision,changes:recovery",
    "expect": "a second client claiming the archive cannot hide a paired recovery or authorize a write",
    "tests": [
      "test/task-blocks.test.ts"
    ]
  },
  {
    "file": "supervisor/task-service.ts",
    "name": "GIT2-E3 no other diagnostic text",
    "find": "changes:recovery,completed:[]",
    "replace": "changes:report.changes,completed:[]",
    "expect": "a second client claiming the archive cannot hide a paired recovery or authorize a write",
    "tests": [
      "test/task-blocks.test.ts"
    ]
  },
  {
    "file": "gui/page/task-workspaces.js",
    "name": "GIT2-E3 active receipt status",
    "find": "if(row.state===\"blocks\"){",
    "replace": "if(false){",
    "expect": "task review shows literal diffs and confirms only checked files for the captured thread",
    "tests": [
      "test/gui-task-workspaces.test.ts"
    ]
  },
  {
    "file": "gui/page/task-workspaces.js",
    "name": "GIT2-E3 merged receipt status",
    "find": "row.blockMode===\"merge\"",
    "replace": "row.blockMode===\"file\"",
    "expect": "task review shows literal diffs and confirms only checked files for the captured thread",
    "tests": [
      "test/gui-task-workspaces.test.ts"
    ]
  },
  {
    "file": "gui/page/task-workspaces.js",
    "name": "GIT2-E3 pending selection details",
    "find": "row.state===\"uncertain\"&&row.pendingBlocks",
    "replace": "row.state===\"complete\"&&row.pendingBlocks",
    "expect": "task review shows literal diffs and confirms only checked files for the captured thread",
    "tests": [
      "test/gui-task-workspaces.test.ts"
    ]
  },
  {
    "file": "gui/page/task-workspaces.js",
    "name": "GIT2-E3 large diff guidance",
    "find": "row.state===\"preview\"",
    "replace": "row.state===\"large\"",
    "expect": "task review shows literal diffs and confirms only checked files for the captured thread",
    "tests": [
      "test/gui-task-workspaces.test.ts"
    ]
  },
  {
    "file": "gui/page/fr.js",
    "name": "GIT2-E3 archive undo warning",
    "find": "supprimer une seule des deux archives",
    "replace": "supprimer les deux archives",
    "expect": "task workspace picker requires launch and archive confirmation and uses the inspected revision",
    "tests": [
      "test/gui-task-workspaces.test.ts"
    ]
  },
  {
    "file": "supervisor/task-service.ts",
    "name": "GIT2-E3 both confirmed task inputs",
    "find": "Indices:op.blocks,Undo,Context,...pair?{Peer:pair.Peer}:{}",
    "replace": "Indices:op.blocks,Undo,Context",
    "expect": "block operations bind the confirmed sibling, including after archival",
    "tests": [
      "test/task-blocks.test.ts"
    ]
  },
  {
    "file": "carrier/sessiond/task_review_linux_amd64.go",
    "name": "GIT2-E3 inspect durable intent during torn final receipt",
    "find": "return v.pendingBlocks(ctx, q, slot, w, s, names)",
    "replace": "return TaskReview{}, ErrRecovery",
    "expect": "TestTaskBlocksInterruptedFinalReceipt",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_review_linux_amd64.go",
    "name": "GIT2-E3 block review excluded from torn recovery",
    "find": "&& q.Preview == nil && q.Blocks == nil {",
    "replace": "&& q.Preview == nil {",
    "expect": "TestTaskBlocksInterruptedFinalReceipt",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_review_linux_amd64.go",
    "name": "GIT2-E3 no later write with unfinished journal",
    "find": "(q.Action == \"paths\" || q.Action == \"review\") && focused",
    "replace": "true && focused",
    "expect": "TestTaskBlocksInterruptedFinalReceipt",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_block_receipts_linux_amd64.go",
    "name": "GIT2-E3 no recovery text",
    "find": "changesFor(ctx, slot, s, names, nil, \"\")",
    "replace": "changesFor(ctx, slot, s, names, map[string]bool{append(q.Access.Allowed, \"\")[0]: true}, \"\")",
    "expect": "TestTaskBlocksInterruptedFinalReceipt",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_block_receipts_linux_amd64.go",
    "name": "GIT2-E3 torn receipt names pass",
    "find": "intent.describe(&row)\n\t\t}",
    "replace": "}\n\t\tintent.describe(&row)",
    "expect": "TestTaskBlocksInterruptedFinalReceipt",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_block_receipts_linux_amd64.go",
    "name": "GIT2-E3 torn receipt still checks grants",
    "find": "if !slices.Contains(q.Access.Allowed, row.ID) {",
    "replace": "if false {",
    "expect": "TestTaskBlocksInterruptedFinalReceipt",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_block_receipts_linux_amd64.go",
    "name": "GIT2-E3 torn receipt still checks policy",
    "find": "if err := v.checkReviewPolicy(q); err != nil {",
    "replace": "if err := v.checkReviewPolicy(q); false && err != nil {",
    "expect": "TestTaskBlocksInterruptedFinalReceipt",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_block_receipts_linux_amd64.go",
    "name": "GIT2-E3 only durable intents count",
    "find": "if len(out.Changes) == 0 {",
    "replace": "if false {",
    "expect": "TestTaskBlocksInterruptedFinalReceipt",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_block_receipts_linux_amd64.go",
    "name": "GIT2-E3 diagnostic carries no revision",
    "find": "Status: \"recovery\", Completed:",
    "replace": "Status: \"recovery\", Revision: s.revision, Completed:",
    "expect": "TestTaskBlocksInterruptedFinalReceipt",
    "runner": "go"
  },
  {
    "file": "supervisor/task-service.ts",
    "name": "GIT2-E3 retain diagnostic while releasing",
    "find": "||sibling?.phase===\"releasing\";",
    "replace": ";",
    "expect": "a second client claiming the archive cannot hide a paired recovery or authorize a write",
    "tests": [
      "test/task-blocks.test.ts"
    ]
  },
  {
    "file": "supervisor/task-service.ts",
    "name": "GIT2-E3 recovery path from authorized names",
    "find": "&&c.path===row.path&&c.kind===row.kind",
    "replace": "&&c.kind===row.kind",
    "expect": "a second client claiming the archive cannot hide a paired recovery or authorize a write",
    "tests": [
      "test/task-blocks.test.ts"
    ]
  },
  {
    "file": "supervisor/task-service.ts",
    "name": "GIT2-E3 recovery kind from authorized names",
    "find": "&&c.path===row.path&&c.kind===row.kind",
    "replace": "&&c.path===row.path",
    "expect": "a second client claiming the archive cannot hide a paired recovery or authorize a write",
    "tests": [
      "test/task-blocks.test.ts"
    ]
  },
  {
    "file": "supervisor/task-service.ts",
    "name": "GIT2-E3 torn receipt limited to primary",
    "find": "diagnostic?attempt.native!==op.id||",
    "replace": "diagnostic?",
    "expect": "a torn final receipt permits only a names-checked recovery summary",
    "tests": [
      "test/task-blocks.test.ts"
    ]
  },
  {
    "file": "supervisor/task-service.ts",
    "name": "GIT2-E3 torn receipt no view",
    "find": "op.action!==\"review\"||\"view\" in op:paths.status",
    "replace": "op.action!==\"review\":paths.status",
    "expect": "a torn final receipt permits only a names-checked recovery summary",
    "tests": [
      "test/task-blocks.test.ts"
    ]
  },
  {
    "file": "supervisor/task-service.ts",
    "name": "GIT2-E3 torn receipt no write",
    "find": "attempt.native!==op.id||op.action!==\"review\"||",
    "replace": "attempt.native!==op.id||",
    "expect": "a torn final receipt permits only a names-checked recovery summary",
    "tests": [
      "test/task-blocks.test.ts"
    ]
  },
  {
    "file": "supervisor/task-service.ts",
    "name": "GIT2-E3 torn receipt status parity",
    "find": "report.status!==(diagnostic?\"recovery\":\"review\")||",
    "replace": "",
    "expect": "a torn final receipt permits only a names-checked recovery summary",
    "tests": [
      "test/task-blocks.test.ts"
    ]
  },
  {
    "file": "supervisor/task-service.ts",
    "name": "GIT2-E3 no credit on recovery",
    "find": "(diagnostic?\"recovery\":\"review\")||report.completed.length",
    "replace": "(diagnostic?\"recovery\":\"review\")",
    "expect": "a torn final receipt permits only a names-checked recovery summary",
    "tests": [
      "test/task-blocks.test.ts"
    ]
  },
  {
    "file": "supervisor/task-service.ts",
    "name": "GIT2-E3 no credit on interrupted paths",
    "find": "if(paths.completed.length||(diagnostic?",
    "replace": "if((diagnostic?",
    "expect": "a torn final receipt permits only a names-checked recovery summary",
    "tests": [
      "test/task-blocks.test.ts"
    ]
  },
  {
    "file": "supervisor/task-service.ts",
    "name": "GIT2-E3 reject native revision in recovery",
    "find": "report.status===\"recovery\"?report.revision!==\"\"",
    "replace": "report.status===\"recovery\"?false",
    "expect": "a torn final receipt permits only a names-checked recovery summary",
    "tests": [
      "test/task-blocks.test.ts"
    ]
  },
  {
    "file": "supervisor/task-service.ts",
    "name": "GIT2-E3 refresh recovery authority",
    "find": "||!store.list(owner).some(row=>same(row,record))",
    "replace": "",
    "expect": "a torn final receipt permits only a names-checked recovery summary",
    "tests": [
      "test/task-blocks.test.ts"
    ]
  },
  {
    "file": "carrier/sessiond/task_block_plan_linux_amd64.go",
    "name": "GIT2-E3 sparse contributor identity",
    "find": "fragment.source = p.sources[index]",
    "replace": "fragment.source = p.sources[chosen-1]",
    "expect": "TestTaskBlocksTransitionOracle",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_block_plan_linux_amd64.go",
    "name": "GIT2-E3 permit coincident inverse positions",
    "find": "if start < at || end > len(lines)",
    "replace": "if start < at || start == at && chosen > 1 && len(fragment.removed)==0 || end > len(lines)",
    "expect": "TestTaskBlocksTransitionOracle",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_merge_linux_amd64.go",
    "name": "GIT2-E2 disjoint line order",
    "find": "appendEdit(y[j].lineEdit, b.b, \"peer\")",
    "replace": "appendEdit(y[j].lineEdit, b.b, \"primary\")",
    "expect": "TestTaskMergeDisjointAndOverlapping",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_merge_linux_amd64.go",
    "name": "GIT2-E2 adjacent replacements commute",
    "find": "return x.start < y.end && y.start < x.end",
    "replace": "return x.start <= y.end && y.start <= x.end",
    "expect": "TestTaskMergeDisjointAndOverlapping",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_merge_linux_amd64.go",
    "name": "GIT2-E2 single insertion point",
    "find": "return x.start <= y.end && y.start <= x.end",
    "replace": "return x.start < y.end && y.start < x.end",
    "expect": "TestTaskMergeConservativeConflicts",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_merge_linux_amd64.go",
    "name": "GIT2-E2 require same base bytes",
    "find": " || !bytes.Equal(left.before, right.before)",
    "replace": "",
    "expect": "TestTaskMergeDifferentSeedAndRefusals",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_merge_linux_amd64.go",
    "name": "GIT2-E2 deduplicate byte identical outputs",
    "find": "if left.Kind == right.Kind && bytes.Equal(left.after, right.after) {",
    "replace": "if false {",
    "expect": "TestTaskMergeKindsAndEmptyFiles",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_merge_linux_amd64.go",
    "name": "GIT2-E2 distinguish concurrent creations",
    "find": "return mergeConflict(\"add-add\")",
    "replace": "return mergeConflict(\"overlap\")",
    "expect": "TestTaskMergeKindsAndEmptyFiles",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_merge_linux_amd64.go",
    "name": "GIT2-E2 preserve delete modify conflicts",
    "find": "return mergeConflict(\"delete-modify\")",
    "replace": "return mergeConflict(\"overlap\")",
    "expect": "TestTaskMergeKindsAndEmptyFiles",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_merge_linux_amd64.go",
    "name": "GIT2-E2 refuse uncertain alignment",
    "find": "if !stableEdits(a) || !stableEdits(b) {",
    "replace": "if false {",
    "expect": "TestTaskMergeConservativeConflicts",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_merge_linux_amd64.go",
    "name": "GIT2-E2 do not resolve coarsened replacements",
    "find": "if a.d.coarse || b.d.coarse {",
    "replace": "if false {",
    "expect": "TestTaskMergeConservativeConflicts",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_merge_linux_amd64.go",
    "name": "GIT2-E2 exact shared replacement identity",
    "find": " && slices.Equal(a.b[u.next:u.limit], b.b[v.next:v.limit])",
    "replace": "",
    "expect": "TestTaskMergeDisjointAndOverlapping",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_merge_linux_amd64.go",
    "name": "GIT2-E2 retain shared block once",
    "find": "appendEdit(u.lineEdit, a.b, \"both\")",
    "replace": "appendEdit(u.lineEdit, a.b, \"primary\")",
    "expect": "TestTaskMergeSharedEditsAndInsertions",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_merge_linux_amd64.go",
    "name": "GIT2-E2 overlap count",
    "find": "report.ConflictCount++",
    "replace": "report.ConflictCount = 1",
    "expect": "TestTaskMergeConflictEnvelope",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_merge_linux_amd64.go",
    "name": "GIT2-E2 cap conflict detail",
    "find": "len(report.Conflicts) < maxPageBlocks",
    "replace": "len(report.Conflicts) <= maxPageBlocks",
    "expect": "TestTaskMergeConflictEnvelope",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_merge_linux_amd64.go",
    "name": "GIT2-E2 merged byte limit",
    "find": "if size > maxTaskFile {",
    "replace": "if size > maxTaskFile*2 {",
    "expect": "TestTaskMergeConservativeConflicts",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_merge_linux_amd64.go",
    "name": "GIT2-E2 merged line limit",
    "find": "if len(doc.b) > maxTaskLines {",
    "replace": "if len(doc.b) > maxTaskLines*2 {",
    "expect": "TestTaskMergeConservativeConflicts",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_merge_linux_amd64.go",
    "name": "GIT2-E2 refuse unselected occupied additions",
    "find": "case \"occupied\":\n\t\treturn \"conflict\"",
    "replace": "case \"occupied\":\n\t\treturn \"unchanged\"",
    "expect": "TestTaskMergeKindsAndEmptyFiles",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_merge_linux_amd64.go",
    "name": "GIT2-E2 protect nontext live version",
    "find": " || !taskTextOK(data)",
    "replace": "",
    "expect": "TestTaskProjectComparisonStaysPrivate",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_merge_linux_amd64.go",
    "name": "GIT2-E2 distinguish local drift",
    "find": "return \"compatible\"",
    "replace": "return \"unchanged\"",
    "expect": "TestTaskProjectComparisonStaysPrivate",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_merge_linux_amd64.go",
    "name": "GIT2-E2 honour conflicting human edits",
    "find": "if weave(proposal, human).report.Status == \"clean\"",
    "replace": "if weave(proposal, human).report.Status != \"\"",
    "expect": "TestTaskMergeProjectionAndProject",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_preview_linux_amd64.go",
    "name": "GIT2-E2 read two different tasks",
    "find": " || self == other || ",
    "replace": " || self == other && false || ",
    "expect": "TestTaskMergeDifferentSeedAndRefusals",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_preview_linux_amd64.go",
    "name": "GIT2-E2 match exact peer path",
    "find": "c.Path != second.change.Path || ",
    "replace": "",
    "expect": "TestTaskMergeDifferentSeedAndRefusals",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_preview_linux_amd64.go",
    "name": "GIT2-E2 bind peer snapshot",
    "find": "key, ref, second.revision",
    "replace": "key, ref, \"\"",
    "expect": "TestTaskMergeCursorBindsBothSnapshotsAndProject",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_preview_linux_amd64.go",
    "name": "GIT2-E2 bind peer authorization",
    "find": "key, ref, second.revision",
    "replace": "key, ref.ID, second.revision",
    "expect": "TestTaskMergeCursorBindsBothSnapshotsAndProject",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_preview_linux_amd64.go",
    "name": "GIT2-E2 preserve attached project comparison",
    "find": "p.ProjectState = live.compare(&c, doc, plan.aligned)",
    "replace": "p.ProjectState = live.compare(&c, doc, false)",
    "expect": "TestTaskMergePreservesProvenCoordinates",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_preview_linux_amd64.go",
    "name": "GIT2-E2 return exact merge source",
    "find": "plan.sources[b.Index]",
    "replace": "plan.sources[b.Index*0]",
    "expect": "TestTaskMergeProjectionAndProject",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_preview_linux_amd64.go",
    "name": "GIT2-E2 no conflicting page cursor",
    "find": "if r.Cursor != \"\" {",
    "replace": "if false {",
    "expect": "TestTaskMergeDifferentSeedAndRefusals",
    "runner": "go"
  },
  {
    "file": "supervisor/task-service.ts",
    "name": "GIT2-E2 published peer only",
    "find": "if(!sibling||!published)return refused();",
    "replace": "if(!sibling)return refused();",
    "expect": "task merge refuses unavailable peers, different paths and registry changes",
    "tests": [
      "test/task-preview.test.ts"
    ]
  },
  {
    "file": "supervisor/task-service.ts",
    "name": "GIT2-E2 authorize counterpart before native call",
    "find": "||!other.Access.Allowed.includes(counterpart.id)",
    "replace": "",
    "expect": "task merge derives both authorized file IDs from confirmed siblings of one launch",
    "tests": [
      "test/task-preview.test.ts"
    ]
  },
  {
    "file": "supervisor/task-service.ts",
    "name": "GIT2-E2 restrict peer to same file",
    "find": "row.path===candidate.path",
    "replace": "String(row.path).startsWith(String(candidate.path))",
    "expect": "task merge refuses unavailable peers, different paths and registry changes",
    "tests": [
      "test/task-preview.test.ts"
    ]
  },
  {
    "file": "supervisor/task-service.ts",
    "name": "GIT2-E2 reject changed peer registry",
    "find": "||!fresh.some(r=>same(r,sibling))",
    "replace": "",
    "expect": "task merge refuses unavailable peers, different paths and registry changes",
    "tests": [
      "test/task-preview.test.ts"
    ]
  },
  {
    "file": "supervisor/task-service.ts",
    "name": "GIT2-E2 require exact project status",
    "find": "||!projectStates.has(p.projectState)",
    "replace": "",
    "expect": "task merge validates provenance, conflict coordinates and project state",
    "tests": [
      "test/task-preview.test.ts"
    ]
  },
  {
    "file": "supervisor/task-service.ts",
    "name": "GIT2-E2 only task block origins",
    "find": "![\"primary\",\"peer\",\"both\"].some",
    "replace": "![\"primary\",\"peer\",\"both\",\"human\"].some",
    "expect": "task merge validates provenance, conflict coordinates and project state",
    "tests": [
      "test/task-preview.test.ts"
    ]
  },
  {
    "file": "supervisor/task-service.ts",
    "name": "GIT2-E2 conflict span bound",
    "find": "&&c.baseStart+c.baseLines<=65536",
    "replace": "",
    "expect": "task merge validates provenance, conflict coordinates and project state",
    "tests": [
      "test/task-preview.test.ts"
    ]
  },
  {
    "file": "supervisor/public-start.ts",
    "name": "GIT2-E2 project and peer previews are distinct",
    "find": "(file|merge|project)",
    "replace": "(file|merge)",
    "expect": "task merge views cannot select a sibling, path or patch from either interface",
    "tests": [
      "test/task-preview.test.ts"
    ]
  },
  {
    "file": "carrier/sessiond/task_merge_linux_amd64.go",
    "name": "GIT2-E2 reject equally good retained positions",
    "find": " && !previous[m].alternative",
    "replace": "",
    "expect": "TestTaskMergeAlignmentOracle",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_merge_linux_amd64.go",
    "name": "GIT2-E2 preserve distinct shared ranges",
    "find": "e.next == e.limit || e.end-e.start == e.limit-e.next",
    "replace": "e.next == e.limit",
    "expect": "TestTaskMergeSharedEditsAndInsertions",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_merge_linux_amd64.go",
    "name": "GIT2-E2 split shared deletion spans",
    "find": "e.next == e.limit || e.end-e.start == e.limit-e.next",
    "replace": "e.end-e.start == e.limit-e.next",
    "expect": "TestTaskMergeSharedEditsAndInsertions",
    "runner": "go"
  },
  {
    "file": "carrier/sessiond/task_merge_linux_amd64.go",
    "name": "GIT2-E2 occupied addition link",
    "find": "c.Kind == \"add\" && (errors.Is(err, syscall.ELOOP) || errors.Is(err, syscall.EXDEV))",
    "replace": "c.Kind == \"add\" && errors.Is(err, syscall.EXDEV)",
    "expect": "TestTaskMergeKindsAndEmptyFiles",
    "runner": "go"
  },
  {
    "file": "supervisor/task-service.ts",
    "name": "GIT2-E2 close the page result schema",
    "find": "if(!onlyFields(report,[",
    "replace": "if(false&&!onlyFields(report,[",
    "expect": "task merge validates provenance, conflict coordinates and project state",
    "tests": [
      "test/task-preview.test.ts"
    ]
  },
  {
    "file": "supervisor/task-service.ts",
    "name": "GIT2-E2 close the preview schema",
    "find": "if(!onlyFields(p,[",
    "replace": "if(false&&!onlyFields(p,[",
    "expect": "task merge validates provenance, conflict coordinates and project state",
    "tests": [
      "test/task-preview.test.ts"
    ]
  },
  {
    "file": "supervisor/task-service.ts",
    "name": "GIT2-E2 close the block schema",
    "find": "if(!onlyFields(block,[",
    "replace": "if(false&&!onlyFields(block,[",
    "expect": "task merge validates provenance, conflict coordinates and project state",
    "tests": [
      "test/task-preview.test.ts"
    ]
  },
  {
    "file": "supervisor/task-service.ts",
    "name": "GIT2-E2 close the merge schema",
    "find": "||!onlyFields(merge,[",
    "replace": "||false&&!onlyFields(merge,[",
    "expect": "task merge validates provenance, conflict coordinates and project state",
    "tests": [
      "test/task-preview.test.ts"
    ]
  },
  {
    "file": "supervisor/task-service.ts",
    "name": "GIT2-E2 close the conflict schema",
    "find": "&&onlyFields(c,[\"primary\",\"peer\",\"baseStart\",\"baseLines\"])",
    "replace": "",
    "expect": "task merge validates provenance, conflict coordinates and project state",
    "tests": [
      "test/task-preview.test.ts"
    ]
  },
  {
    "name": "GIT2-E2 do not infer missing project coordinates",
    "file": "carrier/sessiond/task_merge_linux_amd64.go",
    "find": "!aligned && !stableEdits(proposal)",
    "replace": "false && !aligned && !stableEdits(proposal)",
    "expect": "TestTaskMergePreservesProvenCoordinates",
    "runner": "go"
  },
  {
    "name": "GIT2-E2 restore adjacent local component boundaries",
    "file": "carrier/sessiond/task_merge_linux_amd64.go",
    "find": "human = recognizeComponents(proposal, human)",
    "replace": "// no component recognition",
    "expect": "TestTaskMergeLocalCombinedResize",
    "runner": "go"
  },
  {
    "name": "GIT2-E2 compare all emitted bytes of a local resize",
    "file": "carrier/sessiond/task_merge_linux_amd64.go",
    "find": " && slices.Equal(proposal.b[components[j].next:components[k].limit], human.b[h.next:h.limit])",
    "replace": "",
    "expect": "TestTaskMergeLocalCombinedResize",
    "runner": "go"
  },
  {
    "name": "GIT2-E2 merged file at byte limit",
    "file": "carrier/sessiond/task_merge_linux_amd64.go",
    "find": "size += len(s)\n\t\tif size > maxTaskFile {",
    "replace": "size += len(s)\n\t\tif size >= maxTaskFile {",
    "expect": "TestTaskMergeAtBothLimits",
    "runner": "go"
  },
  {
    "name": "GIT2-E2 merged file at line limit",
    "file": "carrier/sessiond/task_merge_linux_amd64.go",
    "find": "if len(doc.b) > maxTaskLines {\n\t\treturn mergeConflict(\"capacity\")",
    "replace": "if len(doc.b) >= maxTaskLines {\n\t\treturn mergeConflict(\"capacity\")",
    "expect": "TestTaskMergeAtBothLimits",
    "runner": "go"
  },
  {
    "name": "GIT2-E1 reserve room for later undo",
    "file": "carrier/sessiond/task_review_linux_amd64.go",
    "find": "len(text) > left+len(row.Diff)",
    "replace": "len(text) > maxDiff",
    "expect": "TestTaskPagesReserveLaterUndo",
    "runner": "go"
  },
  {
    "name": "GIT2-E1 candidate path",
    "file": "supervisor/task-service.ts",
    "find": "||p.path!==page.path",
    "replace": "",
    "expect": "task pages bind the native response and recheck changed permissions",
    "tests": [
      "test/task-preview.test.ts"
    ]
  },
  {
    "name": "GIT2-E1 continuation makes progress",
    "file": "supervisor/task-service.ts",
    "find": "&&p.next.startsWith(\"p1.\"+index+\".\"+offset+\".\")",
    "replace": "",
    "expect": "task pages bind the native response and recheck changed permissions",
    "tests": [
      "test/task-preview.test.ts"
    ]
  },
  {
    "name": "GIT2-E1 fragment starts at the requested byte",
    "file": "supervisor/task-service.ts",
    "find": "||block.offset!==offset",
    "replace": "",
    "expect": "task pages bind the native response and recheck changed permissions",
    "tests": [
      "test/task-preview.test.ts"
    ]
  },
  {
    "name": "GIT2-E1 UTF-8 page size",
    "file": "supervisor/task-service.ts",
    "find": "size>65536||",
    "replace": "",
    "expect": "task pages bind the native response and recheck changed permissions",
    "tests": [
      "test/task-preview.test.ts"
    ]
  },
  {
    "name": "GIT2-E1 preserve legacy undo receipts",
    "file": "carrier/sessiond/task_review_linux_amd64.go",
    "find": "row.SingleHunk = true",
    "replace": "row.State = \"preview\"",
    "expect": "TestTaskPagesLegacyUndo",
    "runner": "go"
  },
  {
    "name": "GIT2-E1 exact empty files",
    "file": "carrier/sessiond/task_diff_linux_amd64.go",
    "find": "if kind == \"add\" {",
    "replace": "if false {",
    "expect": "TestTaskDiffEmptyFilesAndRanges",
    "runner": "go"
  },
  {
    "name": "GIT2-E1 keep separate changes",
    "file": "carrier/sessiond/task_diff_linux_amd64.go",
    "find": "edits[n-1].start = x",
    "replace": "edits[n-1].start = x+1",
    "expect": "TestTaskDiffRoundTripsRepeatedLines",
    "runner": "go"
  },
  {
    "name": "GIT2-E1 hunk positions",
    "file": "carrier/sessiond/task_diff_linux_amd64.go",
    "find": "pos(e.next-head, right)",
    "replace": "pos(e.next-head+1, right)",
    "expect": "TestTaskDiffSparseHunks",
    "runner": "go"
  },
  {
    "name": "GIT2-E1 no duplicate shared context",
    "file": "carrier/sessiond/task_diff_linux_amd64.go",
    "find": "tail = min(tail, (doc.d.edits[index+1].start-e.end)/2)",
    "replace": "tail = min(tail, doc.d.edits[index+1].start-e.end)",
    "expect": "TestTaskDiffSparseHunks",
    "runner": "go"
  },
  {
    "name": "GIT2-E1 keep ordered unique anchors",
    "file": "carrier/sessiond/task_diff_linux_amd64.go",
    "find": "if len(anchors) > 0 {",
    "replace": "if false {",
    "expect": "TestTaskDiffBoundedFallback",
    "runner": "go"
  },
  {
    "name": "GIT2-E1 report conservative fallback",
    "file": "carrier/sessiond/task_diff_linux_amd64.go",
    "find": "d.coarse = true",
    "replace": "d.coarse = false",
    "expect": "TestTaskDiffBoundedFallback",
    "runner": "go"
  },
  {
    "name": "GIT2-E1 line budget",
    "file": "carrier/sessiond/task_diff_linux_amd64.go",
    "find": "return lines <= maxTaskLines",
    "replace": "return lines <= maxTaskLines+1",
    "expect": "TestTaskPagesSmallOverflowAndCaps",
    "runner": "go"
  },
  {
    "name": "GIT2-E1 reject large binary",
    "file": "carrier/sessiond/task_diff_linux_amd64.go",
    "find": "bytes.IndexByte(b, 0) >= 0",
    "replace": "bytes.IndexByte(b, 0) < -1",
    "expect": "TestTaskPagesSmallOverflowAndCaps",
    "runner": "go"
  },
  {
    "name": "GIT2-E1 keep the application threshold",
    "file": "carrier/sessiond/task_review_linux_amd64.go",
    "find": "len(after) > maxReviewFile",
    "replace": "len(after) > maxTaskFile",
    "expect": "TestTaskPagesSmallOverflowAndCaps",
    "runner": "go"
  },
  {
    "name": "GIT2-E1 inline line cap",
    "file": "carrier/sessiond/task_review_linux_amd64.go",
    "find": "len(text) > left || strings.Count(text, \"\\n\") > 8192",
    "replace": "len(text) > left || strings.Count(text, \"\\n\") > 10000",
    "expect": "TestTaskPagesSmallOverflowAndCaps",
    "runner": "go"
  },
  {
    "name": "GIT2-E1 never page a pending intent",
    "file": "carrier/sessiond/task_review_linux_amd64.go",
    "find": " && !validIntent(receipts[row.ID])",
    "replace": "",
    "expect": "TestTaskPagesFreshAuthorizationAndCursor",
    "runner": "go"
  },
  {
    "name": "GIT2-E1 never apply a page summary",
    "file": "carrier/sessiond/task_review_linux_amd64.go",
    "find": "row.State = \"preview\"",
    "replace": "row.State = \"apply\"",
    "expect": "TestTaskPagesLongLineAndNoWrite",
    "runner": "go"
  },
  {
    "name": "GIT2-E1 bind the exact policy",
    "file": "carrier/sessiond/task_preview_linux_amd64.go",
    "find": "source.revision, c.ID, q.Access",
    "replace": "source.revision, c.ID, nil",
    "expect": "TestTaskPagesFreshAuthorizationAndCursor",
    "runner": "go"
  },
  {
    "name": "GIT2-E1 bind snapshot changes",
    "file": "carrier/sessiond/task_preview_linux_amd64.go",
    "find": "q.Project, source.revision, c.ID",
    "replace": "q.Project, \"\", c.ID",
    "expect": "TestTaskPagesFreshAuthorizationAndCursor",
    "runner": "go"
  },
  {
    "name": "GIT2-E1 verify cursor scope",
    "file": "carrier/sessiond/task_preview_linux_amd64.go",
    "find": " || cursor != pageCursor(revision, index, offset)",
    "replace": "",
    "expect": "TestTaskPagesFreshAuthorizationAndCursor",
    "runner": "go"
  },
  {
    "name": "GIT2-E1 resume on rune boundary",
    "file": "carrier/sessiond/task_preview_linux_amd64.go",
    "find": " || window.invalid",
    "replace": "",
    "expect": "TestTaskPagesFreshAuthorizationAndCursor",
    "runner": "go"
  },
  {
    "name": "GIT2-E1 page byte budget",
    "file": "carrier/sessiond/task_preview_linux_amd64.go",
    "find": "remaining := maxPageText",
    "replace": "remaining := maxPageText+16",
    "expect": "TestTaskPagesLongLineAndNoWrite",
    "runner": "go"
  },
  {
    "name": "GIT2-E1 block budget",
    "file": "carrier/sessiond/task_preview_linux_amd64.go",
    "find": "len(p.Blocks) >= maxPageBlocks",
    "replace": "len(p.Blocks) > maxPageBlocks",
    "expect": "TestTaskPagesManyHunksAndArchive",
    "runner": "go"
  },
  {
    "name": "GIT2-E1 continue long lines",
    "file": "carrier/sessiond/task_preview_linux_amd64.go",
    "find": "offset = end",
    "replace": "offset = end+1",
    "expect": "TestTaskPagesLongLineAndNoWrite",
    "runner": "go"
  },
  {
    "name": "GIT2-E1 exact result span",
    "file": "carrier/sessiond/task_preview_linux_amd64.go",
    "find": "ResultStart: e.next,",
    "replace": "ResultStart: e.next+1,",
    "expect": "TestTaskPagesManyHunksAndArchive",
    "runner": "go"
  },
  {
    "name": "GIT2-E1 only review accepts preview packet",
    "file": "carrier/product/control_linux_amd64.go",
    "find": "request.Operation != \"task-review\" || request.Action != \"review\"",
    "replace": "request.Operation != \"task-review\"",
    "expect": "TestControllerTaskPreviewIsReadOnly",
    "runner": "go"
  },
  {
    "name": "GIT2-E1 preview allowlist refreshed",
    "file": "supervisor/task-service.ts",
    "find": "if(!packet.Access.Allowed.includes(op.file))return refused();",
    "replace": "",
    "expect": "task pages bind the native response and recheck changed permissions",
    "tests": [
      "test/task-preview.test.ts"
    ]
  },
  {
    "name": "GIT2-E1 restrict page actions",
    "file": "supervisor/task-service.ts",
    "find": "if(keys===\"action,file,id,view\")",
    "replace": "if(cursor===undefined)",
    "expect": "task pages take only one file ID and an optional bounded cursor",
    "tests": [
      "test/task-preview.test.ts"
    ]
  },
  {
    "name": "GIT2-E1 cursor grammar",
    "file": "supervisor/task-service.ts",
    "find": "[1-9]\\d{0,7}",
    "replace": "[1-9]\\d{0,8}",
    "expect": "task pages take only one file ID and an optional bounded cursor",
    "tests": [
      "test/task-preview.test.ts"
    ]
  },
  {
    "name": "GIT2-E1 require native page identity",
    "file": "supervisor/task-service.ts",
    "find": "||p.file!==page.file",
    "replace": "",
    "expect": "task pages bind the native response and recheck changed permissions",
    "tests": [
      "test/task-preview.test.ts"
    ]
  },
  {
    "name": "GIT2-E1 separate page revisions",
    "file": "supervisor/task-service.ts",
    "find": "||!/^preview-v1-[a-f0-9]{96}$/.test(report.revision)",
    "replace": "",
    "expect": "task pages bind the native response and recheck changed permissions",
    "tests": [
      "test/task-preview.test.ts"
    ]
  },
  {
    "name": "GIT2-E1 no side effects on page",
    "file": "supervisor/task-service.ts",
    "find": "if(report.status!==\"preview\"||report.completed.length||",
    "replace": "if(report.status!==\"preview\"||",
    "expect": "task pages bind the native response and recheck changed permissions",
    "tests": [
      "test/task-preview.test.ts"
    ]
  },
  {
    "name": "GIT2-E1 cursor option is explicit",
    "file": "supervisor/public-start.ts",
    "find": "||!args[7].startsWith(\"--cursor=\")",
    "replace": "",
    "expect": "task pages take only one file ID and an optional bounded cursor",
    "tests": [
      "test/task-preview.test.ts"
    ]
  },
  {
    "name": "GIT2-D isolate the pending preview",
    "file": "supervisor/task-service.ts",
    "find": "if(this.#wakePreview||this.#busy&&",
    "replace": "if(this.#busy&&",
    "expect": "paired publication retains the confirmed sibling when registry acknowledgements fail",
    "tests": [
      "test/task-service.test.ts"
    ]
  },
  {
    "name": "GIT2-D wait only for preview",
    "file": "supervisor/task-service.ts",
    "find": "op.action!==\"review\"||!this.#attempts.has(op.id)",
    "replace": "!this.#attempts.has(op.id)",
    "expect": "paired publication retains the confirmed sibling when registry acknowledgements fail",
    "tests": [
      "test/task-service.test.ts"
    ]
  },
  {
    "name": "GIT2-D wait only for an attached publication",
    "file": "supervisor/task-service.ts",
    "find": "!this.#attempts.has(op.id)",
    "replace": "false",
    "expect": "paired publication retains the confirmed sibling when registry acknowledgements fail",
    "tests": [
      "test/task-service.test.ts"
    ]
  },
  {
    "name": "GIT2-D require both publications before waiting",
    "file": "supervisor/task-service.ts",
    "find": "a.record.phase!==\"settled\"||a.record.publication!==\"confirmed\"",
    "replace": "false",
    "expect": "paired publication retains the confirmed sibling when registry acknowledgements fail",
    "tests": [
      "test/task-service.test.ts"
    ]
  },
  {
    "name": "GIT2-D reject concurrent preview",
    "file": "supervisor/task-service.ts",
    "find": "if(this.#closed||this.#busy)return refused();\n  op=reviewAction(op);",
    "replace": "if(this.#closed)return refused();\n  op=reviewAction(op);",
    "expect": "paired publication retains the confirmed sibling when registry acknowledgements fail",
    "tests": [
      "test/task-service.test.ts"
    ]
  },
  {
    "name": "GIT2-D snapshot the preview request",
    "file": "supervisor/task-service.ts",
    "find": "op=reviewAction(op);",
    "replace": "// preview not copied",
    "expect": "paired publication retains the confirmed sibling when registry acknowledgements fail",
    "tests": [
      "test/task-service.test.ts"
    ]
  },
  {
    "name": "GIT2-D hand preview to idle service",
    "file": "supervisor/task-service.ts",
    "find": "if(!this.#attempts.size)this.#wakePreview?.();",
    "replace": "// wake omitted",
    "expect": "paired publication retains the confirmed sibling when registry acknowledgements fail",
    "tests": [
      "test/task-service.test.ts"
    ]
  },
  {
    "name": "GIT2-D retain the preview barrier",
    "file": "supervisor/task-service.ts",
    "find": "if(this.#operator||this.#attempts.size){",
    "replace": "if(false){",
    "expect": "paired publication retains the confirmed sibling when registry acknowledgements fail",
    "tests": [
      "test/task-service.test.ts"
    ]
  },
  {
    "name": "GIT2-D cancel preview on shutdown",
    "file": "supervisor/task-service.ts",
    "find": "if(this.#closed||this.#operator||this.#attempts.size)return refused();",
    "replace": "if(this.#operator||this.#attempts.size)return refused();",
    "expect": "paired publication retains the confirmed sibling when registry acknowledgements fail",
    "tests": [
      "test/task-service.test.ts"
    ]
  },
  {
    "name": "GIT2-D reconcile unconfirmed terminal",
    "file": "supervisor/task-service.ts",
    "find": "if(same(current,attempt.record))attempt.record=",
    "replace": "if(false)attempt.record=",
    "expect": "paired publication retains the confirmed sibling when registry acknowledgements fail",
    "tests": [
      "test/task-service.test.ts"
    ]
  },
  {
    "name": "GIT2-D never publish a lost transition",
    "file": "supervisor/task-service.ts",
    "find": "if(!attempt.lostTransition&&attempt.record.phase===\"reaped\")",
    "replace": "if(attempt.record.phase===\"reaped\")",
    "expect": "paired publication retains the confirmed sibling when registry acknowledgements fail",
    "tests": [
      "test/task-service.test.ts"
    ]
  },
  {
    "name": "GIT2-D keep failed worker text private",
    "file": "supervisor/task-service.ts",
    "find": "owned.result={nativeOK:false,checkpoint:{turn:1,outcome:\"failed\",text:\"\",truncated:false}};",
    "replace": "owned.result=result;",
    "expect": "paired publication retains the confirmed sibling when registry acknowledgements fail",
    "tests": [
      "test/task-service.test.ts"
    ]
  },
  {
    "name": "GIT2-D return partial paired receipts",
    "file": "supervisor/task-service.ts",
    "find": "if(!pair||!valid())throw error;",
    "replace": "throw error;",
    "expect": "paired publication retains the confirmed sibling when registry acknowledgements fail",
    "tests": [
      "test/task-service.test.ts"
    ]
  },
  {
    "name": "GIT2-D refuse duplicate task IDs",
    "file": "extensions/shared/task-workspace-protocol.ts",
    "find": "new Set(ids).size!==ids.length",
    "replace": "false",
    "expect": "paired launch names one or two distinct bounded tasks and no selector",
    "tests": [
      "test/paired-tasks.test.ts"
    ]
  },
  {
    "name": "GIT2-D require available task IDs",
    "file": "extensions/shared/task-workspace-protocol.ts",
    "find": "Number(id.slice(1))>128",
    "replace": "false",
    "expect": "paired launch names one or two distinct bounded tasks and no selector",
    "tests": [
      "test/paired-tasks.test.ts"
    ]
  },
  {
    "name": "GIT2-D refuse third selection",
    "file": "extensions/shared/task-workspace-protocol.ts",
    "find": "ids.length>2",
    "replace": "false",
    "expect": "paired launch names one or two distinct bounded tasks and no selector",
    "tests": [
      "test/paired-tasks.test.ts"
    ]
  },
  {
    "name": "GIT2-D bind paired run",
    "file": "supervisor/task-service.ts",
    "find": "a.run!==b.run",
    "replace": "false",
    "expect": "paired orders share branch, run and generation but never actor, claim or task",
    "tests": [
      "test/paired-tasks.test.ts"
    ]
  },
  {
    "name": "GIT2-D bind paired generation",
    "file": "supervisor/task-service.ts",
    "find": "a.generation!==b.generation",
    "replace": "false",
    "expect": "paired orders share branch, run and generation but never actor, claim or task",
    "tests": [
      "test/paired-tasks.test.ts"
    ]
  },
  {
    "name": "GIT2-D bind paired branch",
    "file": "supervisor/task-service.ts",
    "find": "a.branch!==b.branch",
    "replace": "false",
    "expect": "paired orders share branch, run and generation but never actor, claim or task",
    "tests": [
      "test/paired-tasks.test.ts"
    ]
  },
  {
    "name": "GIT2-D bind paired actor",
    "file": "supervisor/task-service.ts",
    "find": "a.actor===b.actor",
    "replace": "false",
    "expect": "paired orders share branch, run and generation but never actor, claim or task",
    "tests": [
      "test/paired-tasks.test.ts"
    ]
  },
  {
    "name": "GIT2-D bind paired task",
    "file": "supervisor/task-service.ts",
    "find": "a.task===b.task",
    "replace": "false",
    "expect": "paired orders share branch, run and generation but never actor, claim or task",
    "tests": [
      "test/paired-tasks.test.ts"
    ]
  },
  {
    "name": "GIT2-D bind paired claim",
    "file": "supervisor/task-service.ts",
    "find": "a.claim===b.claim",
    "replace": "false",
    "expect": "paired orders share branch, run and generation but never actor, claim or task",
    "tests": [
      "test/paired-tasks.test.ts"
    ]
  },
  {
    "name": "GIT2-D match companion brief",
    "file": "supervisor/task-service.ts",
    "find": "!same(value.partner,partner)",
    "replace": "false",
    "expect": "paired orders share branch, run and generation but never actor, claim or task",
    "tests": [
      "test/paired-tasks.test.ts"
    ]
  },
  {
    "name": "GIT2-D per-port backpressure",
    "file": "supervisor/task-service.ts",
    "find": "this.#routing.has(index)",
    "replace": "false",
    "expect": "paired ports keep a live sibling polling during a dialog and never cross answer tickets",
    "tests": [
      "test/paired-tasks.test.ts"
    ]
  },
  {
    "name": "GIT2-D keep dialog ownership",
    "file": "supervisor/task-service.ts",
    "find": "this.#visible===index)this.#dialogs()",
    "replace": "true)this.#dialogs()",
    "expect": "paired ports keep a live sibling polling during a dialog and never cross answer tickets",
    "tests": [
      "test/paired-tasks.test.ts"
    ]
  },
  {
    "name": "GIT2-D exact answer tickets",
    "file": "supervisor/task-service.ts",
    "find": "body.ticket!==this.#tickets.get(index))return refused();\n    this.#tickets.delete",
    "replace": "false)return refused();\n    this.#tickets.delete",
    "expect": "paired ports keep a live sibling polling during a dialog and never cross answer tickets",
    "tests": [
      "test/paired-tasks.test.ts"
    ]
  },
  {
    "name": "GIT2-D use full paired revision",
    "file": "supervisor/task-service.ts",
    "find": "const revision=createHash(\"sha384\")",
    "replace": "const revision=createHash(\"sha256\")",
    "expect": "paired previews mark common paths and ancestors without undoing redaction",
    "tests": [
      "test/paired-tasks.test.ts"
    ]
  },
  {
    "name": "GIT2-D accept only exact single or paired lengths",
    "file": "supervisor/task-service.ts",
    "find": "{64}(?:[a-f0-9]{32})?",
    "replace": "{64,96}",
    "expect": "paired previews mark common paths and ancestors without undoing redaction",
    "tests": [
      "test/paired-tasks.test.ts"
    ]
  },
  {
    "name": "GIT2-D compare peer revision",
    "file": "supervisor/task-service.ts",
    "find": "peer.slot,peer.revision",
    "replace": "peer.slot",
    "expect": "paired previews mark common paths and ancestors without undoing redaction",
    "tests": [
      "test/paired-tasks.test.ts"
    ]
  },
  {
    "name": "GIT2-D compare peer slot",
    "file": "supervisor/task-service.ts",
    "find": "peer.slot,peer.revision",
    "replace": "peer.revision",
    "expect": "paired previews mark common paths and ancestors without undoing redaction",
    "tests": [
      "test/paired-tasks.test.ts"
    ]
  },
  {
    "name": "GIT2-D include descendant collisions",
    "file": "supervisor/task-service.ts",
    "find": "path.startsWith(row.path+\"/\")",
    "replace": "false",
    "expect": "paired previews mark common paths and ancestors without undoing redaction",
    "tests": [
      "test/paired-tasks.test.ts"
    ]
  },
  {
    "name": "GIT2-D redact blocked peer paths",
    "file": "supervisor/task-service.ts",
    "find": "row.state!==\"blocked\"&&typeof row.path",
    "replace": "typeof row.path",
    "expect": "paired previews mark common paths and ancestors without undoing redaction",
    "tests": [
      "test/paired-tasks.test.ts"
    ]
  },
  {
    "name": "GIT2-D restrict native batch",
    "file": "supervisor/native-tasks.ts",
    "find": "this.#turns.size>=2",
    "replace": "false",
    "expect": "native task turns admit two distinct tasks and bind out-of-order output to the exact start",
    "tests": [
      "test/native-tasks.test.ts"
    ]
  },
  {
    "name": "GIT2-D same native run",
    "file": "supervisor/native-tasks.ts",
    "find": "t.key.Run!==key.Run",
    "replace": "false",
    "expect": "native task turns admit two distinct tasks and bind out-of-order output to the exact start",
    "tests": [
      "test/native-tasks.test.ts"
    ]
  },
  {
    "name": "GIT2-D different native tasks",
    "file": "supervisor/native-tasks.ts",
    "find": "t.key.Task===key.Task",
    "replace": "false",
    "expect": "native task turns admit two distinct tasks and bind out-of-order output to the exact start",
    "tests": [
      "test/native-tasks.test.ts"
    ]
  },
  {
    "name": "GIT2-D pin output to native key",
    "file": "supervisor/native-tasks.ts",
    "find": "JSON.stringify(event.key)!==JSON.stringify(turn.key)",
    "replace": "false",
    "expect": "native task turns reject an output key borrowed from the other worker",
    "tests": [
      "test/native-tasks.test.ts"
    ]
  },
  {
    "name": "GIT2-D await both channels",
    "file": "supervisor/task-worker.ts",
    "find": "await gate.ready(live);",
    "replace": "void gate.ready(live);",
    "expect": "paired prompts wait for both worker models and refuse a failed or stopped peer",
    "tests": [
      "test/task-worker.test.ts"
    ]
  },
  {
    "name": "GIT2-D recheck sibling liveness",
    "file": "supervisor/task-worker.ts",
    "find": "checks.every(check=>check())",
    "replace": "true",
    "expect": "paired prompts wait for both worker models and refuse a failed or stopped peer",
    "tests": [
      "test/task-worker.test.ts"
    ]
  },
  {
    "name": "GIT2-D count both agents before resume",
    "file": "extensions/shared/task-workspace-runner.ts",
    "find": "source.agents+ids.length>source.budget.agents",
    "replace": "false",
    "expect": "task runner cancels only its admitted incarnation and requires cleanup evidence",
    "tests": [
      "test/task-runner.test.ts"
    ]
  },
  {
    "name": "GIT2-D preserve pair selection",
    "file": "gui/page/task-workspaces.js",
    "find": "task=ids.join(\",\")",
    "replace": "task=ids[0]",
    "expect": "task workspace picker requires launch and archive confirmation and uses the inspected revision",
    "tests": [
      "test/gui-task-workspaces.test.ts"
    ]
  },
  {
    "name": "GIT2-D show competing task on confirmation",
    "file": "gui/page/task-workspaces.js",
    "find": "op===\"apply\"&&row.competingTask",
    "replace": "false",
    "expect": "task review shows literal diffs and confirms only checked files for the captured thread",
    "tests": [
      "test/gui-task-workspaces.test.ts"
    ]
  },
  {
    "name": "GIT2-C package includes the operator policy",
    "file": "scripts/payload.mjs",
    "find": "\"supervisor/task-review-policy.ts\", ",
    "replace": "",
    "expect": "carries the GUI and shared formatter bytes in the manifest and archive",
    "tests": ["test/payload.test.ts"]
  },
    {
      "name": "GIT2-C confirm exact selection",
      "file": "carrier/sessiond/task_review_linux_amd64.go",
      "find": "!q.Confirm || !reviewHash",
      "replace": "false || !reviewHash",
      "expect": "TestReviewTaskRequiresExactAuthority",
      "runner": "go"
    },
    {
      "name": "GIT2-C refuse duplicate IDs",
      "file": "carrier/sessiond/task_review_linux_amd64.go",
      "find": "selected[key] || row == nil",
      "replace": "false || row == nil",
      "expect": "TestReviewTaskRequiresExactAuthority",
      "runner": "go"
    },
    {
      "name": "GIT2-C reject stale preview",
      "file": "carrier/sessiond/task_review_linux_amd64.go",
      "find": "q.Revision != out.Revision",
      "replace": "false",
      "expect": "TestReviewTaskSelectiveApplyAndUndo",
      "runner": "go"
    },
    {
      "name": "GIT2-C check recorded undo identity",
      "file": "carrier/sessiond/task_review_linux_amd64.go",
      "find": "known && strings.TrimPrefix(previous, \"u:\") != stamp(version)",
      "replace": "false",
      "expect": "TestReviewTaskRejectsConflictsBeforeAnyWrite",
      "runner": "go"
    },
    {
      "name": "GIT2-C gate diff before reading",
      "file": "carrier/sessiond/task_review_linux_amd64.go",
      "find": "!allowed[c.ID] ||",
      "replace": "false ||",
      "expect": "TestReviewTaskPolicyAndReceiptRecovery",
      "runner": "go"
    },
    {
      "name": "GIT2-C recheck policy bytes",
      "file": "carrier/sessiond/task_review_linux_amd64.go",
      "find": "digest != q.Access.Digests[i]",
      "replace": "digest != q.Access.Digests[i] && false",
      "expect": "TestReviewTaskPolicyAndReceiptRecovery",
      "runner": "go"
    },
    {
      "name": "GIT2-C retain undo receipt",
      "file": "carrier/sessiond/task_review_linux_amd64.go",
      "find": "receipts[key] = \"u:\" + receipts[key]",
      "replace": "delete(receipts,key)",
      "expect": "TestReviewTaskSelectiveApplyAndUndo",
      "runner": "go"
    },
    {
      "name": "GIT2-C guard archive recovery",
      "file": "carrier/sessiond/task_review_linux_amd64.go",
      "find": "if validIntent(value) {",
      "replace": "if validIntent(value) && false {",
      "expect": "TestReviewTaskPolicyAndReceiptRecovery",
      "runner": "go"
    },
    {
      "name": "GIT2-C refuse occupied addition",
      "file": "carrier/sessiond/task_apply_linux_amd64.go",
      "find": "if missing || syscall.Fstat(n,",
      "replace": "if false || syscall.Fstat(n,",
      "expect": "TestReviewTaskRejectsAliasesAndUnselectedOverwrite",
      "runner": "go"
    },
    {
      "name": "GIT2-C exclude open writers",
      "file": "carrier/sessiond/task_apply_linux_amd64.go",
      "find": "syscall.F_SETLEASE, syscall.F_RDLCK",
      "replace": "syscall.F_GETLEASE, syscall.F_RDLCK",
      "expect": "TestReviewTaskWriterAndDirectoryContention",
      "runner": "go"
    },
    {
      "name": "GIT2-C exclude hard links",
      "file": "carrier/sessiond/task_apply_linux_amd64.go",
      "find": "stat.Nlink != 1",
      "replace": "false",
      "expect": "TestReviewTaskRejectsAliasesAndUnselectedOverwrite",
      "runner": "go"
    },
    {
      "name": "GIT2-C require directory lock",
      "file": "carrier/sessiond/task_apply_linux_amd64.go",
      "find": "syscall.LOCK_EX|syscall.LOCK_NB); err != nil",
      "replace": "syscall.LOCK_EX|syscall.LOCK_NB); false",
      "expect": "TestReviewTaskWriterAndDirectoryContention",
      "runner": "go"
    },
    {
      "name": "GIT2-C explicit operator approval",
      "file": "supervisor/task-service.ts",
      "find": "||confirm!==true\n    ||typeof revision",
      "replace": "||false\n    ||typeof revision",
      "expect": "task review takes a slot and explicit distinct file IDs only after confirmation",
      "tests": [
        "test/task-review.test.ts"
      ]
    },
    {
      "name": "GIT2-C distinct operator files",
      "file": "supervisor/task-service.ts",
      "find": "new Set(files).size!==files.length",
      "replace": "false",
      "expect": "task review takes a slot and explicit distinct file IDs only after confirmation",
      "tests": [
        "test/task-review.test.ts"
      ]
    },
    {
      "name": "GIT2-C bounded operator files",
      "file": "supervisor/task-service.ts",
      "find": "files.length>24",
      "replace": "false",
      "expect": "task review takes a slot and explicit distinct file IDs only after confirmation",
      "tests": [
        "test/task-review.test.ts"
      ]
    },
    {
      "name": "GIT2-C no path from operator",
      "file": "supervisor/task-service.ts",
      "find": "keys!==\"action,confirm,files,id,revision\"",
      "replace": "false",
      "expect": "task review takes a slot and explicit distinct file IDs only after confirmation",
      "tests": [
        "test/task-review.test.ts"
      ]
    },
    {
      "name": "GIT2-C exact CLI confirmation",
      "file": "supervisor/public-start.ts",
      "find": "!args[7].startsWith(\"--confirm=\")",
      "replace": "false",
      "expect": "task review takes a slot and explicit distinct file IDs only after confirmation",
      "tests": [
        "test/task-review.test.ts"
      ]
    },
    {
      "name": "GIT2-C include projected aliases",
      "file": "supervisor/task-review-policy.ts",
      "find": "[project,\"/project\"].some",
      "replace": "[project].some",
      "expect": "task review guards both project spellings and hides denied changes before preview",
      "tests": [
        "test/task-review.test.ts"
      ]
    },
    {
      "name": "GIT2-C apply deny rules",
      "file": "supervisor/task-review-policy.ts",
      "find": "if (!restricted)",
      "replace": "if (true)",
      "expect": "task review guards both project spellings and hides denied changes before preview",
      "tests": [
        "test/task-review.test.ts"
      ]
    },
    {
      "name": "GIT2-C plan mode refuses",
      "file": "supervisor/task-review-policy.ts",
      "find": "sources.some(s=>s.plan)",
      "replace": "false",
      "expect": "task review guards both project spellings and hides denied changes before preview",
      "tests": [
        "test/task-review.test.ts"
      ]
    },
    {
      "name": "GIT2-C hide read prompts",
      "file": "supervisor/task-review-policy.ts",
      "find": "ask.some(rule=>",
      "replace": "false && ask.some(rule=>",
      "expect": "task review guards both project spellings and hides denied changes before preview",
      "tests": [
        "test/task-review.test.ts"
      ]
    },
    {
      "name": "GIT2-C serialize effects with maintenance",
      "file": "supervisor/task-workspace-store.ts",
      "find": "trusted_schema=OFF; BEGIN IMMEDIATE",
      "replace": "trusted_schema=OFF",
      "expect": "task effect reserves the binding against storage operations and releases it after failure",
      "tests": [
        "test/task-workspace-store.test.ts"
      ]
    },
    {
      "name": "GIT2-C send checked files only",
      "file": "gui/page/task-workspaces.js",
      "find": "selected.get(row.id)?.checked",
      "replace": "true",
      "expect": "task review shows literal diffs and confirms only checked files for the captured thread",
      "tests": [
        "test/gui-task-workspaces.test.ts"
      ]
    },
    {
      "name": "GIT2-C repeat selected path",
      "file": "gui/page/task-workspaces.js",
      "find": "...rows.map(row=>op===\"apply\"&&row.competingTask?t(\"task.chooseVersion\",{path:row.path,task:record.task,other:row.competingTask}):row.path)",
      "replace": "...[]",
      "expect": "task review shows literal diffs and confirms only checked files for the captured thread",
      "tests": [
        "test/gui-task-workspaces.test.ts"
      ]
    },
    {
      "name": "GIT2-C conflict is not selectable",
      "file": "gui/page/task-workspaces.js",
      "find": "if(row.state===\"apply\"||row.state===\"undo\")",
      "replace": "if(row.state!==\"blocked\")",
      "expect": "task review shows literal diffs and confirms only checked files for the captured thread",
      "tests": [
        "test/gui-task-workspaces.test.ts"
      ]
    },
  {
    "name": "GIT2-B order selection binding",
    "file": "supervisor/task-orders.ts",
    "find": "JSON.stringify(input) !== JSON.stringify(order.plan)",
    "replace": "false",
    "expect": "task launch order binds the whole operator selection and is consumed exactly once",
    "tests": [
      "test/task-orders.test.ts"
    ]
  },
  {
    "name": "GIT2-B order one-use removal",
    "file": "supervisor/task-orders.ts",
    "find": "this.#pending.delete(id);\n  if (this.#closed || !order",
    "replace": "// retained consumed order\n  if (this.#closed || !order",
    "expect": "task launch order binds the whole operator selection and is consumed exactly once",
    "tests": [
      "test/task-orders.test.ts"
    ]
  },
  {
    "name": "GIT2-B order one dispatch",
    "file": "supervisor/task-orders.ts",
    "find": "if (used) return refused();",
    "replace": "if (false) return refused();",
    "expect": "task launch order binds the whole operator selection and is consumed exactly once",
    "tests": [
      "test/task-orders.test.ts"
    ]
  },
  {
    "name": "GIT2-B order deadline after preparation",
    "file": "supervisor/task-orders.ts",
    "find": "(admitted || this.#now() < order.deadline)",
    "replace": "true",
    "expect": "task launch order rechecks branch and lifetime before admission and never replays failed admission",
    "tests": [
      "test/task-orders.test.ts"
    ]
  },
  {
    "name": "GIT2-B order pending capacity",
    "file": "supervisor/task-orders.ts",
    "find": "this.#pending.size >= 8",
    "replace": "false",
    "expect": "task launch orders bound pending capabilities and refuse stale or mutated plans",
    "tests": [
      "test/task-orders.test.ts"
    ]
  },
  {
    "name": "GIT2-B order revoked permanence",
    "file": "supervisor/task-orders.ts",
    "find": "!this.#closed && !revoked &&",
    "replace": "!this.#closed &&",
    "expect": "task launch order binds the whole operator selection and is consumed exactly once",
    "tests": [
      "test/task-orders.test.ts"
    ]
  },
  {
    "name": "GIT2-B operator exact definition",
    "file": "supervisor/task-service.ts",
    "find": "createHash(\"sha256\").update(JSON.stringify(definition)).digest(\"hex\")!==plan.definition",
    "replace": "false",
    "expect": "task operator validates the exact host order before persisting admission and retains failed preparation",
    "tests": [
      "test/task-service.test.ts"
    ]
  },
  {
    "name": "GIT2-B operator session binding",
    "file": "supervisor/task-service.ts",
    "find": "plan.owner!==this.#owner",
    "replace": "false",
    "expect": "task operator validates the exact host order before persisting admission and retains failed preparation",
    "tests": [
      "test/task-service.test.ts"
    ]
  },
  {
    "name": "GIT2-B operator cancellation before endpoint",
    "file": "supervisor/task-service.ts",
    "find": "if(!authorized()||!endpoint.valid()){endpoint.revoke();return refused();}",
    "replace": "if(false){endpoint.revoke();return refused();}",
    "expect": "task operator cancellation after provider preparation cannot construct a native endpoint",
    "tests": [
      "test/task-service.test.ts"
    ]
  },
  {
    "name": "GIT2-B archive different revision conflict",
    "file": "supervisor/task-service.ts",
    "find": "report.reservations.some(r=>r.id.startsWith(record.native+\".\")&&r!==archive)",
    "replace": "false",
    "expect": "lost task archive receipts reconcile only the exact native revision",
    "tests": [
      "test/task-service.test.ts"
    ]
  },
  {
    "name": "GIT2-B archive empty evidence",
    "file": "supervisor/task-service.ts",
    "find": "!native&&record.emptyRelease",
    "replace": "!native",
    "expect": "lost task deletion receipts retain uncertainty without native evidence of the empty case",
    "tests": [
      "test/task-service.test.ts"
    ]
  },
  {
    "name": "GIT2-B archive type evidence",
    "file": "supervisor/task-service.ts",
    "find": "if(archive.state!==\"archive\")return refused();",
    "replace": "if(false)return refused();",
    "expect": "lost task archive receipts reconcile only the exact native revision",
    "tests": [
      "test/task-service.test.ts"
    ]
  },
  {
    "name": "GIT2-B binding nonreplay tombstone",
    "file": "supervisor/task-workspace-store.ts",
    "find": "records.some(record => record.native === native)",
    "replace": "false",
    "expect": "task workspace binding persists before acknowledgement and remains nonreplayable after deletion",
    "tests": [
      "test/task-workspace-store.test.ts"
    ]
  },
  {
    "name": "GIT2-B binding CAS equality",
    "file": "supervisor/task-workspace-store.ts",
    "find": "JSON.stringify(records[index]) !== JSON.stringify(captured)",
    "replace": "false",
    "expect": "task workspace binding persists before acknowledgement and remains nonreplayable after deletion",
    "tests": [
      "test/task-workspace-store.test.ts"
    ]
  },
  {
    "name": "GIT2-B binding stored actor",
    "file": "supervisor/task-workspace-store.ts",
    "find": "if (record && record.actor !== binding.actor)",
    "replace": "if (false)",
    "expect": "task workspace binding refuses stale consent, foreign actors and invalid lifecycle shortcuts",
    "tests": [
      "test/task-workspace-store.test.ts"
    ]
  },
  {
    "name": "GIT2-B binding schema exact",
    "file": "supervisor/task-workspace-store.ts",
    "find": "objects.length !== 1 || objects[0]!.name !== \"attempts\" || objects[0]!.type !== \"table\" || objects[0]!.sql !== SCHEMA",
    "replace": "false",
    "expect": "task workspace binding refuses unexpected SQL objects before any rewrite",
    "tests": [
      "test/task-workspace-store.test.ts"
    ]
  },
  {
    "name": "GIT2-B binding history admission cap",
    "file": "supervisor/task-workspace-store.ts",
    "find": "MAX_RECORDS = 1024",
    "replace": "MAX_RECORDS = 1025",
    "expect": "task workspace binding retains committed reservations when acknowledgement is lost and caps history",
    "tests": [
      "test/task-workspace-store.test.ts"
    ]
  },
  {
    "name": "GIT2-B binding publish requires reap",
    "file": "supervisor/task-workspace-store.ts",
    "find": "if (record.phase !== \"reaped\")",
    "replace": "if (false)",
    "expect": "task workspace binding refuses stale consent, foreign actors and invalid lifecycle shortcuts",
    "tests": [
      "test/task-workspace-store.test.ts"
    ]
  },
  {
    "name": "GIT2-B publication exact receipt",
    "file": "supervisor/task-publication.ts",
    "find": "!same(receipt.data.taskPublication,{version:1,plan,publication,...result})",
    "replace": "false",
    "expect": "task publication requires the exact durable checkpoint on the selected ancestor branch",
    "tests": [
      "test/task-publication.test.ts"
    ]
  },
  {
    "name": "GIT2-B publication checkpoint",
    "file": "supervisor/task-publication.ts",
    "find": "!same(member.checkpoint,{...result.checkpoint,outcome:result.nativeOK?result.checkpoint.outcome:\"failed\"})",
    "replace": "false",
    "expect": "task publication requires the exact durable checkpoint on the selected ancestor branch",
    "tests": [
      "test/task-publication.test.ts"
    ]
  },
  {
    "name": "GIT2-B publication isolation binding",
    "file": "supervisor/task-publication.ts",
    "find": "!same(task.isolation,{run:plan.run,actor:plan.actor,claim:plan.claim})",
    "replace": "false",
    "expect": "task publication requires the exact durable checkpoint on the selected ancestor branch",
    "tests": [
      "test/task-publication.test.ts"
    ]
  },
  {
    "name": "GIT2-B publication duplicate entries",
    "file": "supervisor/task-publication.ts",
    "find": "||entries.has(row.id)",
    "replace": "||false",
    "expect": "task publication requires the exact durable checkpoint on the selected ancestor branch",
    "tests": [
      "test/task-publication.test.ts"
    ]
  },
  {
    "name": "GIT2-B publication no link following",
    "file": "supervisor/task-publication.ts",
    "find": "{follow:false,tail:true}",
    "replace": "{follow:true,tail:true}",
    "expect": "task publication refuses missing, partial and linked transcripts without inventing success",
    "tests": [
      "test/task-publication.test.ts"
    ]
  },
  {
    "name": "GIT2-B operator ticket correlation",
    "file": "supervisor/task-port.ts",
    "find": "v.ticket!==pending.ticket",
    "replace": "false",
    "expect": "operator questions require exact tickets, monotonic sequence and matching response types",
    "tests": [
      "test/task-port.test.ts"
    ]
  },
  {
    "name": "GIT2-B operator sequence correlation",
    "file": "supervisor/task-port.ts",
    "find": "v.sequence!==this.#sequence+1",
    "replace": "false",
    "expect": "operator questions require exact tickets, monotonic sequence and matching response types",
    "tests": [
      "test/task-port.test.ts"
    ]
  },
  {
    "name": "GIT2-B operator select choices",
    "file": "supervisor/task-port.ts",
    "find": "if(pending.question.method===\"select\"&&\"value\" in response&&!pending.question.options.includes(response.value!))",
    "replace": "if(false)",
    "expect": "operator questions require exact tickets, monotonic sequence and matching response types",
    "tests": [
      "test/task-port.test.ts"
    ]
  },
  {
    "name": "GIT2-B operator question cap",
    "file": "supervisor/task-port.ts",
    "find": "this.#questions.length>=8",
    "replace": "false",
    "expect": "operator port bounds pending questions and publishes only the host-supplied result",
    "tests": [
      "test/task-port.test.ts"
    ]
  },
  {
    "name": "GIT2-B operator stop on loss",
    "file": "supervisor/task-port.ts",
    "find": "this.#ended();this.#stop();for",
    "replace": "this.#ended();for",
    "expect": "operator loss cancels pending questions and stops without waiting for a permission answer",
    "tests": [
      "test/task-port.test.ts"
    ]
  },
  {
    "name": "GIT2-B worker final stop result",
    "file": "supervisor/task-worker.ts",
    "find": "&&!this.#cancelled&&!this.#skipped",
    "replace": "&&!this.#skipped",
    "expect": "task worker cancellation remains stopped after a clean native receipt",
    "tests": [
      "test/task-worker.test.ts"
    ]
  },
  {
    "name": "GIT2-B worker preflight stop",
    "file": "supervisor/task-worker.ts",
    "find": "||this.#cancelled)throw",
    "replace": "||false)throw",
    "expect": "task worker cannot send a prompt after stop while model verification is pending",
    "tests": [
      "test/task-worker.test.ts"
    ]
  },
  {
    "name": "GIT2-B worker checks selected model",
    "file": "supervisor/task-worker.ts",
    "find": "await this.#process.model()!==model",
    "replace": "false",
    "expect": "task worker verifies its model before sending the prompt and retains unknown native shutdown",
    "tests": [
      "test/task-worker.test.ts"
    ]
  },
  {
    "name": "GIT2-B worker native proof",
    "file": "supervisor/task-worker.ts",
    "find": "transport.receivedNative&&transport.nativeOK&&exit.code===0&&exit.signal===null",
    "replace": "true",
    "expect": "task worker verifies its model before sending the prompt and retains unknown native shutdown",
    "tests": [
      "test/task-worker.test.ts"
    ]
  },
  {
    "name": "GIT2-B native reply binding",
    "file": "supervisor/native-tasks.ts",
    "find": "JSON.stringify(event.key)!==JSON.stringify(pending.key)",
    "replace": "false",
    "expect": "native task client rejects foreign keys before resolving command replies",
    "tests": [
      "test/native-tasks.test.ts"
    ]
  },
  {
    "name": "GIT2-B native clean exit required",
    "file": "supervisor/native-tasks.ts",
    "find": "code===0&&signal===null&&diagBytes===0",
    "replace": "signal===null&&diagBytes===0",
    "expect": "native task owner close requires a clean diagnostic-free exit",
    "tests": [
      "test/native-tasks.test.ts"
    ]
  },
  {
    "name": "GIT2-B native diagnostic required",
    "file": "supervisor/native-tasks.ts",
    "find": "code===0&&signal===null&&diagBytes===0",
    "replace": "code===0&&signal===null",
    "expect": "native task owner close requires a clean diagnostic-free exit",
    "tests": [
      "test/native-tasks.test.ts"
    ]
  },
  {
    "name": "GIT2-B transport output bound",
    "file": "extensions/shared/task-transport.ts",
    "find": "stream.readableLength+stream.writableLength+data.length>256<<10",
    "replace": "false",
    "expect": "task transport rejects malformed or excessive output and stops its owned pipe only once",
    "tests": [
      "test/task-transport.test.ts"
    ]
  },
  {
    "name": "GIT2-B transport output frame",
    "file": "extensions/shared/task-transport.ts",
    "find": "data.length>16384",
    "replace": "false",
    "expect": "task transport rejects malformed or excessive output and stops its owned pipe only once",
    "tests": [
      "test/task-transport.test.ts"
    ]
  },
  {
    "name": "GIT2-B transport base64 canonical",
    "file": "extensions/shared/task-transport.ts",
    "find": "data.toString(\"base64\")!==event.data",
    "replace": "false",
    "expect": "task transport rejects malformed or excessive output and stops its owned pipe only once",
    "tests": [
      "test/task-transport.test.ts"
    ]
  },
  {
    "name": "GIT2-B transport input frame",
    "file": "extensions/shared/task-transport.ts",
    "find": "data.length>64<<10",
    "replace": "false",
    "expect": "task transport refuses oversized input before the native pipe receives bytes",
    "tests": [
      "test/task-transport.test.ts"
    ]
  },
  {
    "name": "GIT2-B transport recovery receipt",
    "file": "extensions/shared/task-transport.ts",
    "find": "event.ok&&event.code===undefined",
    "replace": "event.ok",
    "expect": "task terminal recovery remains uncertain even with an optimistic boolean",
    "tests": [
      "test/task-transport.test.ts"
    ]
  },
  {
    "name": "GIT2-B policy no inherited allows",
    "file": "extensions/shared/task-permissions.ts",
    "find": "Object.keys(p).sort().join(\",\")===\"ask,deny,mode\"",
    "replace": "true",
    "expect": "task permissions accept only bounded tightening replies and fail closed on parent loss",
    "tests": [
      "test/task-permissions.test.ts"
    ]
  },
  {
    "name": "GIT2-B policy byte cap",
    "file": "extensions/shared/task-permissions.ts",
    "find": "Buffer.byteLength(JSON.stringify(value))<=48<<10",
    "replace": "true",
    "expect": "task permissions accept only bounded tightening replies and fail closed on parent loss",
    "tests": [
      "test/task-permissions.test.ts"
    ]
  },
  {
    "name": "GIT2-B policy grant cap",
    "file": "extensions/shared/task-permissions.ts",
    "find": "stricterMode(\"default\",mode)",
    "replace": "mode",
    "expect": "task permissions cap grants and isolate live parent policies by session",
    "tests": [
      "test/task-permissions.test.ts"
    ]
  },
  {
    "name": "GIT2-B policy parent absence",
    "file": "extensions/shared/task-permissions.ts",
    "find": "if(!validTaskPolicy(value))throw new Error(\"SEPIA_TASK_POLICY_REFUSED\");return structuredClone(value);",
    "replace": "return structuredClone(value);",
    "expect": "task permissions cap grants and isolate live parent policies by session",
    "tests": [
      "test/task-permissions.test.ts"
    ]
  },
  {
    "name": "GIT2-B policy lead alias matching",
    "file": "extensions/shared/task-permissions.ts",
    "find": "pathRuleMatches(rule.pattern,{lexical:path,physical:physicalPath(path,{self:true}),makesFolders:target.toolName!==\"read\"},{...context,foldersMayAppear:true,freshPatterns:true},false)",
    "replace": "false",
    "expect": "task permission restrictions retain lead-only aliases for both task path spellings",
    "tests": [
      "test/task-permissions.test.ts"
    ]
  },
  {
    "name": "GIT2-B policy fresh alias cache",
    "file": "extensions/permissions/rules.ts",
    "find": "context.freshPatterns ? undefined : spellingsCache.get(key)",
    "replace": "spellingsCache.get(key)",
    "expect": "task permission parent aliases are refreshed immediately across consent",
    "tests": [
      "test/task-permissions.test.ts"
    ]
  },
  {
    "name": "GIT2-B policy sequential Read",
    "file": "extensions/permissions/index.ts",
    "find": "...createReadToolDefinition(\"/project\"),executionMode:\"sequential\"",
    "replace": "...createReadToolDefinition(\"/project\"),executionMode:\"parallel\"",
    "expect": "task permission handler keeps the approved target and live parent policy across consent",
    "tests": [
      "test/task-permission-handler.test.ts"
    ]
  },
  {
    "name": "GIT2-B policy sequential Edit",
    "file": "extensions/permissions/index.ts",
    "find": "...createEditToolDefinition(\"/project\"),executionMode:\"sequential\"",
    "replace": "...createEditToolDefinition(\"/project\"),executionMode:\"parallel\"",
    "expect": "task permission handler keeps the approved target and live parent policy across consent",
    "tests": [
      "test/task-permission-handler.test.ts"
    ]
  },
  {
    "name": "GIT2-B policy sequential Write",
    "file": "extensions/permissions/index.ts",
    "find": "...createWriteToolDefinition(\"/project\"),executionMode:\"sequential\"",
    "replace": "...createWriteToolDefinition(\"/project\"),executionMode:\"parallel\"",
    "expect": "task permission handler keeps the approved target and live parent policy across consent",
    "tests": [
      "test/task-permission-handler.test.ts"
    ]
  },
  {
    "name": "GIT2-B policy cumulative deny",
    "file": "extensions/permissions/index.ts",
    "find": "deny:[...configuredRules.deny,...taskRules.deny]",
    "replace": "deny:[...configuredRules.deny]",
    "expect": "task permission handler keeps the approved target and live parent policy across consent",
    "tests": [
      "test/task-permission-handler.test.ts"
    ]
  },
  {
    "name": "GIT2-B policy first RPC target",
    "file": "extensions/permissions/index.ts",
    "find": "if(JSON.stringify(taskFileTarget(call,ctx.cwd,os.homedir()))!==taskTargetStamp)throw new Error();taskPolicyStamp",
    "replace": "if(false)throw new Error();taskPolicyStamp",
    "expect": "task permission handler keeps the approved target and live parent policy across consent",
    "tests": [
      "test/task-permission-handler.test.ts"
    ]
  },
  {
    "name": "GIT2-B policy before consent RPC target",
    "file": "extensions/permissions/index.ts",
    "find": "const target=taskFileTarget(call,ctx.cwd,os.homedir());if(JSON.stringify(target)!==taskTargetStamp)throw new Error();",
    "replace": "const target=taskFileTarget(call,ctx.cwd,os.homedir());if(false)throw new Error();",
    "expect": "task permission handler keeps the approved target and live parent policy across consent",
    "tests": [
      "test/task-permission-handler.test.ts"
    ]
  },
  {
    "name": "GIT2-B policy after consent policy",
    "file": "extensions/permissions/index.ts",
    "find": "JSON.stringify(policy)!==taskPolicyStamp||JSON.stringify(taskFileTarget(call,ctx.cwd,os.homedir()))!==taskTargetStamp",
    "replace": "false||JSON.stringify(taskFileTarget(call,ctx.cwd,os.homedir()))!==taskTargetStamp",
    "expect": "task permission handler keeps the approved target and live parent policy across consent",
    "tests": [
      "test/task-permission-handler.test.ts"
    ]
  },
  {
    "name": "GIT2-B policy after consent target",
    "file": "extensions/permissions/index.ts",
    "find": "JSON.stringify(policy)!==taskPolicyStamp||JSON.stringify(taskFileTarget(call,ctx.cwd,os.homedir()))!==taskTargetStamp",
    "replace": "JSON.stringify(policy)!==taskPolicyStamp||false",
    "expect": "task permission handler keeps the approved target and live parent policy across consent",
    "tests": [
      "test/task-permission-handler.test.ts"
    ]
  },
  {
    "name": "GIT2-B isolated worker cannot claim completion",
    "file": "extensions/shared/ultracode-tasks.ts",
    "find": "if (task.isolation || task.status !== \"claimed\"",
    "replace": "if (false || task.status !== \"claimed\"",
    "expect": "an isolated claim refuses worker completion and waits for a successful native receipt",
    "tests": [
      "test/ultracode-isolated.test.ts"
    ]
  },
  {
    "name": "GIT2-B GUI status correlation",
    "file": "gui/child.ts",
    "find": "if(value.request===this.taskRequest)this.taskReply=value",
    "replace": "if(true)this.taskReply=value",
    "expect": "GUI task operator correlates status and bridge requests and holds the thread until settlement",
    "tests": [
      "test/gui-task-operator.test.ts"
    ]
  },
  {
    "name": "GIT2-B GUI request correlation",
    "file": "gui/child.ts",
    "find": "!object(value)||value.request!==request",
    "replace": "!object(value)",
    "expect": "GUI task operator correlates status and bridge requests and holds the thread until settlement",
    "tests": [
      "test/gui-task-operator.test.ts"
    ]
  },
  {
    "name": "GIT2-B GUI ordinary agent exclusion",
    "file": "gui/child.ts",
    "find": "!this.taskCommand||this.agents().length>0||this.strictChanging",
    "replace": "!this.taskCommand||this.strictChanging",
    "expect": "GUI task operator requires the proven command and no ordinary agent",
    "tests": [
      "test/gui-task-operator.test.ts"
    ]
  },
  {
    "name": "GIT2-B GUI proven task command",
    "file": "gui/child.ts",
    "find": "&&c.path===join(packageRoot,\"extensions/ultracode.ts\")",
    "replace": "",
    "expect": "GUI task operator requires the proven command and no ordinary agent",
    "tests": [
      "test/gui-task-operator.test.ts"
    ]
  },
  {
    "name": "GIT2-B isolated reservation authority",
    "file": "extensions/shared/ultracode-run.ts",
    "find": "if (!authorize() || !this.active || !this.available() || !uuid(actor)",
    "replace": "if (!this.active || !this.available() || !uuid(actor)",
    "expect": "isolated task reservation refuses stale authority and exhausted budgets without creating a claim",
    "tests": [
      "test/ultracode-isolated.test.ts"
    ]
  },
  {
    "name": "GIT2-B isolated completion native receipt",
    "file": "extensions/shared/ultracode-run.ts",
    "find": "const completed = nativeOK && checkpoint.outcome === \"completed\"",
    "replace": "const completed = checkpoint.outcome === \"completed\"",
    "expect": "an isolated claim refuses worker completion and waits for a successful native receipt",
    "tests": [
      "test/ultracode-isolated.test.ts"
    ]
  },
  {
    "name": "GIT2-B isolated completion exact claim",
    "file": "extensions/shared/ultracode-run.ts",
    "find": "task.owner !== actor || task.claim !== claim || task.isolation.run",
    "replace": "task.owner !== actor || task.isolation.run",
    "expect": "an isolated claim refuses worker completion and waits for a successful native receipt",
    "tests": [
      "test/ultracode-isolated.test.ts"
    ]
  },
  {
    "name": "GIT2-B native decode version",
    "file": "carrier/product/task_control_linux_amd64.go",
    "find": "c.Version != 1",
    "replace": "false",
    "expect": "TestTaskControlBounds",
    "runner": "go"
  },
  {
    "name": "GIT2-B native decode frame",
    "file": "carrier/product/task_control_linux_amd64.go",
    "find": "len(data) > taskFrameLimit",
    "replace": "false",
    "expect": "TestTaskControlBounds",
    "runner": "go"
  },
  {
    "name": "GIT2-B native decode sequence high",
    "file": "carrier/product/task_control_linux_amd64.go",
    "find": "c.Sequence > 1_000_000",
    "replace": "false",
    "expect": "TestTaskControlBounds",
    "runner": "go"
  },
  {
    "name": "GIT2-B native decode settings",
    "file": "carrier/product/task_control_linux_amd64.go",
    "find": "len(s.Settings) > 1<<20",
    "replace": "false",
    "expect": "TestTaskControlBounds",
    "runner": "go"
  },
  {
    "name": "GIT2-B native decode models",
    "file": "carrier/product/task_control_linux_amd64.go",
    "find": "len(s.Models) > 256<<10",
    "replace": "false",
    "expect": "TestTaskControlBounds",
    "runner": "go"
  },
  {
    "name": "GIT2-B native decode profiles",
    "file": "carrier/product/task_control_linux_amd64.go",
    "find": "len(s.Profiles) > 512<<10",
    "replace": "false",
    "expect": "TestTaskControlBounds",
    "runner": "go"
  },
  {
    "name": "GIT2-B native decode context empty",
    "file": "carrier/product/task_control_linux_amd64.go",
    "find": "len(s.Context) == 0",
    "replace": "false",
    "expect": "TestTaskControlBounds",
    "runner": "go"
  },
  {
    "name": "GIT2-B native decode context cap",
    "file": "carrier/product/task_control_linux_amd64.go",
    "find": "len(s.Context) > 16384",
    "replace": "false",
    "expect": "TestTaskControlBounds",
    "runner": "go"
  },
  {
    "name": "GIT2-B native decode deadline",
    "file": "carrier/product/task_control_linux_amd64.go",
    "find": "s.LimitMS > 3_600_000",
    "replace": "false",
    "expect": "TestTaskControlBounds",
    "runner": "go"
  },
  {
    "name": "GIT2-B native decode input cap",
    "file": "carrier/product/task_control_linux_amd64.go",
    "find": "len(c.Data) > 16384",
    "replace": "false",
    "expect": "TestTaskControlBounds",
    "runner": "go"
  },
  {
    "name": "GIT2-B native decode input empty",
    "file": "carrier/product/task_control_linux_amd64.go",
    "find": "len(c.Data) == 0",
    "replace": "false",
    "expect": "TestTaskControlBounds",
    "runner": "go"
  },
  {
    "name": "GIT2-B native decode revision canonical",
    "file": "carrier/product/task_control_linux_amd64.go",
    "find": "hex.EncodeToString(decoded) != c.Revision",
    "replace": "false",
    "expect": "TestTaskControlBounds",
    "runner": "go"
  },
  {
    "name": "GIT2-B native decode sequence zero",
    "file": "carrier/product/task_control_linux_amd64.go",
    "find": "c.Sequence == 0",
    "replace": "false",
    "expect": "TestTaskControlDecode",
    "runner": "go"
  },
  {
    "name": "GIT2-B native decode language",
    "file": "carrier/product/task_control_linux_amd64.go",
    "find": "s.Language != \"en\" && s.Language != \"fr\"",
    "replace": "false",
    "expect": "TestTaskControlDecode",
    "runner": "go"
  },
  {
    "name": "GIT2-B native decode deadline zero",
    "file": "carrier/product/task_control_linux_amd64.go",
    "find": "s.LimitMS < 1",
    "replace": "false",
    "expect": "TestTaskControlDecode",
    "runner": "go"
  },
  {
    "name": "GIT2-B native decode unknown fields",
    "file": "carrier/product/task_control_linux_amd64.go",
    "find": "d.DisallowUnknownFields()",
    "replace": "// unknown fields accepted",
    "expect": "TestTaskControlDecode",
    "runner": "go"
  },
  {
    "name": "GIT2-B native drain cancellation",
    "file": "carrier/product/task_control_linux_amd64.go",
    "find": "errors.Join(runErr, outputErrors[0], outputErrors[1], ctx.Err())",
    "replace": "errors.Join(runErr, outputErrors[0], outputErrors[1])",
    "expect": "TestTaskPipesCancellationDuringDrainIsNotSuccess",
    "runner": "go"
  },
  {
    "name": "GIT2-B model shared resolve revoked",
    "file": "supervisor/live-models.ts",
    "find": "!taskEndpoint&&this.#boundTasks.has(id)",
    "replace": "false",
    "expect": "task model endpoint fixes its delegate authority and cannot select root or sibling",
    "tests": [
      "test/live-models.test.ts"
    ]
  },
  {
    "name": "GIT2-B model cached shared adapter revoked",
    "file": "supervisor/live-models.ts",
    "find": "!taskEndpoint&&this.#boundTasks.has(handle)",
    "replace": "false",
    "expect": "task model endpoint fixes its delegate authority and cannot select root or sibling",
    "tests": [
      "test/live-models.test.ts"
    ]
  },
  {
    "name": "GIT2-B model endpoint direct delegate",
    "file": "supervisor/live-models.ts",
    "find": "this.#parents.get(id)!==null",
    "replace": "false",
    "expect": "task model endpoint follows root revocation and cannot adopt nested authority",
    "tests": [
      "test/live-models.test.ts"
    ]
  },
  {
    "name": "GIT2-B model endpoint no existing children",
    "file": "supervisor/live-models.ts",
    "find": "[...this.#parents.values()].includes(id)",
    "replace": "false",
    "expect": "task model endpoint follows root revocation and cannot adopt nested authority",
    "tests": [
      "test/live-models.test.ts"
    ]
  },
  {
    "name": "GIT2-B model endpoint no active transfer",
    "file": "supervisor/live-models.ts",
    "find": "[...this.#parents.values()].includes(id)||this.#changing||this.#active||this.#pending",
    "replace": "[...this.#parents.values()].includes(id)||this.#changing||this.#pending",
    "expect": "task model endpoint refuses transfer while any shared model operation is active",
    "tests": [
      "test/live-models.test.ts"
    ]
  },
  {
    "name": "GIT2-B model endpoint fixed parent",
    "file": "supervisor/live-models.ts",
    "find": "!object(input)||input.parent!==id||Object.keys(input)",
    "replace": "!object(input)||Object.keys(input)",
    "expect": "task model endpoint fixes its delegate authority and cannot select root or sibling",
    "tests": [
      "test/live-models.test.ts"
    ]
  },
  {
    "name": "GIT2-B stop awaits native settlement",
    "file": "supervisor/task-service.ts",
    "find": "attempt.port.close();await attempt.done;",
    "replace": "attempt.port.close();",
    "expect": "task stop waits for its native receipt and exact cleanup inspection",
    "tests": [
      "test/task-service.test.ts"
    ]
  },
  {
    "name": "GIT2-B stop proves native idle",
    "file": "supervisor/task-service.ts",
    "find": "report.reservations[0]?.state!==\"idle\"",
    "replace": "false",
    "expect": "task stop waits for its native receipt and exact cleanup inspection",
    "tests": [
      "test/task-service.test.ts"
    ]
  },
  {
    "name": "GIT2-B stop proves native identity",
    "file": "supervisor/task-service.ts",
    "find": "report.reservations[0]?.id!==attempt.record.native",
    "replace": "false",
    "expect": "task stop waits for its native receipt and exact cleanup inspection",
    "tests": [
      "test/task-service.test.ts"
    ]
  },
  {
    "name": "GIT2-B stop proves native report version",
    "file": "supervisor/task-service.ts",
    "find": "if(report.version!==1||!Array.isArray(report.reservations)",
    "replace": "if(false||!Array.isArray(report.reservations)",
    "expect": "task stop waits for its native receipt and exact cleanup inspection",
    "tests": [
      "test/task-service.test.ts"
    ]
  },
  {
    "name": "GIT2-B cancel waits preparation completion",
    "file": "supervisor/task-service.ts",
    "find": "signal.abort();await admission.catch(()=>{});",
    "replace": "signal.abort();",
    "expect": "task cancellation during preparation waits for proof that no native dispatch occurred",
    "tests": [
      "test/task-service.test.ts"
    ]
  },
  {
    "name": "GIT2-B GUI cancel independent of poll",
    "file": "gui/child.ts",
    "find": "if(cancelling?this.taskCancelling:this.taskRouting)",
    "replace": "if(this.taskRouting||this.taskCancelling)",
    "expect": "GUI task cancellation bypasses a pending poll and awaits its independent receipt",
    "tests": [
      "test/gui-task-operator.test.ts"
    ]
  },
  {
    "name": "GIT2-B GUI fork rechecks task lock",
    "file": "gui/child.ts",
    "find": "if(this.strictChanging)throw new GuiError(409,\"task.unavailable\");",
    "replace": "if(false)throw new GuiError(409,\"task.unavailable\");",
    "expect": "GUI fork preflight rechecks the task lock before dispatch",
    "tests": [
      "test/gui-task-operator.test.ts"
    ]
  },
  {
    "name": "GIT2-B CLI refuses unattached stop",
    "file": "supervisor/public-start.ts",
    "find": "if(action===\"inspect\"&&args.length===6",
    "replace": "if([\"inspect\",\"stop\"].includes(action)&&args.length===6",
    "expect": "strict task commands bind a session and require explicit revision consent",
    "tests": [
      "test/public-start.test.ts"
    ]
  },
  {
    "name": "GIT2-B cancel skips late worker RPC",
    "file": "supervisor/task-service.ts",
    "find": "if(!authorized()||!endpoint.valid()||transport.receivedNative){worker.stop();return owned;}",
    "replace": "if(false){worker.stop();return owned;}",
    "expect": "task stop waits for its native receipt and exact cleanup inspection",
    "tests": [
      "test/task-service.test.ts"
    ]
  },
  {
    "name": "GIT2-B runner no cancellation before start",
    "file": "extensions/shared/task-workspace-runner.ts",
    "find": "if(startSent&&!quiescent)",
    "replace": "if(!quiescent)",
    "expect": "task runner cancels only its admitted incarnation and requires cleanup evidence",
    "tests": [
      "test/task-runner.test.ts"
    ]
  },
  {
    "name": "GIT2-B runner requires stopped receipt",
    "file": "extensions/shared/task-workspace-runner.ts",
    "find": "if(receipt?.stopped!==true)return refused();",
    "replace": "if(false)return refused();",
    "expect": "task runner cancels only its admitted incarnation and requires cleanup evidence",
    "tests": [
      "test/task-runner.test.ts"
    ]
  },
  {
    "name": "GIT2-B runner settles only owned incarnation",
    "file": "extensions/shared/task-workspace-runner.ts",
    "find": "if(owns()&&run.active)run.settled(false,!completed)",
    "replace": "if(run.active)run.settled(false,!completed)",
    "expect": "task runner cancels only its admitted incarnation and requires cleanup evidence",
    "tests": [
      "test/task-runner.test.ts"
    ]
  },
  {
    "name": "GIT2-B picker stale selection",
    "file": "gui/page/task-workspaces.js",
    "find": "if (!current()) return;\n const attempts =",
    "replace": "if (false) return;\n const attempts =",
    "expect": "task workspace picker drops a response after the selected thread changes",
    "tests": [
      "test/gui-task-workspaces.test.ts"
    ]
  },
  {
    "name": "GIT2-B picker inspected lifecycle",
    "file": "gui/page/task-workspaces.js",
    "find": "record=answer.record;",
    "replace": "// keep stale list record",
    "expect": "task workspace picker requires launch and archive confirmation and uses the inspected revision",
    "tests": [
      "test/gui-task-workspaces.test.ts"
    ]
  },
  {
    "name": "GIT2-B picker inspected revision",
    "file": "gui/page/task-workspaces.js",
    "find": "revision:reservation.revision",
    "replace": "revision:\"0\".repeat(64)",
    "expect": "task workspace picker requires launch and archive confirmation and uses the inspected revision",
    "tests": [
      "test/gui-task-workspaces.test.ts"
    ]
  },
  {
    "name": "GIT2-B picker unknown phase",
    "file": "gui/page/task-workspaces.js",
    "find": "PHASES.get(value) ?? \"task.phase.uncertain\"",
    "replace": "PHASES.get(value) ?? \"task.phase.running\"",
    "expect": "task workspace picker renders unknown states conservatively without missing translations",
    "tests": [
      "test/gui-task-workspaces.test.ts"
    ]
  },
  {
    "name": "GIT2-B picker unknown result",
    "file": "gui/page/task-workspaces.js",
    "find": "OUTCOMES.get(value) ?? \"task.outcome.unknown\"",
    "replace": "OUTCOMES.get(value) ?? \"task.outcome.completed\"",
    "expect": "task workspace picker renders unknown states conservatively without missing translations",
    "tests": [
      "test/gui-task-workspaces.test.ts"
    ]
  },
  {
    "name": "GIT2-B picker current attempt visible",
    "file": "gui/page/task-workspaces.js",
    "find": "priority(a)-priority(b)||b.sequence-a.sequence",
    "replace": "b.sequence-a.sequence",
    "expect": "task workspace picker keeps the current attempt visible within its bounded history",
    "tests": [
      "test/gui-task-workspaces.test.ts"
    ]
  },
  {
    "name": "GIT2-B picker bounded history",
    "file": "gui/page/task-workspaces.js",
    "find": ".slice(0,32)",
    "replace": ".slice(0,33)",
    "expect": "task workspace picker keeps the current attempt visible within its bounded history",
    "tests": [
      "test/gui-task-workspaces.test.ts"
    ]
  },
  {
    "name": "GIT2-B picker omits deleted attempts",
    "file": "gui/page/task-workspaces.js",
    "find": ".filter(record => record.phase !== \"deleted\")",
    "replace": "",
    "expect": "task workspace picker keeps the current attempt visible within its bounded history",
    "tests": [
      "test/gui-task-workspaces.test.ts"
    ]
  },
  {
    "name": "GIT2-B broker identity retained",
    "file": "carrier/product/tasks_linux_amd64.go",
    "find": "record := &taskRecord{running: true, broker: broker, brokerHold: brokerHold}",
    "replace": "record := &taskRecord{running: true, broker: broker}",
    "runner": "go",
    "expect": "TestTaskOwnerRetainsBrokerIdentityUntilClose"
  },
  {
    "name": "GIT2-B broker identity close on exec",
    "file": "carrier/product/tasks_linux_amd64.go",
    "find": "syscall.F_DUPFD_CLOEXEC, 0",
    "replace": "syscall.F_DUPFD, 0",
    "runner": "go",
    "expect": "TestTaskOwnerRetainsBrokerIdentityUntilClose"
  },
  {
    "name": "GIT2-B broker identity owner cleanup",
    "file": "carrier/product/tasks_linux_amd64.go",
    "find": "result = errors.Join(result, record.brokerHold.Close())",
    "replace": "// identity descriptor leaked",
    "runner": "go",
    "expect": "TestTaskOwnerRetainsBrokerIdentityUntilClose"
  },
  {
    "name": "GIT2-B broker identity partial admission",
    "file": "carrier/product/tasks_linux_amd64.go",
    "find": "&taskRecord{broker: broker, brokerHold: brokerHold, cleanupUncertain: true, storageUncertain: true}",
    "replace": "&taskRecord{broker: broker, cleanupUncertain: true, storageUncertain: true}",
    "runner": "go",
    "expect": "TestTaskPartialAdmissionRetainsIdentity"
  },
  {
    "name": "GIT2-B forked task routes stay bound",
    "file": "gui/server.ts",
    "find": "if(forking.has(thread)||fileOf(thread)!==thread.file)throw new GuiError(409,\"task.reopen\");",
    "replace": "if(forking.has(thread))throw new GuiError(409,\"task.reopen\");",
    "expect": "real GUI startup and CLI share the provisioned catalog and refuse historical fallback",
    "tests": [
      "test/e2e/runtime-session.e2e.ts"
    ]
  },
  {
    "name": "GIT2-B generic maintenance preserves task registry",
    "file": "supervisor/public-start.ts",
    "find": "if([\"release\",\"restore\",\"delete-archive\"].includes(action)&&args[3]?.startsWith(\"task-\"))return refused();",
    "replace": "",
    "expect": "generic strict maintenance cannot bypass a task workspace registry",
    "tests": [
      "test/public-start.test.ts"
    ]
  },
  {
    "name": "GIT2-B registry validates creation sequence",
    "file": "supervisor/task-workspace-store.ts",
    "find": "|| !Number.isSafeInteger(sequence) || Number(sequence) < 1 || Number(sequence) > MAX_RECORDS",
    "replace": "",
    "expect": "task workspace binding bounds its identities and refuses malformed stored records",
    "tests": [
      "test/task-workspace-store.test.ts"
    ]
  },
  {
    "name": "GIT2-B registry creation sequence is unique",
    "file": "supervisor/task-workspace-store.ts",
    "find": "if(new Set(records.map(record=>record.sequence)).size!==records.length)return refused();",
    "replace": "",
    "expect": "task workspace creation order survives restart and later lifecycle writes",
    "tests": [
      "test/task-workspace-store.test.ts"
    ]
  },
  {
    "name": "GIT2-B registry creation sequence survives ordering",
    "file": "supervisor/task-workspace-store.ts",
    "find": "records.sort((a,b)=>a.sequence-b.sequence);",
    "replace": "",
    "expect": "task workspace creation order survives restart and later lifecycle writes",
    "tests": [
      "test/task-workspace-store.test.ts"
    ]
  },
  {
    "name": "GIT2-B registry advances creation sequence",
    "file": "supervisor/task-workspace-store.ts",
    "find": "Math.max(0,...records.map(record=>record.sequence))+1",
    "replace": "1",
    "expect": "task workspace creation order survives restart and later lifecycle writes",
    "tests": [
      "test/task-workspace-store.test.ts"
    ]
  },
  {
    "name": "GIT2-B registry publication has a closed value",
    "file": "supervisor/task-workspace-store.ts",
    "find": "|| publication !== \"unconfirmed\" && publication !== \"confirmed\"",
    "replace": "",
    "expect": "task workspace binding bounds its identities and refuses malformed stored records",
    "tests": [
      "test/task-workspace-store.test.ts"
    ]
  },
  {
    "name": "GIT2-B registry publication follows its phase",
    "file": "supervisor/task-workspace-store.ts",
    "find": "|| (phase === \"settled\" ? publication !== \"confirmed\" : [\"reserved\", \"running\", \"reaped\", \"uncertain\"].includes(String(phase)) && publication !== \"unconfirmed\")",
    "replace": "",
    "expect": "task workspace binding bounds its identities and refuses malformed stored records",
    "tests": [
      "test/task-workspace-store.test.ts"
    ]
  },
  {
    "name": "GIT2-B registry retains confirmed publication",
    "file": "supervisor/task-workspace-store.ts",
    "find": "phase: \"settled\", publication: \"confirmed\"",
    "replace": "phase: \"settled\", publication: \"unconfirmed\"",
    "expect": "task archives preserve durable publication separately from native completion",
    "tests": [
      "test/task-workspace-store.test.ts"
    ]
  },
  {
    "name": "GIT2-B archive cannot manufacture publication",
    "file": "supervisor/task-workspace-store.ts",
    "find": "phase: \"releasing\", releaseRevision: revision",
    "replace": "phase: \"releasing\", publication: \"confirmed\", releaseRevision: revision",
    "expect": "task archives preserve durable publication separately from native completion",
    "tests": [
      "test/task-workspace-store.test.ts"
    ]
  },
  {
    "name": "GIT2-B archive cannot lose publication",
    "file": "supervisor/task-workspace-store.ts",
    "find": "return { ...record, archive, phase: archive === \"\" ? \"deleted\" : \"archived\" };",
    "replace": "return { ...record, publication: \"unconfirmed\", archive, phase: archive === \"\" ? \"deleted\" : \"archived\" };",
    "expect": "task archives preserve durable publication separately from native completion",
    "tests": [
      "test/task-workspace-store.test.ts"
    ]
  },
  {
    "name": "GIT2-B picker uses durable creation order",
    "file": "gui/page/task-workspaces.js",
    "find": "b.sequence-a.sequence",
    "replace": "a.sequence-b.sequence",
    "expect": "task workspace picker keeps the current attempt visible within its bounded history",
    "tests": [
      "test/gui-task-workspaces.test.ts"
    ]
  },
  {
    "name": "GIT2-B picker shows publication uncertainty",
    "file": "gui/page/task-workspaces.js",
    "find": "answer.record.publication===\"confirmed\"",
    "replace": "true",
    "expect": "task archive inspection distinguishes execution from session publication",
    "tests": [
      "test/gui-task-workspaces.test.ts"
    ]
  },
  {
    "name": "GIT2-B task CLI accepts GUI session names",
    "file": "supervisor/public-start.ts",
    "find": "sessionNames.holds(\"/session/\"+args[3])",
    "replace": "/^[a-f0-9-]{36}\\.jsonl$/.test(args[3])",
    "expect": "strict task commands accept GUI transcript names through the session mapping",
    "tests": [
      "test/public-start.test.ts"
    ]
  }
];
