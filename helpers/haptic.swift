import AppKit
import Foundation

let app = NSApplication.shared
app.setActivationPolicy(.prohibited)

let performer = NSHapticFeedbackManager.defaultPerformer

DispatchQueue.global(qos: .userInteractive).async {
    while let line = readLine() {
        let cmd = line.trimmingCharacters(in: .whitespacesAndNewlines)
        if cmd.isEmpty { continue }
        let pattern: NSHapticFeedbackManager.FeedbackPattern
        switch cmd {
        case "level":
            pattern = .levelChange
        case "generic":
            pattern = .generic
        default:
            pattern = .alignment
        }
        DispatchQueue.main.async {
            performer.perform(pattern, performanceTime: .now)
        }
    }
    exit(0)
}

RunLoop.current.run()
