import AppKit
import Darwin
import Foundation

setbuf(stdout, nil)

// Exit automatically if the parent Electron process disappears.
DispatchQueue.global(qos: .background).async {
    while readLine() != nil {}
    exit(0)
}

func emit(_ dict: [String: Any]) {
    guard let data = try? JSONSerialization.data(withJSONObject: dict),
          let str = String(data: data, encoding: .utf8) else { return }
    print(str)
}

// --- Fullscreen Space watcher (works on notched MacBooks & multi-monitor without extra permissions) ---
typealias MainConnectionFn = @convention(c) () -> Int32
typealias CopyManagedDisplaySpacesFn = @convention(c) (Int32) -> Unmanaged<CFArray>?
typealias CreateDisplayUUIDFn = @convention(c) (UInt32) -> Unmanaged<CFUUID>?

let cgHandle = dlopen("/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics", RTLD_NOW)
let csHandle = dlopen("/System/Library/Frameworks/ColorSync.framework/ColorSync", RTLD_NOW)

let cgsMainConnection: MainConnectionFn? = cgHandle
    .flatMap { dlsym($0, "CGSMainConnectionID") }
    .map { unsafeBitCast($0, to: MainConnectionFn.self) }

let cgsCopyManagedDisplaySpaces: CopyManagedDisplaySpacesFn? = cgHandle
    .flatMap { dlsym($0, "CGSCopyManagedDisplaySpaces") }
    .map { unsafeBitCast($0, to: CopyManagedDisplaySpacesFn.self) }

let cgCreateDisplayUUID: CreateDisplayUUIDFn? = (
    csHandle.flatMap { dlsym($0, "CGDisplayCreateUUIDFromDisplayID") }
    ?? cgHandle.flatMap { dlsym($0, "CGDisplayCreateUUIDFromDisplayID") }
).map { unsafeBitCast($0, to: CreateDisplayUUIDFn.self) }

func uuidToDisplayIdMap() -> [String: UInt32] {
    guard let createUUID = cgCreateDisplayUUID else { return [:] }
    var map: [String: UInt32] = [:]
    for screen in NSScreen.screens {
        guard let num = screen.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? NSNumber else {
            continue
        }
        let displayId = num.uint32Value
        if let uuid = createUUID(displayId)?.takeRetainedValue(),
           let cfStr = CFUUIDCreateString(nil, uuid) {
            map[(cfStr as String).uppercased()] = displayId
        }
    }
    return map
}

func queryFullscreenState() -> ([UInt32], Bool) {
    guard let getConn = cgsMainConnection, let copySpaces = cgsCopyManagedDisplaySpaces else {
        return ([], false)
    }
    let conn = getConn()
    guard let spacesList = copySpaces(conn)?.takeRetainedValue() as? [[String: Any]] else {
        return ([], false)
    }

    let uuidMap = uuidToDisplayIdMap()
    var fullIds: Set<UInt32> = []
    var allDisplays = false

    for entry in spacesList {
        guard let current = entry["Current Space"] as? [String: Any],
              let spaceType = current["type"] as? Int,
              spaceType == 4 else {
            continue
        }
        let ident = (entry["Display Identifier"] as? String) ?? ""
        if ident == "Main" {
            allDisplays = true
        } else if let did = uuidMap[ident.uppercased()] {
            fullIds.insert(did)
        } else if NSScreen.screens.count <= 1 {
            allDisplays = true
        }
    }
    return (fullIds.sorted(), allDisplays)
}

var lastFullDisplays: [UInt32] = []
var lastFullAll = false
var hasEmittedFull = false

func checkFullscreen() {
    let (displays, allDisplays) = queryFullscreenState()
    if !hasEmittedFull || displays != lastFullDisplays || allDisplays != lastFullAll {
        hasEmittedFull = true
        lastFullDisplays = displays
        lastFullAll = allDisplays
        emit([
            "type": "fullscreen",
            "displays": displays.map { Int($0) },
            "allDisplays": allDisplays,
        ])
    }
}

NSWorkspace.shared.notificationCenter.addObserver(
    forName: NSWorkspace.activeSpaceDidChangeNotification,
    object: nil,
    queue: .main
) { _ in
    checkFullscreen()
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) {
        checkFullscreen()
    }
}

checkFullscreen()

// --- Existing drag pasteboard watcher ---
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

var fsTick = 0
Timer.scheduledTimer(withTimeInterval: 0.06, repeats: true) { _ in
    fsTick += 1
    if fsTick >= 8 {
        fsTick = 0
        checkFullscreen()
    }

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
