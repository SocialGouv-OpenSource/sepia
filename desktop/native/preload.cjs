// Sandboxed preload. No generic invoke, file reads or event objects.
const { contextBridge, ipcRenderer } = require("electron");
if (location.href === "wails://wails/" && process.isMainFrame) {
    const call = name => (...args) => ipcRenderer.invoke("sepia:" + name, ...args);
    contextBridge.exposeInMainWorld("go", { main: { Desktop: {
        Code: call("code"), PickFolder: call("pick"), Notify: call("notify"),
        OpenExternal: call("external"), SetTheme: call("theme"), SetLanguage: call("language"),
        OpenInBrowser: async () => { throw new Error("Desktop session only"); },
        // Chromium supplies drop and paste files on the gesture itself.
        Brought: async () => ({ images: [], ignored: 0 })
    } } });
    contextBridge.exposeInMainWorld("runtime", {
        Quit: () => ipcRenderer.invoke("sepia:quit"),
        EventsOn(name, listener) {
            if (name === "sepia:fil" && typeof listener === "function") {
                ipcRenderer.on("sepia:fil", (_event, id) => listener(id));
            }
        }
    });
}
