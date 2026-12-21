// Use the installed Pi tool definitions and the actual project helper, without
// a provider, agent process or real project. Model one checked target per call.
import assert from "node:assert/strict";
import { linkSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const pkg = resolve(process.argv[2]);
const previous = process.cwd();
const project = realpathSync.native(mkdtempSync(join(tmpdir(), "Sepia projet été ")));
try {
    process.chdir(project);
    const { registerDesktopTools } = await import(pathToFileURL(join(pkg, "extensions/permissions/desktop-tools.ts")));
    const tools = new Map(), grants = new Map();
    registerDesktopTools({ registerTool(tool) { tools.set(tool.name, tool); } }, (id, name) => {
        const grant = grants.get(id);
        grants.delete(id);
        return grant?.name === name ? grant.target : undefined;
    });
    let count = 0;
    async function run(name, input, allowed = input.path) {
        const id = "tool-" + ++count;
        if (allowed) grants.set(id, { name, target: resolve(project, allowed) });
        return tools.get(name).execute(id, input);
    }
    const path = "Notes été/café.txt";
    const text = answer => answer.content.map(part => part.text).join("");
    await run("write", { path, content: "Bonjour Léa\n" });
    assert.match(text(await run("ls", { path: "Notes été" })), /caf[eé]/);
    assert.match(text(await run("read", { path })), /Bonjour Léa/);
    await run("edit", { path, edits: [{ oldText: "Léa", newText: "Noé" }] });
    await assert.rejects(run("write", { path, content: "x" }, null));
    await assert.rejects(run("write", { path, content: "x" }, "autre.txt"));
    await assert.rejects(run("read", { path: "../outside.txt" }));
    linkSync(path, "alias");
    await assert.rejects(run("read", { path }));
    await assert.rejects(run("write", { path: "alias", content: "x" }));
    assert.equal(readFileSync(path, "utf8"), "Bonjour Noé\n");
    console.log("PASS installed read, ls, write, edit, target binding, project boundary and hard links");
} finally {
    process.chdir(previous);
    rmSync(project, { recursive: true, force: true, maxRetries: 10 });
}
