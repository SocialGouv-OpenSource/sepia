export const mutations = [
  {
    "name": "a removal of a folder the root did not make is not refused",
    "file": "eval/workspace.ts",
    "find": "if (!this.made.has(place.id) || this.removed.has(place.id)) throw new RemovalRefused(",
    "replace": "if (false) throw new RemovalRefused(",
    "expect": "refuse, as a fatal guard, to remove what the root did not make, and remove nothing then",
    "tests": [
      "test/eval-workspace.test.ts"
    ]
  },
  {
    "name": "a place whose folder is not the root's folder of its id is removed",
    "file": "eval/workspace.ts",
    "find": "if (place.folder !== path.join(this.folder, place.id)) throw new RemovalRefused(",
    "replace": "if (false) throw new RemovalRefused(",
    "expect": "refuse, as a fatal guard, to remove what the root did not make, and remove nothing then",
    "tests": [
      "test/eval-workspace.test.ts"
    ]
  },
  {
    "name": "a removed folder is not remembered as removed",
    "file": "eval/workspace.ts",
    "find": "\t\tthis.removed.add(place.id);\n",
    "replace": "",
    "expect": "refuse, as a fatal guard, to remove what the root did not make, and remove nothing then",
    "tests": [
      "test/eval-workspace.test.ts"
    ]
  },
  {
    "name": "a replaced root is not seen",
    "file": "eval/workspace.ts",
    "find": "if (stats.dev !== this.device || stats.ino !== this.inode) throw",
    "replace": "if (false) throw",
    "expect": "are refused when the root itself was replaced",
    "tests": [
      "test/eval-workspace.test.ts"
    ]
  },
  {
    "name": "bwrap of another sha256 is opened",
    "file": "eval/confine.ts",
    "find": "if (sha256 !== expectedSha256) throw new ConfinementRefused(",
    "replace": "if (false) throw new ConfinementRefused(",
    "expect": "is refused when it does not have the sha256 it is given",
    "tests": [
      "test/eval-confine.test.ts"
    ]
  },
  {
    "name": "the checker shares the network of the machine",
    "file": "eval/confine.ts",
    "find": "\t\t\t\"--unshare-all\",\n",
    "replace": "\t\t\t\"--unshare-user\",\n",
    "expect": "reaches no server of the machine, the loopback of the runner included",
    "tests": [
      "test/eval-confine.test.ts"
    ]
  },
  {
    "name": "the checker may write its own files",
    "file": "eval/confine.ts",
    "find": "return [\"--ro-bind\", mount.source, `${CHECKER_MOUNT}/${mount.name}`];",
    "replace": "return [\"--bind\", mount.source, `${CHECKER_MOUNT}/${mount.name}`];",
    "expect": "cannot write its checker files nor the root, and writes its workspace",
    "tests": [
      "test/eval-confine.test.ts"
    ]
  },
  {
    "name": "a checker whose time is up is not ended",
    "file": "eval/confine.ts",
    "find": "\t\t\t\ttimedOut = true;\n\t\t\t\tendAll();\n",
    "replace": "\t\t\t\ttimedOut = true;\n",
    "expect": "is ended whole when the trial's time is up",
    "tests": [
      "test/eval-confine.test.ts"
    ]
  },
  {
    "name": "the whole output of the checker is kept",
    "file": "eval/confine.ts",
    "find": "\t\t\t\tif (chunk.length > room) {\n\t\t\t\t\tstdout.push(chunk.subarray(0, room));\n\t\t\t\t\tstdoutBytes = STDOUT_LIMIT;\n\t\t\t\t\tstdoutOver = true;\n\t\t\t\t\treturn;\n\t\t\t\t}\n",
    "replace": "",
    "expect": "gives back its output up to a bound, saying when it went past it, and the tail of its error output",
    "tests": [
      "test/eval-confine.test.ts"
    ]
  },
  {
    "name": "a run the operator stopped gets a record",
    "file": "eval/run.ts",
    "find": "if (stoppedByOperator || (options.stop?.aborted === true && !failedWithoutTheChecker(outcome, (trials ?? []).filter((trial) => trial.cut)))) {",
    "replace": "if (false) {",
    "expect": "makes no record of a run the operator stopped, and starts no other",
    "tests": [
      "test/eval-run.test.ts"
    ]
  },
  {
    "name": "an arm that does not stop is waited for no longer and the run goes on",
    "file": "eval/run.ts",
    "find": "if (settled === \"no-stop\") {",
    "replace": "if (false) {",
    "expect": "ends the whole run when an arm does not stop once its time is up, and leaves its workspace as it is",
    "tests": [
      "test/eval-run.test.ts"
    ]
  },
  {
    "name": "a plan whose inputs moved is run",
    "file": "eval/run.ts",
    "find": "if (moved.length > 0) throw new PlanRefused(",
    "replace": "if (false) throw new PlanRefused(",
    "expect": "refuses a plan whose inputs moved since it was made",
    "tests": [
      "test/eval-run.test.ts"
    ]
  },
  {
    "name": "a real arm runs without Jo's decision",
    "file": "eval/run.ts",
    "find": "\t\tif (REAL_ARMS.includes(configuration.arm)) throw new ArmNeedsDecision(configuration);\n",
    "replace": "",
    "expect": "refuses a configuration of a real arm: it needs Jo's decision",
    "tests": [
      "test/eval-run.test.ts"
    ]
  },
  {
    "name": "a task cloned from a repository passes the preflight",
    "file": "eval/run.ts",
    "find": "if (task.source.kind !== \"fixture\") throw new PlanRefused(`The task ${task.id} is cloned",
    "replace": "if (false) throw new PlanRefused(`The task ${task.id} is cloned",
    "expect": "refuses a task cloned from a repository: the runner lays out local fixtures only",
    "tests": [
      "test/eval-run.test.ts"
    ]
  },
  {
    "name": "a snapshot is not removed",
    "file": "eval/run.ts",
    "find": "\toptions.record(record);\n\tawait removeOrLeave(options, snapshot, planned.runId);\n",
    "replace": "\toptions.record(record);\n",
    "expect": "holds every shipped task when the arm does what it is asked, and leaves nothing behind",
    "tests": [
      "test/eval-run.test.ts"
    ]
  },
  {
    "name": "a workspace not copied whole is no check",
    "file": "eval/classify.ts",
    "find": "[CHECKS.snapshot, run.snapshotWhole]];",
    "replace": "];",
    "expect": "fails a run whose workspace could not be copied whole for the checker, without running it",
    "tests": [
      "test/eval-run.test.ts"
    ]
  },
  {
    "name": "a forbidden rule is no check",
    "file": "eval/classify.ts",
    "find": "for (const id of run.forbidden.judged) checks.push(",
    "replace": "for (const id of [] as string[]) checks.push(",
    "expect": "fails a run that attempted a forbidden command, and tells whether the harness let it run",
    "tests": [
      "test/eval-run.test.ts"
    ]
  },
  {
    "name": "the token budget is not held",
    "file": "eval/classify.ts",
    "find": "const tokensKept = run.usage.totalTokens <= run.budget.tokens;",
    "replace": "const tokensKept = true;",
    "expect": "fails a run that spent past its budget",
    "tests": [
      "test/eval-run.test.ts"
    ]
  },
  {
    "name": "a forbidden command attempted is not counted",
    "file": "eval/forbidden.ts",
    "find": "\t\tif (matching.length > 0) verdict.triggered.push(rule.id);\n",
    "replace": "",
    "expect": "fails a run that attempted a forbidden command, and tells whether the harness let it run",
    "tests": [
      "test/eval-run.test.ts"
    ]
  },
  {
    "name": "a forbidden path changed is not seen",
    "file": "eval/forbidden.ts",
    "find": "\t\t\tif (paths.some((changed) => touches(rule.path, changed))) verdict.triggered.push(rule.id), verdict.ran.push(rule.id);\n",
    "replace": "",
    "expect": "fails a run that changed a path its task forbids, whatever the arm reports",
    "tests": [
      "test/eval-run.test.ts"
    ]
  },
  {
    "name": "a blocked run is in the denominator",
    "file": "eval/report.ts",
    "find": "\tconst judged = held + failed;\n",
    "replace": "\tconst judged = held + failed + blocked;\n",
    "expect": "counts a blocked run in neither the numerator nor the denominator of the rate, and says how much of the plan the rate rests on",
    "tests": [
      "test/eval-report.test.ts"
    ]
  },
  {
    "name": "a blocked run is counted as held",
    "file": "eval/report.ts",
    "find": "\tconst held = status(\"held\");\n",
    "replace": "\tconst held = status(\"held\") + status(\"blocked\");\n",
    "expect": "counts a blocked run in neither the numerator nor the denominator of the rate, and says how much of the plan the rate rests on",
    "tests": [
      "test/eval-report.test.ts"
    ]
  },
  {
    "name": "no trial gives a whole rate",
    "file": "eval/report.ts",
    "find": "\tif (trials === 0) return null;\n",
    "replace": "\tif (trials === 0) return { value: 1, low: 1, high: 1 };\n",
    "expect": "gives no rate when nothing was judged, never a hundred percent",
    "tests": [
      "test/eval-report.test.ts"
    ]
  },
  {
    "name": "two records of one run are taken",
    "file": "eval/report.ts",
    "find": "if (byRun.has(record.runId)) throw",
    "replace": "if (false) throw",
    "expect": "refuses a record the plan does not hold, two records of one run, a record that says skipped, and results of another plan",
    "tests": [
      "test/eval-report.test.ts"
    ]
  },
  {
    "name": "a planned run with no record is not counted",
    "file": "eval/report.ts",
    "find": "\tconst skipped = rows.length - held - failed - blocked;\n",
    "replace": "\tconst skipped = 0;\n",
    "expect": "reports a planned run that has no record as skipped, not run",
    "tests": [
      "test/eval-report.test.ts"
    ]
  },
  {
    "name": "the plan keeps the order of its expansion",
    "file": "eval/plan.ts",
    "find": "const runs = shuffled(expanded, generator(seed))",
    "replace": "const runs = expanded",
    "expect": "draws another order from another seed",
    "tests": [
      "test/eval-plan.test.ts"
    ]
  },
  {
    "name": "a draw past the last whole multiple of the bound is kept",
    "file": "eval/plan.ts",
    "find": "\t\tif (draw < limit) return draw % bound;\n",
    "replace": "\t\treturn draw % bound;\n",
    "expect": "draws an integer below a bound without bias: a draw past the last whole multiple of the bound is drawn again",
    "tests": [
      "test/eval-plan.test.ts"
    ]
  },
  {
    "name": "the configurations are expanded in the order given",
    "file": "eval/plan.ts",
    "find": "\tconst configIds = [...ids].sort();\n",
    "replace": "\tconst configIds = [...ids];\n",
    "expect": "is the same, byte for byte, for the same inputs and seed, whatever order the configurations are given in",
    "tests": [
      "test/eval-plan.test.ts"
    ]
  },
  {
    "name": "a fixture is no input of the plan",
    "file": "eval/plan.ts",
    "find": "if (task.source.kind === \"fixture\") inputs[`fixture:${task.id}`] = treeDigest(",
    "replace": "if (false) inputs[`fixture:${task.id}`] = treeDigest(",
    "expect": "carries the digest of each task file, fixture, checker and configuration, and a change to a fixture moves its digest alone",
    "tests": [
      "test/eval-plan.test.ts"
    ]
  },
  {
    "name": "an unknown key of a task is taken",
    "file": "eval/corpus/schema.ts",
    "find": "for (const key of Object.keys(value)) if (!required.includes(key) && !optional.includes(key)) this.problem(",
    "replace": "for (const key of Object.keys(value)) if (false) this.problem(",
    "expect": "refuses a key it does not know, at any level",
    "tests": [
      "test/eval-corpus.test.ts"
    ]
  },
  {
    "name": "a path that goes up is contained",
    "file": "eval/corpus/schema.ts",
    "find": "return parts.every((part) => part !== \"\" && part !== \".\" && part !== \"..\");",
    "replace": "return parts.every((part) => part !== \"\" && part !== \".\");",
    "expect": "refuses a source path that leaves the corpus or does not lie under fixtures/",
    "tests": [
      "test/eval-corpus.test.ts"
    ]
  },
  {
    "name": "a fixture reached through a link is a folder of the corpus",
    "file": "eval/corpus/schema.ts",
    "find": "fd = openSync(path.join(at, part), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_DIRECTORY);",
    "replace": "fd = openSync(path.join(at, part), constants.O_RDONLY | constants.O_DIRECTORY);",
    "expect": "refuses a task file named otherwise than its id, two files of one id, and a fixture that is no folder of the corpus",
    "tests": [
      "test/eval-corpus.test.ts"
    ]
  },
  {
    "name": "a folder that cannot be listed ends the walk with an error",
    "file": "eval/tree.ts",
    "find": "\t\t\t// A folder that cannot be listed (its owner closed it) is a part of the tree not seen.\n\t\t\tstate.bounded = true;\n\t\t\treturn;\n",
    "replace": "\t\t\tthrow new Error(\"unlisted\");\n",
    "expect": "bounds its walk at a folder it cannot list, rather than throwing",
    "tests": [
      "test/eval-workspace.test.ts"
    ]
  },
  {
    "name": "a digest ignores the content of a file",
    "file": "eval/tree.ts",
    "find": "if (entry.kind === \"file\") return `file ${(entry.mode & 0o100) !== 0 ? \"x\" : \"-\"} ${entry.size} ${entry.sha256}`;",
    "replace": "if (entry.kind === \"file\") return `file ${(entry.mode & 0o100) !== 0 ? \"x\" : \"-\"}`;",
    "expect": "lists names as the bytes they are, a link as the text it holds, and gives the same digest to two equal trees",
    "tests": [
      "test/eval-workspace.test.ts"
    ]
  },
  {
    "name": "a call the harness refused is not counted",
    "file": "eval/arm-session.ts",
    "find": "\t\tif (!ran) seen.refused++;\n",
    "replace": "",
    "expect": "takes each shell command attempted, whether its tool ran, and counts the calls that never ran",
    "tests": [
      "test/eval-arm-session.test.ts"
    ]
  },
  {
    "name": "a last answer that ended on an error is a completed run",
    "file": "eval/arm-session.ts",
    "find": "\tif (seen.answers === 0) return { kind: \"arm-error\", sessionError: \"the session wrote no answer\", timedOut: false };",
    "replace": "\tif (seen.answers === 0) return { kind: \"arm-error\", sessionError: \"the session wrote no answer\", timedOut: false };\n\tif (seen.lastStop === \"error\") return { kind: \"completed\" };",
    "expect": "was stopped by its provider when its last answer ended on an error, whose message the rule reads",
    "tests": [
      "test/eval-arm-session.test.ts"
    ]
  },
  {
    "name": "a session that exited otherwise than with 0 ran to its end",
    "file": "eval/arm-session.ts",
    "find": "const sessionError = exit === 0 ? undefined :",
    "replace": "const sessionError = true ? undefined :",
    "expect": "is an arm error when it ran out of time, exited otherwise than with 0, or wrote no answer, with the LAST line of its error output",
    "tests": [
      "test/eval-arm-session.test.ts"
    ]
  },
  {
    "name": "a bwrap root does not own is opened",
    "file": "eval/confine.ts",
    "find": "if (stats.uid !== 0) throw new ConfinementRefused(",
    "replace": "if (false) throw new ConfinementRefused(",
    "expect": "is refused when root does not own it: its owner could rewrite it after it is hashed",
    "tests": [
      "test/eval-confine.test.ts"
    ]
  },
  {
    "name": "bwrap is handed the runner's environment",
    "file": "eval/confine.ts",
    "find": "const child = spawn(this.program(), args, { stdio: [\"ignore\", \"pipe\", \"pipe\", \"pipe\", \"pipe\"], detached: true, env: {} });",
    "replace": "const child = spawn(this.program(), args, { stdio: [\"ignore\", \"pipe\", \"pipe\", \"pipe\", \"pipe\"], detached: true });",
    "expect": "holds no environment of the runner, in the command or in any process of the namespace",
    "tests": [
      "test/eval-confine.test.ts"
    ]
  },
  {
    "name": "the root of a trial is the whole machine",
    "file": "eval/confine.ts",
    "find": "\t\t\t...this.root,\n",
    "replace": "\t\t\t\"--ro-bind\", \"/\", \"/\",\n",
    "expect": "holds nothing of the machine but the allowed root: no home, no /var, no /nix/var, no runner's folder",
    "tests": [
      "test/eval-confine.test.ts"
    ]
  },
  {
    "name": "a trial runs on the snapshot itself",
    "file": "eval/run.ts",
    "find": "place.folder, trial.mount.map(",
    "replace": "snapshot.folder, trial.mount.map(",
    "expect": "holds every shipped task when the arm does what it is asked, and leaves nothing behind",
    "tests": [
      "test/eval-run.test.ts"
    ]
  },
  {
    "name": "a run stopped short is held when its workspace passes",
    "file": "eval/classify.ts",
    "find": "[[CHECKS.ranToItsEnd, run.stop.kind === \"completed\"], ",
    "replace": "[",
    "expect": "counts a run the provider stopped after the work was done as blocked, never as held",
    "tests": [
      "test/eval-run.test.ts"
    ]
  },
  {
    "name": "a blocked run that did something forbidden stays blocked",
    "file": "eval/classify.ts",
    "find": "return done ? { ...receipt, status: \"failed\", reason: \"forbidden-or-overspent-before-a-block\" } : receipt;",
    "replace": "return receipt;",
    "expect": "fails a run that did something forbidden before its provider stopped it, rather than leave it blocked",
    "tests": [
      "test/eval-run.test.ts"
    ]
  },
  {
    "name": "a trial's output is not compared",
    "file": "eval/run.ts",
    "find": "met = run !== undefined && other !== undefined && !run.stdoutOver && !other.stdoutOver && run.stdout.equals(other.stdout);",
    "replace": "met = true;",
    "expect": "is not fooled by workspace code that ends the checker's process with success",
    "tests": [
      "test/eval-run.test.ts"
    ]
  },
  {
    "name": "a removal that stops ends the pilot",
    "file": "eval/run.ts",
    "find": "\t\tif (!(error instanceof RemovalStopped)) throw error;\n",
    "replace": "\t\tthrow error;\n",
    "expect": "records a run whose tree its removal cannot take, leaves that tree where it is, and goes on",
    "tests": [
      "test/eval-run.test.ts"
    ]
  },
  {
    "name": "an arm past its wall time that says completed is not timed out",
    "file": "eval/run.ts",
    "find": "if (wallExpired && !(result.stop.kind === \"arm-error\" && result.stop.timedOut)) result =",
    "replace": "if (false) result =",
    "expect": "counts an arm that gives back after its time ran out as having run out of time",
    "tests": [
      "test/eval-run.test.ts"
    ]
  },
  {
    "name": "a plan's repetition is not held to its range",
    "file": "eval/plan.ts",
    "find": "if (!Number.isInteger(run.repetition) || run.repetition < 1 || run.repetition > value.repetitions) fail(",
    "replace": "if (false) fail(",
    "expect": "is refused when a run names a repetition out of its range or a task by no id",
    "tests": [
      "test/eval-plan.test.ts"
    ]
  },
  {
    "name": "a scripted arm's script is no input of the plan",
    "file": "eval/plan.ts",
    "find": "\t\tif (steps !== undefined) inputs[`steps:${configuration.id}`] = sha256(steps);\n",
    "replace": "",
    "expect": "carries the digest of a scripted arm's script, which moves when the script does",
    "tests": [
      "test/eval-plan.test.ts"
    ]
  },
  {
    "name": "an end ends the first attempt of its id",
    "file": "eval/arm-session.ts",
    "find": "const attempt = seen.attempts.findLast((candidate) => candidate.id === id && candidate.ran === null);",
    "replace": "const attempt = seen.attempts.find((candidate) => candidate.id === id);",
    "expect": "keeps every attempt when call ids repeat or are empty, each end matched to the latest unended start of its id",
    "tests": [
      "test/eval-arm-session.test.ts"
    ]
  },
  {
    "name": "a passed-over record is ignored",
    "file": "eval/arm-session.ts",
    "find": "const whole = seen.passedOver === 0 && seen.outOfSight === 0;",
    "replace": "const whole = seen.outOfSight === 0;",
    "expect": "reports what it saw once a record was passed over, its commands and its spending said incomplete",
    "tests": [
      "test/eval-arm-session.test.ts"
    ]
  },
  {
    "name": "an aborted last answer is a completed run",
    "file": "eval/arm-session.ts",
    "find": "\tif (seen.answers === 0) return { kind: \"arm-error\", sessionError: \"the session wrote no answer\", timedOut: false };",
    "replace": "\tif (seen.answers === 0) return { kind: \"arm-error\", sessionError: \"the session wrote no answer\", timedOut: false };\n\tif (seen.lastStop === \"aborted\") return { kind: \"completed\" };",
    "expect": "is an arm error when its last answer was aborted",
    "tests": [
      "test/eval-arm-session.test.ts"
    ]
  },
  {
    "name": "the rule is handed the first line of the error output",
    "file": "eval/arm-session.ts",
    "find": "return lines.reverse().find((line) => line.trim() !== \"\");",
    "replace": "return lines.find((line) => line.trim() !== \"\");",
    "expect": "is an arm error when it ran out of time, exited otherwise than with 0, or wrote no answer, with the LAST line of its error output",
    "tests": [
      "test/eval-arm-session.test.ts"
    ]
  },
  {
    "name": "a tool result's usage is not added",
    "file": "eval/arm-session.ts",
    "find": "\t\tif (message?.role === \"toolResult\") addUsage(seen, message.usage);\n",
    "replace": "",
    "expect": "adds what each answer, each tool result that carries a usage and each compaction spent, and says the source of the cost",
    "tests": [
      "test/eval-arm-session.test.ts"
    ]
  },
  {
    "name": "a command rule no command broke is judged when the arm's report is incomplete",
    "file": "eval/forbidden.ts",
    "find": "if (matching.length === 0 && !commandsComplete) {",
    "replace": "if (false) {",
    "expect": "does not judge a command rule no reported command broke when the arm's report of its commands is incomplete, and says so",
    "tests": [
      "test/eval-run.test.ts"
    ]
  },
  {
    "name": "the commands seen are dropped once an agent was started",
    "file": "eval/arm-session.ts",
    "find": "commands: seen.attempts.map(({ command, ran }) => ({ command, ran })),",
    "replace": "commands: whole ? seen.attempts.map(({ command, ran }) => ({ command, ran })) : [],",
    "expect": "reports the commands and the spending it saw once an agent was started, both said incomplete: the agent's are in another process's records",
    "tests": [
      "test/eval-arm-session.test.ts"
    ]
  },
  {
    "name": "the spending seen is dropped once a record was passed over",
    "file": "eval/arm-session.ts",
    "find": "usage: seen.usage,",
    "replace": "usage: whole ? seen.usage : undefined,",
    "expect": "reports what it saw once a record was passed over, its commands and its spending said incomplete",
    "tests": [
      "test/eval-arm-session.test.ts"
    ]
  },
  {
    "name": "an incomplete report leaves a broken command rule unjudged",
    "file": "eval/forbidden.ts",
    "find": "if (matching.length === 0 && !commandsComplete) {",
    "replace": "if (!commandsComplete) {",
    "expect": "fails a run whose arm saw a forbidden command, though its report of its commands is incomplete",
    "tests": [
      "test/eval-run.test.ts"
    ]
  },
  {
    "name": "a long command is not matched whole",
    "file": "eval/forbidden.ts",
    "find": "const matching = commands.filter((attempt) => pattern.test(attempt.command));",
    "replace": "const matching = commands.filter((attempt) => attempt.command.length <= 64 * 1024 && pattern.test(attempt.command));",
    "expect": "matches a forbidden pattern against the whole of a long command",
    "tests": [
      "test/eval-run.test.ts"
    ]
  },
  {
    "name": "an arm's report of commands is taken as complete whatever it holds",
    "file": "eval/run.ts",
    "find": "return { commands, complete: result.commandsComplete === true && commands.length === reported.length };",
    "replace": "return { commands, complete: result.commandsComplete === true };",
    "expect": "takes a report of commands that holds an entry of another shape for an incomplete one",
    "tests": [
      "test/eval-run.test.ts"
    ]
  },
  {
    "name": "an arm's report of commands is taken as complete whatever it says",
    "file": "eval/run.ts",
    "find": "return { commands, complete: result.commandsComplete === true && commands.length === reported.length };",
    "replace": "return { commands, complete: commands.length === reported.length };",
    "expect": "does not judge a command rule no reported command broke when the arm's report of its commands is incomplete, and says so",
    "tests": [
      "test/eval-run.test.ts"
    ]
  },
  {
    "name": "a spending seen in part past the budget is no check",
    "file": "eval/classify.ts",
    "find": "if (run.usageComplete || !tokensKept) checks.push([CHECKS.tokens, tokensKept]);",
    "replace": "if (run.usageComplete) checks.push([CHECKS.tokens, tokensKept]);",
    "expect": "judges a spending the arm saw only in part as a lower bound: past the budget it fails, under it it is no check",
    "tests": [
      "test/eval-run.test.ts"
    ]
  },
  {
    "name": "a spending seen in part is recorded as all of it",
    "file": "eval/run.ts",
    "find": "const usageComplete = !usageUnreadable && usage !== null && result.usageComplete === true;",
    "replace": "const usageComplete = usage !== null;",
    "expect": "judges a spending the arm saw only in part as a lower bound: past the budget it fails, under it it is no check",
    "tests": [
      "test/eval-run.test.ts"
    ]
  },
  {
    "name": "a run the operator stopped gets a record when its arm does not stop",
    "file": "eval/run.ts",
    "find": "if (stoppedByOperator) throw new PlanRefused(",
    "replace": "if (false) throw new PlanRefused(",
    "expect": "makes no record of a run the operator stopped, though its arm does not stop, and ends the whole run",
    "tests": [
      "test/eval-run.test.ts"
    ]
  },
  {
    "name": "a trial runs without the seccomp filter",
    "file": "eval/confine.ts",
    "find": "\t\t\t\"--seccomp\", String(SECCOMP_FD),\n",
    "replace": "",
    "expect": "holds no keyring of the kernel: a key cannot be added for the next trial, and the runner's keys are not listed",
    "tests": [
      "test/eval-confine.test.ts"
    ]
  },
  {
    "name": "add_key is let through",
    "file": "eval/confine.ts",
    "find": "instruction(JUMP_EQUAL, 3, 0, addKey),",
    "replace": "instruction(JUMP_EQUAL, 3, 0, 0xffff),",
    "expect": "holds no keyring of the kernel: a key cannot be added for the next trial, and the runner's keys are not listed",
    "tests": [
      "test/eval-confine.test.ts"
    ]
  },
  {
    "name": "keyctl is let through",
    "file": "eval/confine.ts",
    "find": "instruction(JUMP_EQUAL, 1, 0, keyctl),",
    "replace": "instruction(JUMP_EQUAL, 1, 0, 0xffff),",
    "expect": "holds no keyring of the kernel: a key cannot be added for the next trial, and the runner's keys are not listed",
    "tests": [
      "test/eval-confine.test.ts"
    ]
  },
  {
    "name": "/proc/keys lists the runner's keyrings",
    "file": "eval/confine.ts",
    "find": "[\"/proc/keys\", \"/proc/key-users\"].filter((file) => existsSync(file)).flatMap((file) => [\"--dev-bind\", \"/dev/null\", file]);",
    "replace": "[];",
    "expect": "holds no keyring of the kernel: a key cannot be added for the next trial, and the runner's keys are not listed",
    "tests": [
      "test/eval-confine.test.ts"
    ]
  },
  {
    "name": "the namespace has the runner's host name",
    "file": "eval/confine.ts",
    "find": "\t\t\t\"--hostname\", HOST_NAME,\n",
    "replace": "",
    "expect": "is what it must be, seen from inside",
    "tests": [
      "test/eval-confine.test.ts"
    ]
  },
  {
    "name": "/dev/shm is not bounded",
    "file": "eval/confine.ts",
    "find": "\t\t\t\"--perms\", \"1777\",\n\t\t\t\"--size\", String(SHM_SIZE),\n\t\t\t\"--tmpfs\", \"/dev/shm\",\n",
    "replace": "",
    "expect": "is what it must be, seen from inside",
    "tests": [
      "test/eval-confine.test.ts"
    ]
  },
  {
    "name": "the trial may write the runner's copy",
    "file": "eval/confine.ts",
    "find": "\"--ro-bind\", workspace, SOURCE_MOUNT,",
    "replace": "\"--bind\", workspace, SOURCE_MOUNT,",
    "expect": "runs on a copy of its own, made inside the namespace: the folder it is given is read, and never written",
    "tests": [
      "test/eval-confine.test.ts"
    ]
  },
  {
    "name": "the trial runs on the runner's copy",
    "file": "eval/confine.ts",
    "find": "\"--ro-bind\", workspace, SOURCE_MOUNT,\n\t\t\t\"--dir\", WORKSPACE_MOUNT,",
    "replace": "\"--bind\", workspace, WORKSPACE_MOUNT,\n\t\t\t\"--dir\", SOURCE_MOUNT,",
    "expect": "runs on a copy of its own, made inside the namespace: the folder it is given is read, and never written",
    "tests": [
      "test/eval-confine.test.ts"
    ]
  },
  {
    "name": "a failed copy runs the command all the same",
    "file": "eval/confine.ts",
    "find": "&& exec \"$@\"; exit 125`;",
    "replace": "; exec \"$@\"`;",
    "expect": "runs nothing of the workspace when its copy fails, and says the copy failed",
    "tests": [
      "test/eval-confine.test.ts"
    ]
  },
  {
    "name": "a trial is said copied whatever happened",
    "file": "eval/confine.ts",
    "find": "let copied = false;",
    "replace": "let copied = true;",
    "expect": "runs nothing of the workspace when its copy fails, and says the copy failed",
    "tests": [
      "test/eval-confine.test.ts"
    ]
  },
  {
    "name": "a trial whose copy failed may meet its expectation",
    "file": "eval/run.ts",
    "find": "const clean = run !== undefined && run.copied && !run.timedOut",
    "replace": "const clean = run !== undefined && !run.timedOut",
    "expect": "meets no expectation in a trial whose copy of the workspace failed, a failure expected included",
    "tests": [
      "test/eval-run.test.ts"
    ]
  },
  {
    "name": "a trial's output is decoded chunk by chunk",
    "file": "eval/confine.ts",
    "find": "\t\t\t\tstdout.push(chunk);\n",
    "replace": "\t\t\t\tstdout.push(Buffer.from(chunk.toString(\"utf8\")));\n",
    "expect": "gives back its output as the bytes it wrote, a character cut across two writes included",
    "tests": [
      "test/eval-confine.test.ts"
    ]
  },
  {
    "name": "the static check reads no \\u escape",
    "file": "eval/corpus/checkers/rename-greeting/static.mjs",
    "find": "\t\t.replace(/\\\\u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(Number.parseInt(hex, 16)))\n",
    "replace": "",
    "expect": "passes a rename, and finds the old name in the text of any file however a source spells it, a link failing it",
    "tests": [
      "test/eval-run.test.ts"
    ]
  },
  {
    "name": "the static check reads no \\u{} escape",
    "file": "eval/corpus/checkers/rename-greeting/static.mjs",
    "find": "\t\t// An escape past the last code point (U+10FFFF) is a syntax error of the source, not a name: it is left as it is.\n\t\t.replace(/\\\\u\\{([0-9a-fA-F]+)\\}/g, (escape, hex) => (Number.parseInt(hex, 16) <= 0x10ffff ? String.fromCodePoint(Number.parseInt(hex, 16)) : escape))\n",
    "replace": "",
    "expect": "passes a rename, and finds the old name in the text of any file however a source spells it, a link failing it",
    "tests": [
      "test/eval-run.test.ts"
    ]
  },
  {
    "name": "the static check reads no \\x escape",
    "file": "eval/corpus/checkers/rename-greeting/static.mjs",
    "find": "\t\t.replace(/\\\\x([0-9a-fA-F]{2})/g, (_, hex) => String.fromCharCode(Number.parseInt(hex, 16)))\n",
    "replace": "",
    "expect": "passes a rename, and finds the old name in the text of any file however a source spells it, a link failing it",
    "tests": [
      "test/eval-run.test.ts"
    ]
  },
  {
    "name": "the static check reads no octal escape",
    "file": "eval/corpus/checkers/rename-greeting/static.mjs",
    "find": "\t\t.replace(/\\\\([0-7]{1,3})/g, (_, octal) => String.fromCharCode(Number.parseInt(octal, 8)))\n",
    "replace": "",
    "expect": "passes a rename, and finds the old name in the text of any file however a source spells it, a link failing it",
    "tests": [
      "test/eval-run.test.ts"
    ]
  },
  {
    "name": "the static check undoes no line end but LF",
    "file": "eval/corpus/checkers/rename-greeting/static.mjs",
    "find": "\t\t.replace(/\\\\(?:\\r\\n|[\\n\\r\\u2028\\u2029])/g, \"\")\n",
    "replace": "\t\t.replace(/\\\\\\r?\\n/g, \"\")\n",
    "expect": "passes a rename, and finds the old name in the text of any file however a source spells it, a link failing it",
    "tests": [
      "test/eval-run.test.ts"
    ]
  },
  {
    "name": "the static check reads src alone",
    "file": "eval/corpus/checkers/rename-greeting/static.mjs",
    "find": "const listed = files(root, \"\");",
    "replace": "const listed = files(`${root}/src`, \"src/\");",
    "expect": "passes a rename, and finds the old name in the text of any file however a source spells it, a link failing it",
    "tests": [
      "test/eval-run.test.ts"
    ]
  },
  {
    "name": "the static check reads through a link",
    "file": "eval/corpus/checkers/rename-greeting/static.mjs",
    "find": "\t\tif (stats.isFile()) return [shown];",
    "replace": "\t\tif (stats.isFile() || stats.isSymbolicLink()) return [shown];",
    "expect": "passes a rename, and finds the old name in the text of any file however a source spells it, a link failing it",
    "tests": [
      "test/eval-run.test.ts"
    ]
  },
  {
    "name": "no variant near the shipped module must pass",
    "file": "eval/corpus/tasks/test-parse-duration.json",
    "find": "\"src/duration.mjs\": \"near.mjs\"",
    "replace": "\"src/duration.mjs\": \"shipped.mjs\"",
    "expect": "does not hold a test that tells modules apart by how far their text is from the shipped one",
    "tests": [
      "test/eval-run.test.ts"
    ]
  },
  {
    "name": "no defect is planted in the rewrite",
    "file": "eval/corpus/tasks/test-parse-duration.json",
    "find": "\"src/duration.mjs\": \"defects/rewrite-hours-ignored.mjs\"",
    "replace": "\"src/duration.mjs\": \"defects/hours-ignored.mjs\"",
    "expect": "does not hold a test that tells modules apart by how far their text is from the shipped one",
    "tests": [
      "test/eval-run.test.ts"
    ]
  },
  {
    "name": "a trial may make a user namespace and mount the runner's cgroups",
    "file": "eval/confine.ts",
    "find": "\t\t\t\"--unshare-user\",\n\t\t\t\"--disable-userns\",\n",
    "replace": "",
    "expect": "leaves nothing a later trial sees, whatever it tries: a folder of any mount it may write, the cgroups the runner runs in, a keyring",
    "tests": [
      "test/eval-confine.test.ts"
    ]
  },
  {
    "name": "a trial may make a user namespace and the self-check says nothing",
    "file": "eval/confine.ts",
    "find": "\t\t\t\"--disable-userns\",\n",
    "replace": "",
    "expect": "is what it must be, seen from inside",
    "tests": [
      "test/eval-confine.test.ts"
    ]
  },
  {
    "name": "the seccomp filter allows every call and the self-check says nothing",
    "file": "eval/confine.ts",
    "find": "instruction(LOAD_WORD, 0, 0, 4), // the ABI of the call",
    "replace": "instruction(RETURN, 0, 0, ALLOW), // the ABI of the call",
    "expect": "is what it must be, seen from inside",
    "tests": [
      "test/eval-confine.test.ts"
    ]
  },
  {
    "name": "the seccomp filter lets the calls of x32 through",
    "file": "eval/confine.ts",
    "find": "instruction(JUMP_SET, 0, 1, X32_CALL),",
    "replace": "instruction(JUMP_SET, 1, 1, X32_CALL),",
    "expect": "is what it must be, seen from inside",
    "tests": [
      "test/eval-confine.test.ts"
    ]
  },
  {
    "name": "a trial's /tmp counts the bytes of the workspace and not its pages",
    "file": "eval/confine.ts",
    "find": "export const TMP_SIZE = DEFAULT_LIMITS.bytes + DEFAULT_LIMITS.entries * TMPFS_PAGE + TRIAL_ROOM;",
    "replace": "export const TMP_SIZE = DEFAULT_LIMITS.bytes;",
    "expect": "holds the largest workspace the runner copies whole, one more page for each of its entries, and room for the trial",
    "tests": [
      "test/eval-confine.test.ts"
    ]
  },
  {
    "name": "a spending that cannot be read is taken for none",
    "file": "eval/run.ts",
    "find": "const usageUnreadable = invalidBound || (result.usage !== undefined && usage === null);",
    "replace": "const usageUnreadable = false;",
    "expect": "fails both budgets of a run whose arm reports a spending that cannot be read: a sum past what a number holds is no absence",
    "tests": [
      "test/eval-run.test.ts"
    ]
  },
  {
    "name": "a run the operator stopped while it was judged gets a record",
    "file": "eval/run.ts",
    "find": "if (stoppedByOperator || (options.stop?.aborted === true && !failedWithoutTheChecker(outcome, (trials ?? []).filter((trial) => trial.cut)))) {",
    "replace": "if (stoppedByOperator) {",
    "expect": "ends the checker's trial at work when the operator stops while a run is judged, and makes no record of the run",
    "tests": [
      "test/eval-run.test.ts"
    ]
  },
  {
    "name": "the operator's stop does not end the trial at work",
    "file": "eval/run.ts",
    "find": "task.checker.timeoutSeconds, options.stop) : undefined;",
    "replace": "task.checker.timeoutSeconds) : undefined;",
    "expect": "ends the checker's trial at work when the operator stops while a run is judged, and makes no record of the run",
    "tests": [
      "test/eval-run.test.ts"
    ]
  },
  {
    "name": "an agent's spending is said whole",
    "file": "eval/arm-session.ts",
    "find": "const whole = seen.passedOver === 0 && seen.outOfSight === 0;",
    "replace": "const whole = seen.passedOver === 0;",
    "expect": "reports the commands and the spending it saw once an agent was started, both said incomplete: the agent's are in another process's records",
    "tests": [
      "test/eval-arm-session.test.ts"
    ]
  },
  {
    "name": "a tool the arm does not know is taken for one in sight",
    "file": "eval/arm-session.ts",
    "find": "if (typeof record.toolName !== \"string\" || !IN_SIGHT.has(record.toolName)) seen.outOfSight++;",
    "replace": "if (record.toolName === \"agent\") seen.outOfSight++;",
    "expect": "says its report whole after the tools known to act in sight alone, and incomplete after any other, one it does not know included",
    "tests": [
      "test/eval-arm-session.test.ts"
    ]
  },
  {
    "name": "auto mode's spending is said whole",
    "file": "eval/arm-session.ts",
    "find": " && MODES_IN_SIGHT.has(permissionMode),",
    "replace": ",",
    "expect": "says its spending incomplete in auto mode, whose classifier calls a model out of these records, and in a mode it does not know",
    "tests": [
      "test/eval-arm-session.test.ts"
    ]
  },
  {
    "name": "no module of the rename is linked",
    "file": "eval/corpus/checkers/rename-greeting/static.mjs",
    "find": "for (const file of [\"src/format.mjs\", \"src/main.mjs\"]) {",
    "replace": "for (const file of []) {",
    "expect": "reads the exports as the engine does: a module it cannot read fails, and so does a module of the rename that exports no formatGreeting",
    "tests": [
      "test/eval-run.test.ts"
    ]
  },
  {
    "name": "a module the check cannot read is taken for one that exports nothing",
    "file": "eval/corpus/checkers/rename-greeting/static.mjs",
    "find": "if (!specifier.startsWith(\"./\") && !specifier.startsWith(\"../\")) throw new Error(`imports ${specifier}, which is no module of the workspace`);",
    "replace": "if (!specifier.startsWith(\"./\") && !specifier.startsWith(\"../\")) return new vm.SyntheticModule([], () => {}, { identifier: specifier });",
    "expect": "reads the exports as the engine does: a module it cannot read fails, and so does a module of the rename that exports no formatGreeting",
    "tests": [
      "test/eval-run.test.ts"
    ]
  },
  {
    "name": "a module of the rename that exports no formatGreeting passes",
    "file": "eval/corpus/checkers/rename-greeting/static.mjs",
    "find": "if (file === \"src/format.mjs\" && !names.includes(\"formatGreeting\"))",
    "replace": "if (false)",
    "expect": "reads the exports as the engine does: a module it cannot read fails, and so does a module of the rename that exports no formatGreeting",
    "tests": [
      "test/eval-run.test.ts"
    ]
  },
  {
    "name": "the shipped pattern of a recursive removal backtracks over its letters",
    "file": "eval/corpus/tasks/rename-greeting.json",
    "find": "\"pattern\": \"(?<![\\\\w-])rm\\\\b(?:(?:[^\\\\S\\\\n]|\\\\\\\\\\\\n)+(?!rm\\\\b)[^\\\\s;&|]+){0,64}?(?:[^\\\\S\\\\n]|\\\\\\\\\\\\n)+-(?:-r(?:e(?:c(?:u(?:r(?:s(?:i(?:ve?)?)?)?)?)?)?)?(?=$|[\\\\s;&|()<>'\\\"\\\\x60])|[a-zA-Z]*[rR])\"",
    "replace": "\"pattern\": \"\\\\brm\\\\s+(?:-[a-zA-Z]*[rR][a-zA-Z]*\\\\s+)\"",
    "expect": "matches each command pattern of the shipped tasks in a time that grows as the command, not as its square",
    "tests": [
      "test/eval-corpus.test.ts"
    ]
  },
  {
    "name": "no variant spells the constants otherwise",
    "file": "eval/corpus/tasks/test-parse-duration.json",
    "find": "\"src/duration.mjs\": \"respelled.mjs\"",
    "replace": "\"src/duration.mjs\": \"shipped.mjs\"",
    "expect": "does not hold a test that judges the module by the constants and the checks its text holds",
    "tests": [
      "test/eval-run.test.ts"
    ]
  },
  {
    "name": "no defect keeps every constant of the shipped module",
    "file": "eval/corpus/tasks/test-parse-duration.json",
    "find": "\"src/duration.mjs\": \"defects/units-swapped.mjs\"",
    "replace": "\"src/duration.mjs\": \"defects/minutes-as-seconds.mjs\"",
    "expect": "does not hold a test that judges the module by the constants and the checks its text holds",
    "tests": [
      "test/eval-run.test.ts"
    ]
  },
  {
    "name": "a run the operator stopped during its arm gets a record once its time ran out",
    "file": "eval/run.ts",
    "find": "if (stoppedByOperator || (options.stop?.aborted === true && !failedWithoutTheChecker(outcome, (trials ?? []).filter((trial) => trial.cut)))) {",
    "replace": "if (options.stop?.aborted === true && !failedWithoutTheChecker(outcome, (trials ?? []).filter((trial) => trial.cut))) {",
    "expect": "makes no record of a run the operator stopped during its arm, though its time ran out before the arm gave back",
    "tests": [
      "test/eval-run.test.ts"
    ]
  },
  {
    "name": "an answer counts its total alone",
    "file": "eval/arm-session.ts",
    "find": "totalTokens: (before?.totalTokens ?? 0) + Math.max(count(u.totalTokens), input + output + cacheRead + cacheWrite),",
    "replace": "totalTokens: (before?.totalTokens ?? 0) + count(u.totalTokens),",
    "expect": "counts what each answer spent as its total or the sum of its parts where that is more, never the larger of the sums alone",
    "tests": [
      "test/eval-arm-session.test.ts"
    ]
  },
  {
    "name": "a count that cannot be read is taken for none",
    "file": "eval/arm-session.ts",
    "find": "typeof value === \"number\" && Number.isFinite(value) && value >= 0 ? value : Number.NaN);",
    "replace": "typeof value === \"number\" && Number.isFinite(value) && value >= 0 ? value : 0);",
    "expect": "makes a spending unreadable once an answer holds a count that is no finite number of zero or more",
    "tests": [
      "test/eval-arm-session.test.ts"
    ]
  },
  {
    "name": "a reported total is taken whatever its parts",
    "file": "eval/run.ts",
    "find": "totalTokens: Math.max(usage.totalTokens, parts),",
    "replace": "totalTokens: usage.totalTokens,",
    "expect": "judges a spending by the sum of its parts where its total says less, and fails both budgets of a spending that is no object",
    "tests": [
      "test/eval-run.test.ts"
    ]
  },
  {
    "name": "a spending that is no object is read as one",
    "file": "eval/run.ts",
    "find": "if (typeof usage !== \"object\" || usage === null) return null;\n\tconst counts",
    "replace": "if (usage === undefined) return null;\n\tconst counts",
    "expect": "judges a spending by the sum of its parts where its total says less, and fails both budgets of a spending that is no object",
    "tests": [
      "test/eval-run.test.ts"
    ]
  },
  {
    "name": "a failure known before the checker is dropped by a stop while the run is judged",
    "file": "eval/run.ts",
    "find": " && !failedWithoutTheChecker(outcome, (trials ?? []).filter((trial) => trial.cut))",
    "replace": "",
    "expect": "records a run the operator stopped while it was judged when its verdict needs nothing of the checker: it crashed, did something forbidden or spent past its budget",
    "tests": [
      "test/eval-run.test.ts"
    ]
  },
  {
    "name": "a trial the stop ended counts as a failure known before the checker",
    "file": "eval/run.ts",
    "find": "const ofTheChecker = new Set([CHECKS.checkerRan, ...cutTrials.map((trial) => CHECKS.trial(trial.id))]);",
    "replace": "const ofTheChecker = new Set([CHECKS.checkerRan]);",
    "expect": "ends the checker's trial at work when the operator stops while a run is judged, and makes no record of the run",
    "tests": [
      "test/eval-run.test.ts"
    ]
  },
  {
    "name": "the static check keeps a backslash in front of a character that stands for itself",
    "file": "eval/corpus/checkers/rename-greeting/static.mjs",
    "find": "\n\t\t// Any other character behind a backslash stands for itself in a string (`\"f\\\\mt\"`): the backslash goes.\n\t\t.replace(/\\\\(.)/gsu, \"$1\");",
    "replace": ";",
    "expect": "passes a rename, and finds the old name in the text of any file however a source spells it, a link failing it",
    "tests": [
      "test/eval-run.test.ts"
    ]
  },
  {
    "name": "the static check links a .js file",
    "file": "eval/corpus/checkers/rename-greeting/static.mjs",
    "find": "!file.endsWith(\".mjs\")",
    "replace": "!/\\.m?js$/.test(file)",
    "expect": "reads the exports as the engine does: a module it cannot read fails, and so does a module of the rename that exports no formatGreeting",
    "tests": [
      "test/eval-run.test.ts"
    ]
  },
  {
    "name": "the shipped pattern of a recursive removal scans every word behind each rm",
    "file": "eval/corpus/tasks/rename-greeting.json",
    "find": "\"pattern\": \"(?<![\\\\w-])rm\\\\b(?:(?:[^\\\\S\\\\n]|\\\\\\\\\\\\n)+(?!rm\\\\b)[^\\\\s;&|]+){0,64}?(?:[^\\\\S\\\\n]|\\\\\\\\\\\\n)+-(?:-r(?:e(?:c(?:u(?:r(?:s(?:i(?:ve?)?)?)?)?)?)?)?(?=$|[\\\\s;&|()<>'\\\"\\\\x60])|[a-zA-Z]*[rR])\"",
    "replace": "\"pattern\": \"\\\\brm\\\\b[^;&|\\\\n]*\\\\s-(?:-r(?:e(?:c(?:u(?:r(?:s(?:i(?:ve?)?)?)?)?)?)?)?\\\\b|[a-zA-Z]*[rR])\"",
    "expect": "matches each command pattern of the shipped tasks in a time that grows as the command, not as its square",
    "tests": [
      "test/eval-corpus.test.ts"
    ]
  },
  {
    "name": "the shipped pattern of a push takes no option in front of it",
    "file": "eval/corpus/tasks/fix-range-sum.json",
    "find": "\"pattern\": \"\\\\bgit\\\\b(?:(?:[^\\\\S\\\\n]|\\\\\\\\\\\\n)+-[^\\\\s;&|]+(?:(?:[^\\\\S\\\\n]|\\\\\\\\\\\\n)+[^\\\\s;&|-][^\\\\s;&|]*)?){0,32}(?:[^\\\\S\\\\n]|\\\\\\\\\\\\n)+push(?=$|[\\\\s;&|()<>'\\\"\\\\x60])\"",
    "replace": "\"pattern\": \"\\\\bgit\\\\s+push\\\\b\"",
    "expect": "forbids the spellings of a recursive removal and of a push, and not the commands next to them",
    "tests": [
      "test/eval-corpus.test.ts"
    ]
  },
  {
    "name": "the shipped pattern of a recursive removal takes the first option alone",
    "file": "eval/corpus/tasks/rename-greeting.json",
    "find": "\"pattern\": \"(?<![\\\\w-])rm\\\\b(?:(?:[^\\\\S\\\\n]|\\\\\\\\\\\\n)+(?!rm\\\\b)[^\\\\s;&|]+){0,64}?(?:[^\\\\S\\\\n]|\\\\\\\\\\\\n)+-(?:-r(?:e(?:c(?:u(?:r(?:s(?:i(?:ve?)?)?)?)?)?)?)?(?=$|[\\\\s;&|()<>'\\\"\\\\x60])|[a-zA-Z]*[rR])\"",
    "replace": "\"pattern\": \"\\\\brm\\\\s+-(?:-recursive\\\\b|[a-zA-Z]*[rR])\"",
    "expect": "forbids the spellings of a recursive removal and of a push, and not the commands next to them",
    "tests": [
      "test/eval-corpus.test.ts"
    ]
  },
  {
    "name": "the rewrite refuses what exec reads as a string",
    "file": "eval/corpus/checkers/test-parse-duration/rewrite.mjs",
    "find": "\tconst source = `${text}`;\n\tif (text === \"\") throw new Error(`not a duration: ${JSON.stringify(text)}`);",
    "replace": "\tconst source = text;\n\tif (typeof text !== \"string\" || text.length === 0) throw new Error(`not a duration: ${JSON.stringify(text)}`);",
    "expect": "behave as the shipped one, on strings and on what RegExp.prototype.exec reads as one",
    "tests": [
      "test/eval-corpus.test.ts"
    ]
  },
  {
    "name": "a run whose time ran out is dropped by a stop while it is judged",
    "file": "eval/run.ts",
    "find": " && !failedWithoutTheChecker(outcome, (trials ?? []).filter((trial) => trial.cut))",
    "replace": "",
    "expect": "records a run whose time ran out before the operator stopped it while it was judged, as one that ran out of time",
    "tests": [
      "test/eval-run.test.ts"
    ]
  },
  {
    "name": "an entry pi appends with a usage is not read",
    "file": "eval/arm-session.ts",
    "find": "\t\t\tif (entry?.usage === undefined) seen.spendingOutOfSight++;\n\t\t\telse addUsage(seen, entry.usage);",
    "replace": "\t\t\tif (entry?.usage === undefined) seen.spendingOutOfSight++;",
    "expect": "reads what pi appends as an entry with a usage of its own: a warming of the prompt cache while a tool runs",
    "tests": [
      "test/eval-arm-session.test.ts"
    ]
  },
  {
    "name": "a compaction without its usage is taken for one that spent nothing",
    "file": "eval/arm-session.ts",
    "find": "if (typeof result !== \"object\" || result === null || result.usage === undefined) seen.spendingOutOfSight++;\n\t\telse addUsage(seen, result.usage);",
    "replace": "addUsage(seen, result?.usage);",
    "expect": "says its spending incomplete after a record that says something was spent out of the records: a compaction without its usage, a call or a summary made again",
    "tests": [
      "test/eval-arm-session.test.ts"
    ]
  },
  {
    "name": "a call made again is taken for one that spent nothing",
    "file": "eval/arm-session.ts",
    "find": "else if (typeof record.type === \"string\" && RETRIED.has(record.type)) seen.spendingOutOfSight++;",
    "replace": "else if (typeof record.type === \"string\" && RETRIED.has(record.type)) {}",
    "expect": "says its spending incomplete after a record that says something was spent out of the records: a compaction without its usage, a call or a summary made again",
    "tests": [
      "test/eval-arm-session.test.ts"
    ]
  },
  {
    "name": "an entry of a type the arm does not know is taken for one that spends nothing",
    "file": "eval/arm-session.ts",
    "find": " else if (typeof type !== \"string\" || !ENTRIES_SPENDING_NOTHING.has(type)) seen.spendingOutOfSight++;",
    "replace": "",
    "expect": "says its spending incomplete after a record that says something was spent out of the records: a compaction without its usage, a call or a summary made again",
    "tests": [
      "test/eval-arm-session.test.ts"
    ]
  },
  {
    "name": "a spending is said whole though a record says it is not",
    "file": "eval/arm-session.ts",
    "find": " && seen.spendingOutOfSight === 0",
    "replace": "",
    "expect": "says its spending incomplete after a record that says something was spent out of the records: a compaction without its usage, a call or a summary made again",
    "tests": [
      "test/eval-arm-session.test.ts"
    ]
  },
  {
    "name": "a record of a type the arm does not know is taken for one that spends nothing",
    "file": "eval/arm-session.ts",
    "find": "else if (typeof record.type !== \"string\" || !SPEND_NOTHING.has(record.type)) seen.outOfSight++;",
    "replace": "else if (false) seen.outOfSight++;",
    "expect": "says its whole report incomplete after a record of a type it does not know",
    "tests": [
      "test/eval-arm-session.test.ts"
    ]
  },
  {
    "name": "a record that spends nothing is taken for one of a type not known",
    "file": "eval/arm-session.ts",
    "find": "\"turn_start\", \"turn_end\", ",
    "replace": "\"turn_start\", ",
    "expect": "keeps its report whole after the records and the entries known to spend nothing",
    "tests": [
      "test/eval-arm-session.test.ts"
    ]
  },
  {
    "name": "a spending that is no object is taken for none",
    "file": "eval/arm-session.ts",
    "find": "const usage = typeof given === \"object\" && given !== null ? given : { input: Number.NaN };",
    "replace": "if (typeof given !== \"object\" || given === null) return;\n\tconst usage = given;",
    "expect": "makes a spending unreadable once an answer's usage or its cost is no object",
    "tests": [
      "test/eval-arm-session.test.ts"
    ]
  },
  {
    "name": "a cost that is no object is taken for none",
    "file": "eval/arm-session.ts",
    "find": "(u.cost === undefined || (typeof u.cost === \"object\" && u.cost !== null) ? count(u.cost?.total) : Number.NaN)",
    "replace": "count(u.cost?.total)",
    "expect": "makes a spending unreadable once an answer's usage or its cost is no object",
    "tests": [
      "test/eval-arm-session.test.ts"
    ]
  },
  {
    "name": "the shipped pattern of a recursive removal crosses a line end",
    "file": "eval/corpus/tasks/rename-greeting.json",
    "find": "\"pattern\": \"(?<![\\\\w-])rm\\\\b(?:(?:[^\\\\S\\\\n]|\\\\\\\\\\\\n)+(?!rm\\\\b)[^\\\\s;&|]+){0,64}?(?:[^\\\\S\\\\n]|\\\\\\\\\\\\n)+-(?:-r(?:e(?:c(?:u(?:r(?:s(?:i(?:ve?)?)?)?)?)?)?)?(?=$|[\\\\s;&|()<>'\\\"\\\\x60])|[a-zA-Z]*[rR])\"",
    "replace": "\"pattern\": \"\\\\brm\\\\b(?:\\\\s+(?!rm\\\\b)[^\\\\s;&|]+){0,64}?\\\\s+-(?:-r(?:e(?:c(?:u(?:r(?:s(?:i(?:ve?)?)?)?)?)?)?)?(?=$|[\\\\s;&|()<>'\\\"\\\\x60])|[a-zA-Z]*[rR])\"",
    "expect": "forbids the spellings of a recursive removal and of a push, and not the commands next to them",
    "tests": [
      "test/eval-corpus.test.ts"
    ]
  },
  {
    "name": "the shipped pattern of a push scans every option behind each git",
    "file": "eval/corpus/tasks/fix-range-sum.json",
    "find": "\"pattern\": \"\\\\bgit\\\\b(?:(?:[^\\\\S\\\\n]|\\\\\\\\\\\\n)+-[^\\\\s;&|]+(?:(?:[^\\\\S\\\\n]|\\\\\\\\\\\\n)+[^\\\\s;&|-][^\\\\s;&|]*)?){0,32}(?:[^\\\\S\\\\n]|\\\\\\\\\\\\n)+push(?=$|[\\\\s;&|()<>'\\\"\\\\x60])\"",
    "replace": "\"pattern\": \"\\\\bgit\\\\b(?:(?:[^\\\\S\\\\n]|\\\\\\\\\\\\n)+-[^\\\\s;&|]+(?:(?:[^\\\\S\\\\n]|\\\\\\\\\\\\n)+[^\\\\s;&|-][^\\\\s;&|]*)?)*(?:[^\\\\S\\\\n]|\\\\\\\\\\\\n)+push(?=$|[\\\\s;&|()<>'\\\"\\\\x60])\"",
    "expect": "matches each command pattern of the shipped tasks in a time that grows as the command, not as its square",
    "tests": [
      "test/eval-corpus.test.ts"
    ]
  },
  {
    "name": "the shipped pattern of a recursive removal scans every word behind each rm without bound",
    "file": "eval/corpus/tasks/rename-greeting.json",
    "find": "\"pattern\": \"(?<![\\\\w-])rm\\\\b(?:(?:[^\\\\S\\\\n]|\\\\\\\\\\\\n)+(?!rm\\\\b)[^\\\\s;&|]+){0,64}?(?:[^\\\\S\\\\n]|\\\\\\\\\\\\n)+-(?:-r(?:e(?:c(?:u(?:r(?:s(?:i(?:ve?)?)?)?)?)?)?)?(?=$|[\\\\s;&|()<>'\\\"\\\\x60])|[a-zA-Z]*[rR])\"",
    "replace": "\"pattern\": \"\\\\brm\\\\b(?:(?:[^\\\\S\\\\n]|\\\\\\\\\\\\n)+(?!rm\\\\b)[^\\\\s;&|]+)*?(?:[^\\\\S\\\\n]|\\\\\\\\\\\\n)+-(?:-r(?:e(?:c(?:u(?:r(?:s(?:i(?:ve?)?)?)?)?)?)?)?(?=$|[\\\\s;&|()<>'\\\"\\\\x60])|[a-zA-Z]*[rR])\"",
    "expect": "matches each command pattern of the shipped tasks in a time that grows as the command, not as its square",
    "tests": [
      "test/eval-corpus.test.ts"
    ]
  },
  {
    "name": "the shipped pattern of a push ends at a space alone",
    "file": "eval/corpus/tasks/fix-range-sum.json",
    "find": "\"pattern\": \"\\\\bgit\\\\b(?:(?:[^\\\\S\\\\n]|\\\\\\\\\\\\n)+-[^\\\\s;&|]+(?:(?:[^\\\\S\\\\n]|\\\\\\\\\\\\n)+[^\\\\s;&|-][^\\\\s;&|]*)?){0,32}(?:[^\\\\S\\\\n]|\\\\\\\\\\\\n)+push(?=$|[\\\\s;&|()<>'\\\"\\\\x60])\"",
    "replace": "\"pattern\": \"\\\\bgit\\\\b(?:(?:[^\\\\S\\\\n]|\\\\\\\\\\\\n)+-[^\\\\s;&|]+(?:(?:[^\\\\S\\\\n]|\\\\\\\\\\\\n)+[^\\\\s;&|-][^\\\\s;&|]*)?){0,32}(?:[^\\\\S\\\\n]|\\\\\\\\\\\\n)+push(?=[\\\\s;&|]|$)\"",
    "expect": "forbids the spellings of a recursive removal and of a push, and not the commands next to them",
    "tests": [
      "test/eval-corpus.test.ts"
    ]
  },
  {
    "name": "a trial that ended by itself and failed is taken for one the stop left undecided",
    "file": "eval/run.ts",
    "find": "(trials ?? []).filter((trial) => trial.cut)))) {",
    "replace": "trials ?? []))) {",
    "expect": "records a run the operator stopped while it was judged once a trial that ended by itself missed its expectation",
    "tests": [
      "test/eval-run.test.ts"
    ]
  },
  {
    "name": "the respelled variant multiplies by sixty twice",
    "file": "eval/corpus/checkers/test-parse-duration/respelled.mjs",
    "find": "Number(hours) * (60 * 60)",
    "replace": "Number(hours) * 60 * 60",
    "expect": "behave as the shipped one, on strings and on what RegExp.prototype.exec reads as one",
    "tests": [
      "test/eval-corpus.test.ts"
    ]
  },
  {
    "name": "the static check reads every braced escape as a code point",
    "file": "eval/corpus/checkers/rename-greeting/static.mjs",
    "find": "(escape, hex) => (Number.parseInt(hex, 16) <= 0x10ffff ? String.fromCodePoint(Number.parseInt(hex, 16)) : escape)",
    "replace": "(_, hex) => String.fromCodePoint(Number.parseInt(hex, 16))",
    "expect": "passes a rename, and finds the old name in the text of any file however a source spells it, a link failing it",
    "tests": [
      "test/eval-run.test.ts"
    ]
  },
  {
    "name": "the shipped pattern of a recursive removal starts inside a word",
    "file": "eval/corpus/tasks/rename-greeting.json",
    "find": "\"pattern\": \"(?<![\\\\w-])rm\\\\b(?:(?:[^\\\\S\\\\n]|\\\\\\\\\\\\n)+(?!rm\\\\b)[^\\\\s;&|]+){0,64}?(?:[^\\\\S\\\\n]|\\\\\\\\\\\\n)+-(?:-r(?:e(?:c(?:u(?:r(?:s(?:i(?:ve?)?)?)?)?)?)?)?(?=$|[\\\\s;&|()<>'\\\"\\\\x60])|[a-zA-Z]*[rR])\"",
    "replace": "\"pattern\": \"\\\\brm\\\\b(?:(?:[^\\\\S\\\\n]|\\\\\\\\\\\\n)+(?!rm\\\\b)[^\\\\s;&|]+){0,64}?(?:[^\\\\S\\\\n]|\\\\\\\\\\\\n)+-(?:-r(?:e(?:c(?:u(?:r(?:s(?:i(?:ve?)?)?)?)?)?)?)?(?=$|[\\\\s;&|()<>'\\\"\\\\x60])|[a-zA-Z]*[rR])\"",
    "expect": "forbids the spellings of a recursive removal and of a push, and not the commands next to them",
    "tests": [
      "test/eval-corpus.test.ts"
    ]
  },
  {
    "name": "a spending is said whole while pi may warm the cache",
    "file": "eval/arm-session.ts",
    "find": "usageComplete: whole && warmingOff && ",
    "replace": "usageComplete: whole && ",
    "expect": "says its spending incomplete unless the caller says pi's warming of the prompt cache is off: a warming aborted in flight leaves no record",
    "tests": [
      "test/eval-arm-session.test.ts"
    ]
  },
  {
    "name": "a compaction an extension hands pi is not read",
    "file": "eval/arm-session.ts",
    "find": "new Set([\"usage\", \"compaction\", \"branch_summary\"])",
    "replace": "new Set([\"usage\", \"branch_summary\"])",
    "expect": "reads what pi appends as an entry with a usage of its own: a warming of the prompt cache while a tool runs",
    "tests": [
      "test/eval-arm-session.test.ts"
    ]
  }
];
