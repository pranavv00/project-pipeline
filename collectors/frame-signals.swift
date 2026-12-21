// Reads JPEG frames named on the command line and prints, per frame, the faces and
// text boxes Apple's on-device Vision framework finds. Nothing leaves the machine.
// https://developer.apple.com/documentation/vision/vnrecognizetextrequest
// https://developer.apple.com/documentation/vision/vndetectfacerectanglesrequest
import Foundation
import Vision

struct Box: Codable { let x: Double; let y: Double; let w: Double; let h: Double }
struct TextBox: Codable { let box: Box; let text: String }
struct Frame: Codable { let faces: [Box]; let text: [TextBox] }

func box(_ r: CGRect) -> Box {
  // Vision uses a bottom-left origin; report top-left so y grows downwards.
  Box(x: r.minX, y: 1 - r.maxY, w: r.width, h: r.height)
}

var frames: [Frame] = []
for path in CommandLine.arguments.dropFirst() {
  let handler = VNImageRequestHandler(url: URL(fileURLWithPath: path))
  let faces = VNDetectFaceRectanglesRequest()
  let text = VNRecognizeTextRequest()
  text.recognitionLevel = .accurate
  text.automaticallyDetectsLanguage = true
  text.usesLanguageCorrection = false
  do {
    try handler.perform([faces, text])
  } catch {
    frames.append(Frame(faces: [], text: []))
    continue
  }
  frames.append(Frame(
    faces: (faces.results ?? []).map { box($0.boundingBox) },
    text: (text.results ?? []).compactMap { o in
      guard let top = o.topCandidates(1).first, top.confidence >= 0.4 else { return nil }
      return TextBox(box: box(o.boundingBox), text: top.string)
    }))
}
FileHandle.standardOutput.write(try JSONEncoder().encode(frames))
