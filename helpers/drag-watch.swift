import AppKit
import Foundation

setbuf(stdout, nil)

// Exit automatically if the parent Electron process disappears.
DispatchQueue.global(qos: .background).async {
    while readLine() != nil {}
    exit(0)
}

let pb = NSPasteboard(name: .drag)
var lastChangeCount = pb.changeCount
var isDragging = false

let acceptedTypes: Set<NSPasteboard.PasteboardType> = [
    .fileURL,
    .png,
    .tiff,
    .string,
    .URL,
    NSPasteboard.PasteboardType("public.file-url"),
    NSPasteboard.PasteboardType("public.utf8-plain-text"),
    NSPasteboard.PasteboardType("public.image"),
]

func emit(_ dict: [String: Any]) {
    guard let data = try? JSONSerialization.data(withJSONObject: dict),
          let str = String(data: data, encoding: .utf8) else { return }
    print(str)
}

func detectKind() -> String {
    guard let types = pb.types else { return "unknown" }
    let typeSet = Set(types)
    if typeSet.contains(.fileURL) || typeSet.contains(NSPasteboard.PasteboardType("public.file-url")) {
        return "file"
    }
    if typeSet.contains(.png)
        || typeSet.contains(.tiff)
        || typeSet.contains(NSPasteboard.PasteboardType("public.image")) {
        return "image"
    }
    if typeSet.contains(.string)
        || typeSet.contains(NSPasteboard.PasteboardType("public.utf8-plain-text"))
        || typeSet.contains(.URL) {
        return "text"
    }
    return "unknown"
}

Timer.scheduledTimer(withTimeInterval: 0.06, repeats: true) { _ in
    let leftDown = (NSEvent.pressedMouseButtons & 1) != 0
    let cc = pb.changeCount

    if cc != lastChangeCount {
        lastChangeCount = cc
        if leftDown {
            let types = Set(pb.types ?? [])
            if !types.isDisjoint(with: acceptedTypes) {
                isDragging = true
                emit(["dragging": true, "kind": detectKind()])
            }
        }
    } else if isDragging && !leftDown {
        isDragging = false
        emit(["dragging": false])
    }
}

RunLoop.current.run()
