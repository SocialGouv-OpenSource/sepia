// Carry only fixed stage identifiers across process boundaries. Never
// include tool output, environment, arguments or exception strings.
export const stages = [
    "tool-versions", "node-archive", "node-unpack", "electron-archive", "electron-unpack",
    "bundle-layout", "electron-fuses", "source-inventory", "dependencies", "go-binaries",
    "engine-layout", "sign-engine", "engine-manifest", "sign-frameworks", "sign-app",
    "verify-signature", "dmg-create", "dmg-verify", "nsis-inventory", "nsis-compile",
    "digest", "fresh-profile", "package-identity", "nsis-install", "dmg-mount", "dmg-copy",
    "architecture", "installed-sources", "installed-manifest", "guardian", "project-tools",
    "private-storage", "agent-sessions", "window-start", "window-reopen", "profile", "uninstall",
    "engine-start", "ui-assets", "add-project", "provider", "parallel-agents", "session-link",
    "agent-prompt", "agent-response", "list-sessions", "shutdown", "engine-restart", "resume",
    "window-launch", "window-show", "window-observer", "window-quit", "child-cleanup",
    "fixture-request", "fixture-prompt", "read-offered", "read-witness", "read-result",
    "corail-request", "encre-request", "agents-idle", "agent-state"
];

let pending;
export function phase(name) {
    if (!stages.includes(name)) throw new Error("Unknown qualification phase");
    pending = name;
}

// Only the test supervisor opts in. A nonzero exit is always a failure.
if (process.env.SEPIA_TEST_PHASES === "1") {
    process.on("exit", code => {
        if (code && pending) process.exitCode = 40 + stages.indexOf(pending);
    });
}

export function failure(status, fallback) {
    const label = stages[status - 40] ?? fallback;
    // All fallbacks are constants set by this harness, never exception strings.
    if (!/^[a-z0-9 .\/-]{1,70}$/i.test(label)) throw new Error("Invalid stage");
    console.error("::error title=Sepia " + label + "::Native qualification failed");
}
