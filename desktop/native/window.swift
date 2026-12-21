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
guard let app = launched else { exit(1) }
waitFor(135) {
    if app.isTerminated { exit(1) }
    guard let list = CGWindowListCopyWindowInfo(.optionOnScreenOnly, kCGNullWindowID) as? [[String:Any]] else { return false }
    return list.contains { window in
        window[kCGWindowOwnerPID as String] as? pid_t == app.processIdentifier &&
        window[kCGWindowLayer as String] as? Int == 0 &&
        (window[kCGWindowAlpha as String] as? Double ?? 0) > 0
    }
}
guard app.terminate() else { exit(1) }
waitFor(30) { app.isTerminated }
Thread.sleep(forTimeInterval: 2)
let ps = Process()
ps.executableURL = URL(fileURLWithPath: "/bin/ps")
ps.arguments = ["-ax", "-o", "comm="]
let pipe = Pipe()
ps.standardOutput = pipe
try ps.run()
let names = pipe.fileHandleForReading.readDataToEndOfFile()
ps.waitUntilExit()
guard ps.terminationStatus == 0, let paths = String(data: names, encoding: .utf8),
      !paths.contains(url.path + "/Contents/") else { exit(1) }
