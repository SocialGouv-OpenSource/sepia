import { app, BrowserWindow, dialog, ipcMain, Notification, protocol, session, shell } from "electron";
import { lstatSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { startEngine } from "./host.mjs";
import { desktopProxy, page, preferences } from "./proxy.mjs";

protocol.registerSchemesAsPrivileged([{ scheme: "wails", privileges: {
    standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true
} }]);
app.enableSandbox();
const resources = process.resourcesPath;
// setPath expects an existing directory. This profile belongs to Chromium
// only. Session data and provider credentials stay in the private engine store.
const profile = join(app.getPath("appData"), "fr.socialgouv.sepia.ui");
try { mkdirSync(profile, { mode: 0o700 }); }
catch (error) { if (error.code !== "EEXIST") throw error; }
if (!lstatSync(profile).isDirectory()) throw new Error("Invalid desktop profile");
app.setPath("userData", profile);
app.setPath("sessionData", profile);
app.setAppUserModelId("fr.socialgouv.sepia");
let win, engine, proxy, quitting = false, confirming = false;
if (!app.requestSingleInstanceLock()) app.exit(0);
app.on("second-instance", () => { if (win) { win.restore(); win.focus(); } });
let fr = false;
function text(en, french) { return fr ? french : en; }
function fail() {
    if (quitting) return;
    quitting = true;
    proxy?.close();
    dialog.showErrorBox("Sepia", text(
        "Sepia could not start. Check the installation, the privacy of the Sepia folder and whether another instance is running. This platform cannot satisfy a requirement for Linux sandbox mode.",
        "Sepia ne démarre pas. Vérifiez l’installation, les permissions du dossier Sepia et les autres instances. Cette plateforme ne prend pas en charge le mode d’isolation Linux obligatoire."
    ));
    if (engine) engine.stop().finally(() => app.exit(1));
    else app.exit(1);
}

async function close() {
    if (confirming || quitting) return;
    confirming = true;
    try {
        if (win && engine && await engine.busy()) {
            const answer = await dialog.showMessageBox(win, {
                type: "question", buttons: [text("Keep working", "Continuer"), text("Quit", "Quitter")],
                cancelId: 0, defaultId: 0, title: "Sepia",
                message: text("Quit and stop all running agents?", "Quitter et arrêter tous les agents en cours ?")
            });
            if (answer.response !== 1) return;
        }
        quitting = true;
        proxy?.close();
        win?.hide();
        const status = await engine?.stop();
        app.exit(status || 0);
    } finally { confirming = false; }
}
function ask(event) {
    event.preventDefault();
    close().catch(fail);
}
app.on("before-quit", ask);
app.on("window-all-closed", () => { if (!quitting) close().catch(fail); });

function bind(name, fn) {
    ipcMain.handle("sepia:" + name, (event, ...args) => {
        if (quitting || !win || event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame ||
            event.senderFrame.url !== page || args.length !== fn.length) throw new Error("Binding refused");
        return fn(...args);
    });
}
const plain = (value, limit) => typeof value === "string" && value.length <= limit && !/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(value);

async function start() {
    fr = app.getLocale().startsWith("fr");
    engine = startEngine(resources);
    engine.exit.then(fail);
    const ready = await engine.ready;
    if (quitting) return;
    const settings = preferences(ready.settings);
    const routes = JSON.parse(readFileSync(join(resources, "app", "routes.json"), "utf8"));
    const folders = Promise.withResolvers();
    proxy = desktopProxy(routes, ready, settings, fr ? "fr" : "en", folders.resolve);
    const isolated = session.fromPartition("sepia", { cache: false });
    isolated.setPermissionCheckHandler(() => false);
    isolated.setPermissionRequestHandler((_contents, _name, accept) => accept(false));
    isolated.on("will-download", event => event.preventDefault());
    isolated.webRequest.onBeforeRequest((request, done) => done({
        cancel: !request.url.startsWith(page) || request.resourceType === "subFrame" ||
            request.resourceType === "mainFrame" && request.url !== page
    }));
    isolated.protocol.handle("wails", req => proxy.handle(req));
    win = new BrowserWindow({
        width: 1250, height: 840, minWidth: 700, minHeight: 500, title: "Sepia", show: false,
        webPreferences: {
            session: isolated, preload: join(resources, "app", "preload.cjs"),
            sandbox: true, contextIsolation: true, nodeIntegration: false,
            allowRunningInsecureContent: false, webSecurity: true, devTools: false,
            webviewTag: false, navigateOnDragDrop: false, spellcheck: false
        }
    });
    win.on("close", ask);
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    for (const event of ["will-navigate", "will-frame-navigate", "will-redirect", "will-attach-webview"]) {
        win.webContents.on(event, e => e.preventDefault());
    }
    win.webContents.on("render-process-gone", fail);
    bind("code", () => proxy.code());
    bind("quit", () => close());
    bind("pick", async () => {
        const { canceled, filePaths } = await dialog.showOpenDialog(win, { properties: ["openDirectory", "createDirectory"] });
        if (canceled) return "";
        if (!plain(filePaths[0], 4096)) throw new Error("Invalid selection");
        return filePaths[0];
    });
    bind("external", async address => {
        const url = plain(address, 2048) && URL.parse(address);
        if (!url || url.href !== address || !["http:", "https:"].includes(url.protocol) || url.username || url.password) {
            throw new Error("Invalid link");
        }
        await shell.openExternal(address);
    });
    bind("notify", (tag, title, body) => {
        if (!plain(tag, 80) || !plain(title, 120) || !plain(body, 300) || !Notification.isSupported()) throw new Error("Notification unavailable");
        const notification = new Notification({ title, body });
        notification.once("click", () => {
            if (quitting || win.isDestroyed()) return;
            win.restore(); win.focus();
            if (tag.startsWith("sepia-")) win.webContents.send("sepia:fil", tag.slice(6));
        });
        notification.show();
    });
    for (const field of ["theme", "language"]) bind(field, async value => {
        if (preferences({ [field]: value })[field] !== value) throw new Error("Invalid setting");
        await engine.save(field, value);
        settings[field] = value;
    });
    await win.loadURL(page);
    // A visible window implies the document, preload, key exchange and first
    // authenticated request from the renderer all worked.
    const deadline = setTimeout(() => folders.reject(new Error("Page unavailable")), 60000);
    try { await folders.promise; } finally { clearTimeout(deadline); }
    if (!quitting) win.show();
}
app.whenReady().then(start).catch(fail);
