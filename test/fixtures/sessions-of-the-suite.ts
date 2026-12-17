/**
 * One start of pi by each way the end-to-end suite has: to its end outside a session, in print
 * mode, over RPC and on a terminal, in a process of its own, so that the pi under test is the
 * one the environment of this process names. Prints `ran` when the eight have ended.
 * The explicit capsule E2E mode has its own in-capsule CLI/RPC census in
 * runtime-launch.ts, asserted by runtime-session.e2e.ts. It cannot substitute a
 * mutable outer launcher for the runtime whose sealed identity it qualifies.
 */
import { runHeadless, runSession, runToItsEnd } from "../e2e/harness.ts";
import { startTerminal } from "../e2e/terminal.ts";

const script = { lead: [{ text: "done" }] };
const help = runToItsEnd(["--help"]);
if (help.status !== 0) throw new Error(`pi --help ended with status ${help.status}: ${help.output}`);
await runHeadless({ script });
await runSession({ script });
const terminal = await startTerminal({ script, columns: 100, rows: 30 });
terminal.close();
const { runIsolatedTranscript, transcriptFixture } = await import("../e2e/isolated-transcript.ts");
const isolated = runIsolatedTranscript(transcriptFixture(), "census_session_01", "census", process.env.SEPIA_LEASE_CENSUS_DIRECTORY, JSON.parse(process.env.SEPIA_LEASE_CENSUS_TARGETS ?? "[]") as string[]);
if (isolated.status !== 0) throw new Error(isolated.stderr);
const { isolatedTranscriptLaunch, isolatedPackageRoot } = await import("../e2e/isolated-transcript.ts");
const { ThreadChild } = await import("../../gui/child.ts");
const guiBox = transcriptFixture();
const packageRoot = isolatedPackageRoot(guiBox);
const ended = Promise.withResolvers<void>();
const gui = new ThreadChild({ launch: args => isolatedTranscriptLaunch(guiBox, "census_session_02", [...args, "--session", "/session/current.jsonl", "--session-dir", "/session", "--model", "fake/main"], process.env.SEPIA_LEASE_CENSUS_DIRECTORY, JSON.parse(process.env.SEPIA_LEASE_CENSUS_TARGETS ?? "[]") as string[]), cwd: guiBox.project, env: {}, emit: record => { if (record.type === "agent_end") ended.resolve(); } });
try { await gui.trust(packageRoot); await gui.command({ type: "prompt", message: "census GUI" }); await ended.promise; } finally { await gui.stop(); }
const { RpcSession } = await import("./fault-session.ts");
const { createSandbox } = await import("../e2e/harness.ts");
const faultTransport = new RpcSession(createSandbox({ script }), ["--model", "fake/main", "--permission-mode", "bypass", "--no-session"]);
try { await faultTransport.prompt("census provider-fault transport"); } finally { await faultTransport.close(); }
// The pilot has its own print transport. Its model and prompt are synthetic.
const { sessionArm } = await import("../../eval/arm-session.ts");
const { loadCorpus } = await import("../../eval/corpus/schema.ts");
const { piStart, REPO_ROOT } = await import("../pi-under-test.ts");
const corpus = loadCorpus(REPO_ROOT + "/eval/corpus");
if ("problems" in corpus || !corpus.corpus.tasks.length) throw new Error("Missing EVAL fixture");
const box = createSandbox({ script });
const evaluation = await sessionArm({
	launch: args => piStart(args), env: box.env, model: "fake/main", permissionMode: "acceptEdits",
}).run({
	runId: "census", workspace: box.project, signal: AbortSignal.timeout(45_000),
	task: { ...corpus.corpus.tasks[0]!, prompt: "census evaluation" },
});
if (evaluation.stop.kind !== "completed") throw new Error("EVAL print transport failed");
console.log("ran");
