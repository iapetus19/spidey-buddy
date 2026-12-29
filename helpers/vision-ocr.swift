import Foundation
import Vision

let args = CommandLine.arguments
guard args.count >= 2 else {
    fputs("Usage: vision-ocr <image-path>\n", stderr)
    exit(2)
}

let imageURL = URL(fileURLWithPath: args[1])
guard FileManager.default.fileExists(atPath: imageURL.path) else {
    fputs("File not found: \(imageURL.path)\n", stderr)
    exit(2)
}

let semaphore = DispatchSemaphore(value: 0)
var extractedLines: [String] = []
var ocrError: Error?

let request = VNRecognizeTextRequest { req, err in
    defer { semaphore.signal() }
    if let err = err {
        ocrError = err
        return
    }
    guard let observations = req.results as? [VNRecognizedTextObservation] else { return }
    extractedLines = observations.compactMap { $0.topCandidates(1).first?.string }
}
request.recognitionLevel = .accurate
request.usesLanguageCorrection = true

let handler = VNImageRequestHandler(url: imageURL, options: [:])
do {
    try handler.perform([request])
} catch {
    fputs("OCR failed: \(error.localizedDescription)\n", stderr)
    exit(1)
}

_ = semaphore.wait(timeout: .now() + 15)

if let err = ocrError {
    fputs("OCR error: \(err.localizedDescription)\n", stderr)
    exit(1)
}

print(extractedLines.joined(separator: "\n"))
