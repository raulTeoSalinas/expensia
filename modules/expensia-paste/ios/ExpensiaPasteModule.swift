import ExpoModulesCore
import ObjectiveC
import UIKit
import UniformTypeIdentifiers

// "Pegar" with an image in a React Native text input. RN's TextInput (RCTUITextView, the multiline
// one) only pastes text: with just an image copied, iOS doesn't even offer "Pegar". For the inputs
// JS turns on here by testID, two of its methods get a step in front:
//   - canPerformAction(paste:) says yes when the clipboard has an image and no text;
//   - paste: saves that image as a JPEG in the temporary folder and sends `onPasteImage` instead
//     of pasting (the text already typed stays as it is). It does the same when the only text is a
//     web address, as Safari's "Copiar" on an image leaves it: the image with its own address.
// Reading the clipboard inside the system's own "Pegar" doesn't bring up iOS's paste prompt.
// With any other text on the clipboard nothing changes: RN pastes it as always.

private let pasteNotification = Notification.Name("ExpensiaPasteImage")

private enum ClipboardImage {
  // The first image type on the clipboard. Reading `types` doesn't read the contents, so it doesn't
  // ask the user.
  static var type: String? {
    UIPasteboard.general.types.first { UTType($0)?.conforms(to: .image) == true }
  }

  // hasImages only counts PNG, JPEG, GIF and TIFF: a photo copied as HEIC (from Safari, say) is an
  // image too
  static var present: Bool {
    UIPasteboard.general.hasImages || type != nil
  }

  static func read() -> UIImage? {
    let board = UIPasteboard.general
    if let image = board.image { return image }
    guard let type, let data = board.data(forPasteboardType: type) else { return nil }
    return UIImage(data: data)
  }
}

private enum PasteTargets {
  // testIDs (accessibilityIdentifier) of the inputs that take an image
  static var ids = Set<String>()

  static func wants(_ view: AnyObject) -> Bool {
    guard !ids.isEmpty else { return false }
    // The identifier sits on the text view or on the component view around it
    var current = view as? UIView
    for _ in 0..<3 {
      guard let v = current else { return false }
      if let id = v.accessibilityIdentifier, ids.contains(id) { return true }
      current = v.superview
    }
    return false
  }

  // None of these read the contents, so none asks the user
  static var imageOnly: Bool {
    ClipboardImage.present && !UIPasteboard.general.hasStrings
  }

  // Whether "Pegar" takes the image rather than the text. This one reads the text, so it's only
  // asked inside the system's own paste, where reading doesn't bring up the prompt.
  static var prefersImage: Bool {
    let board = UIPasteboard.general
    guard ClipboardImage.present else { return false }
    guard board.hasStrings else { return true }
    let strings = board.strings ?? []
    let urls = Set((board.urls ?? []).map(\.absoluteString))
    return !strings.isEmpty && strings.allSatisfy { text in
      let address = text.trimmingCharacters(in: .whitespacesAndNewlines)
      guard !address.contains(where: \.isWhitespace), let url = URL(string: address),
            let scheme = url.scheme?.lowercased(), scheme == "http" || scheme == "https", url.host != nil else { return false }
      // When the clipboard names the address too, the text has to be that address
      return urls.isEmpty || urls.contains(address)
    }
  }
}

private enum PasteHooks {
  private static var installed = false

  static func install() {
    guard !installed, let cls = NSClassFromString("RCTUITextView") else { return }
    installed = true

    let canSel = #selector(UIResponder.canPerformAction(_:withSender:))
    let pasteSel = #selector(UIResponderStandardEditActions.paste(_:))

    hook(cls, canSel) { old in
      typealias Can = @convention(c) (AnyObject, Selector, Selector, Any?) -> Bool
      let original = unsafeBitCast(old, to: Can.self)
      let block: @convention(block) (AnyObject, Selector, Any?) -> Bool = { view, action, sender in
        if action == pasteSel, PasteTargets.wants(view), PasteTargets.imageOnly { return true }
        return original(view, canSel, action, sender)
      }
      return imp_implementationWithBlock(block)
    }

    hook(cls, pasteSel) { old in
      typealias Paste = @convention(c) (AnyObject, Selector, Any?) -> Void
      let original = unsafeBitCast(old, to: Paste.self)
      let block: @convention(block) (AnyObject, Any?) -> Void = { view, sender in
        if PasteTargets.wants(view), PasteTargets.prefersImage, let image = savePastedImage() {
          NotificationCenter.default.post(name: pasteNotification, object: nil, userInfo: image)
          return
        }
        original(view, pasteSel, sender)
      }
      return imp_implementationWithBlock(block)
    }
  }

