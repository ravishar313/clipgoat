import AppKit
import Foundation

enum HelperError: Error {
  case usage
  case noImage
  case invalidImage
}

let args = Array(CommandLine.arguments.dropFirst())

do {
  guard let command = args.first else {
    throw HelperError.usage
  }

  switch command {
  case "read-image":
    guard args.count == 2 else { throw HelperError.usage }
    try readImage(outputDirectory: args[1])
  case "copy-image":
    guard args.count == 2 else { throw HelperError.usage }
    try copyImage(path: args[1])
  default:
    throw HelperError.usage
  }
} catch HelperError.noImage {
  printJSON(["kind": "none"])
} catch {
  printJSON(["kind": "error", "message": String(describing: error)])
  exit(1)
}

func readImage(outputDirectory: String) throws {
  guard let image = imageFromPasteboard() else {
    throw HelperError.noImage
  }

  guard let rendered = renderPNG(image) else {
    throw HelperError.invalidImage
  }

  try FileManager.default.createDirectory(atPath: outputDirectory, withIntermediateDirectories: true)
  let path = URL(fileURLWithPath: outputDirectory).appendingPathComponent("capture-\(UUID().uuidString).png").path
  try rendered.data.write(to: URL(fileURLWithPath: path), options: .atomic)

  printJSON([
    "kind": "image",
    "path": path,
    "width": rendered.width,
    "height": rendered.height,
    "byteSize": rendered.data.count,
  ])
}

func copyImage(path: String) throws {
  let data = try Data(contentsOf: URL(fileURLWithPath: path))
  guard let image = NSImage(data: data) else {
    throw HelperError.invalidImage
  }

  let pasteboard = NSPasteboard.general
  pasteboard.clearContents()
  pasteboard.setData(data, forType: .png)

  if let tiffData = image.tiffRepresentation {
    pasteboard.setData(tiffData, forType: .tiff)
  }

  printJSON(["kind": "ok"])
}

func imageFromPasteboard() -> NSImage? {
  let pasteboard = NSPasteboard.general

  if let png = pasteboard.data(forType: .png), let image = NSImage(data: png) {
    return image
  }

  if let tiff = pasteboard.data(forType: .tiff), let image = NSImage(data: tiff) {
    return image
  }

  if let image = NSImage(pasteboard: pasteboard) {
    return image
  }

  let classes: [AnyClass] = [NSURL.self]
  let options: [NSPasteboard.ReadingOptionKey: Any] = [.urlReadingFileURLsOnly: true]
  let urls = pasteboard.readObjects(forClasses: classes, options: options) as? [URL] ?? []

  for url in urls where isImageFile(url) {
    if let image = NSImage(contentsOf: url) {
      return image
    }
  }

  return nil
}

func renderPNG(_ image: NSImage) -> (data: Data, width: Int, height: Int)? {
  guard let tiff = image.tiffRepresentation, let rep = NSBitmapImageRep(data: tiff) else {
    return nil
  }

  guard let data = rep.representation(using: .png, properties: [:]) else {
    return nil
  }

  return (data, rep.pixelsWide, rep.pixelsHigh)
}

func isImageFile(_ url: URL) -> Bool {
  let allowed = Set(["png", "jpg", "jpeg", "gif", "tiff", "tif", "webp", "heic"])
  return allowed.contains(url.pathExtension.lowercased())
}

func printJSON(_ object: [String: Any]) {
  let data = try! JSONSerialization.data(withJSONObject: object, options: [])
  print(String(data: data, encoding: .utf8)!)
}
