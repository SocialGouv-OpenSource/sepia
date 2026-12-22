// Run in a fresh graphical account. Inspect window owners only. No screenshots,
// accessibility permissions, Apple Events, arguments or process logs.
import AppKit
import CoreGraphics

let url = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
let config = NSWorkspace.OpenConfiguration()
config.createsNewApplicationInstance = true
var launched: NSRunningApplication?
NSWorkspace.shared.openApplication(at: url, configuration: config) { app, error in
    guard error == nil, let app else { exit(1) }
    launched = app
}
func waitFor(_ seconds: TimeInterval, _ predicate: () -> Bool) {
    let deadline = Date().addingTimeInterval(seconds)
    while !predicate() {
        if Date() > deadline { exit(1) }
        RunLoop.current.run(until: Date().addingTimeInterval(0.25))
    }
}
waitFor(30) { launched != nil }
guard let app = launched, let bundle = app.bundleURL,
      bundle.resolvingSymlinksInPath().path == url.resolvingSymlinksInPath().path else { exit(1) }
waitFor(135) {
    if app.isTerminated { exit(1) }
    guard let list = CGWindowListCopyWindowInfo(.optionOnScreenOnly, kCGNullWindowID) as? [[String:Any]] else { return false }
    return list.contains { window in
        guard let bounds = window[kCGWindowBounds as String] as? [String:Any],
              let width = bounds["Width"] as? NSNumber, width.intValue >= 700,
              let height = bounds["Height"] as? NSNumber, height.intValue >= 500 else { return false }
        return window[kCGWindowOwnerPID as String] as? pid_t == app.processIdentifier &&
        window[kCGWindowLayer as String] as? Int == 0 &&
        (window[kCGWindowAlpha as String] as? Double ?? 0) > 0
    }
}
// Check the observer against a live process before trusting a negative result.
guard try hasProcess() else { exit(1) }
guard app.terminate() else { exit(1) }
waitFor(30) { app.isTerminated }
Thread.sleep(forTimeInterval: 2)
if try hasProcess() { exit(1) }

func hasProcess() throws -> Bool {
    let ps = Process()
    ps.executableURL = URL(fileURLWithPath: "/bin/ps")
    ps.arguments = ["-axww", "-o", "comm="]
    ps.environment = ["LC_ALL": "en_US.UTF-8"]
    let pipe = Pipe()
    ps.standardOutput = pipe
    try ps.run()
    let names = pipe.fileHandleForReading.readDataToEndOfFile()
    ps.waitUntilExit()
    guard ps.terminationStatus == 0, let paths = String(data: names, encoding: .utf8) else { exit(1) }
    return paths.contains(url.path + "/Contents/")
}
