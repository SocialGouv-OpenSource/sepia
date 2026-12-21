import assert from "node:assert/strict";
import { test } from "node:test";
import { desktopAgentArgs, desktopGlobCovers, desktopToolRefusal, localWindowsPath, projectRelative, windowsShellPath } from "../extensions/permissions/desktop.ts";

test("native worker exclusions apply again at the permission hook", () => {
	const [flag, tools] = desktopAgentArgs();
	assert.equal(flag, "--exclude-tools");
	for (const name of ["bash", "powershell", "grep", "find", "codemode", "lsp", "lsp_apply"]) {
		assert.ok(tools.split(",").includes(name));
		assert.match(desktopToolRefusal(name)!, /unavailable/);
	}
	for (const name of ["read", "ls", "write", "edit", "agent"]) assert.equal(desktopToolRefusal(name), undefined);
});

test("scope uses the exact project, including accented folders, on both platforms", () => {
	const windows = "D:\\Développement\\Mon projet";
	const mac = "/Users/Jo/Développement/Mon projet";
	assert.equal(projectRelative(windows, windows + "\\src\\café.ts", true), "src/café.ts");
	assert.equal(projectRelative(mac, mac + "/src/café.ts", false), "src/café.ts");
	assert.equal(projectRelative(mac, mac, false), ".");
	assert.equal(projectRelative(windows, windows.toLowerCase() + "\\file", true), undefined);
	for (const path of [mac + "-copy/foo", mac + "/../out", mac + "/a\nb", mac + "/file\0"]) {
		assert.equal(projectRelative(mac, path, false), undefined);
	}
});

test("Windows Pi drive spellings, devices, short aliases, UNC and streams", () => {
	for (const prefix of ["/c/", "/mnt/c/", "/cygdrive/c/"]) {
		assert.equal(windowsShellPath(prefix + "été/a b"), "C:\\été\\a b");
	}
	assert.equal(localWindowsPath("C:\\Dossier privé\\é.txt"), true);
	for (const name of ["C:file", "C:\\x\\LPT2.txt", "\\\\?\\C:\\x", "\\\\server\\share", "C:\\file:stream", "C:\\NUL",
		"C:\\file. ", "C:\\LONGNA~1\\auth.json", "C:\\A\\..\\B"]) assert.equal(localWindowsPath(name), false);
});

test("case and Unicode aliases cannot broaden grants or evade restrictive globs", () => {
	const absolute = "C:\\Mon projet\\Café\\agent\\auth.json";
	assert.equal(desktopGlobCovers("/**/agent/auth.json", absolute.toUpperCase(), false, true), true);
	assert.equal(desktopGlobCovers("C:/Mon projet/Café/**", absolute.normalize("NFD"), false, true), true);
	assert.equal(desktopGlobCovers("**/.env", "C:\\projet\\.ENV", false, true), true);
	assert.equal(desktopGlobCovers("**/.env", "/Users/Jo/code/.Env", false, false), true);
	assert.equal(desktopGlobCovers("C:/Mon projet/Café/**", absolute.toUpperCase(), true, true), false);
	assert.equal(desktopGlobCovers("C:/Mon projet/Café/**", absolute, true, true), true);
});
