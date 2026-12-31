import ExpoModulesCore
import ObjectiveC
import UIKit

// "Pegar" with an image in a React Native text input. RN's TextInput (RCTUITextView, the multiline
// one) only pastes text: with just an image copied, iOS doesn't even offer "Pegar". For the inputs
// JS names here by testID, two of its methods get a step in front:
//   - canPerformAction(paste:) says yes when the clipboard has an image and no text;
//   - paste: saves that image as a JPEG in the temporary folder and sends `onPasteImage` instead
//     of pasting (the text already typed stays as it is).
// Reading the clipboard inside the system's own "Pegar" doesn't bring up iOS's paste prompt.
// With text on the clipboard nothing changes: RN pastes it as always.

private let pasteNotification = Notification.Name("ExpensiaPasteImage")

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

  // Neither property reads the contents, so neither asks the user
  static var imageOnly: Bool {
    let board = UIPasteboard.general
    return board.hasImages && !board.hasStrings
  }
}

private enum PasteHooks {
  static var installed = false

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
        if PasteTargets.wants(view), PasteTargets.imageOnly, let image = savePastedImage() {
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
  private static func savePastedImage() -> [String: Any]? {
    guard let pasted = UIPasteboard.general.image else { return nil }
    var image = pasted
    if image.imageOrientation != .up {
      let format = UIGraphicsImageRendererFormat()
      format.scale = image.scale
      image = UIGraphicsImageRenderer(size: image.size, format: format).image { _ in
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

    // The input with this testID takes a pasted image from now on
    Function("enable") { (id: String) in
      DispatchQueue.main.async {
        PasteHooks.install()
        PasteTargets.ids.insert(id)
      }
    }

    Function("disable") { (id: String) in
      DispatchQueue.main.async {
        PasteTargets.ids.remove(id)
      }
    }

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