  // Replaces the class's own method; if it only inherits one, adds an override that calls it
  private static func hook(_ cls: AnyClass, _ sel: Selector, _ make: (IMP) -> IMP) {
    guard let method = class_getInstanceMethod(cls, sel) else { return }
    let replacement = make(method_getImplementation(method))
    if !class_addMethod(cls, sel, replacement, method_getTypeEncoding(method)) {
      method_setImplementation(method, replacement)
    }
  }

  // The clipboard's image as a JPEG file, upright, in pixels. JS draws it again at the chat's size.
  static func savePastedImage() -> [String: Any]? {
    guard let pasted = ClipboardImage.read() else { return nil }
    var image = pasted
    // JPEG has no transparency: a PNG's clear parts would turn black, so it goes on white
    let alpha = pasted.cgImage?.alphaInfo ?? .none
    let transparent = ![.none, .noneSkipFirst, .noneSkipLast].contains(alpha)
    if image.imageOrientation != .up || transparent {
      let format = UIGraphicsImageRendererFormat()
      format.scale = image.scale
      format.opaque = true
      image = UIGraphicsImageRenderer(size: image.size, format: format).image { context in
        UIColor.white.setFill()
        context.fill(CGRect(origin: .zero, size: pasted.size))
        pasted.draw(in: CGRect(origin: .zero, size: pasted.size))
      }
    }
    guard let data = image.jpegData(compressionQuality: 0.95) else { return nil }
    let url = FileManager.default.temporaryDirectory.appendingPathComponent("pasted-\(UUID().uuidString).jpg")
    do {
      try data.write(to: url)
    } catch {
      return nil
    }
    let width = image.cgImage?.width ?? Int(image.size.width * image.scale)
    let height = image.cgImage?.height ?? Int(image.size.height * image.scale)
    return ["uri": url.absoluteString, "width": width, "height": height]
  }
}

public class ExpensiaPasteModule: Module {
  private var observer: NSObjectProtocol?

  public func definition() -> ModuleDefinition {
    Name("ExpensiaPaste")

    Events("onPasteImage")

    // Whether the input with this testID takes a pasted image (JS turns it off while the chat's
    // attach button is off)
    Function("setEnabled") { (id: String, enabled: Bool) in
      DispatchQueue.main.async {
        if enabled {
          PasteHooks.install()
          PasteTargets.ids.insert(id)
        } else {
          PasteTargets.ids.remove(id)
        }
      }
    }

    // Whether the clipboard holds an image, of any kind, without reading it (no prompt)
    AsyncFunction("hasImage") { () -> Bool in
      ClipboardImage.present
    }.runOnQueue(.main)

    // The clipboard's image, saved like a pasted one (upright, on white), or nil. Reading it from
    // here (not from the system's "Pegar") may bring up iOS's paste prompt.
    AsyncFunction("readImage") { () -> [String: Any]? in
      PasteHooks.savePastedImage()
    }.runOnQueue(.main)

    OnStartObserving { [weak self] in
      guard let self else { return }
      self.observer = NotificationCenter.default.addObserver(forName: pasteNotification, object: nil, queue: .main) { [weak self] note in
        guard let image = note.userInfo as? [String: Any] else { return }
        self?.sendEvent("onPasteImage", image)
      }
    }

    OnStopObserving { [weak self] in
      if let observer = self?.observer {
        NotificationCenter.default.removeObserver(observer)
        self?.observer = nil
      }
    }
  }
}
