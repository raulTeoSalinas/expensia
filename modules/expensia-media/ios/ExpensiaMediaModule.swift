import AVFoundation
import ExpoModulesCore
import PDFKit
import Speech
import UIKit

// The chat's dictation and attachments.
//
// Dictation runs only on the phone: the recognizer is told to stay on the device, and where it
// can't (no on-device model for the language) it doesn't start at all, so no audio ever leaves the
// phone. The text comes back through "onSpeech" events as it is heard: { type: "partial" | "final"
// | "end" | "error" | "level", text?, code?, level? }.
//
// An image is drawn again at most `maxSide` pixels on its long side, as JPEG, before it is sent; a
// PDF is opened here only to say how many pages it has and whether it's locked.
public class ExpensiaMediaModule: Module {
  private var recognizer: SFSpeechRecognizer?
  private var request: SFSpeechAudioBufferRecognitionRequest?
  private var task: SFSpeechRecognitionTask?
  private var engine: AVAudioEngine?
  private var lastLevelAt: TimeInterval = 0

  public func definition() -> ModuleDefinition {
    Name("ExpensiaMedia")
    Events("onSpeech")

    // "granted" | "denied" | "undetermined" for the microphone and for speech recognition
    Function("speechPermissions") { () -> [String: String] in
      ["microphone": Self.microphoneStatus(), "speech": Self.speechStatus()]
    }

    // Asks for whichever of the two hasn't been answered, then says where both stand
    AsyncFunction("requestSpeechPermissions") { (promise: Promise) in
      SFSpeechRecognizer.requestAuthorization { _ in
        Self.requestMicrophone { _ in
          promise.resolve(["microphone": Self.microphoneStatus(), "speech": Self.speechStatus()])
        }
      }
    }

    // Whether this phone can dictate in this language without the network
    Function("isSpeechAvailable") { (locale: String) -> Bool in
      guard let r = SFSpeechRecognizer(locale: Locale(identifier: locale)) else { return false }
      return r.supportsOnDeviceRecognition
    }

    AsyncFunction("startSpeech") { (locale: String) in
      try self.start(locale: locale)
    }.runOnQueue(.main)

    // Stops listening; the last words still come as "final", then "end"
    AsyncFunction("stopSpeech") {
      self.finishAudio()
      self.request?.endAudio()
    }.runOnQueue(.main)

    // Stops and drops what hasn't come back yet
    AsyncFunction("cancelSpeech") {
      self.task?.cancel()
      self.teardown()
    }.runOnQueue(.main)

    // { base64, width, height, bytes } of the image at `uri`, drawn again as JPEG
    AsyncFunction("downscaleJpeg") { (uri: String, maxSide: Double, quality: Double) throws -> [String: Any] in
      let path = uri.hasPrefix("file://") ? (URL(string: uri)?.path ?? uri) : uri
      guard let image = UIImage(contentsOfFile: path) else { throw MediaError("image_unreadable") }
      // A file's image has scale 1, so its size is in pixels; drawing it applies its orientation
      let w = image.size.width * image.scale
      let h = image.size.height * image.scale
      let ratio = min(1, CGFloat(maxSide) / max(w, h))
      let size = CGSize(width: max(1, floor(w * ratio)), height: max(1, floor(h * ratio)))
      let format = UIGraphicsImageRendererFormat()
      format.scale = 1
      format.opaque = true
      let drawn = UIGraphicsImageRenderer(size: size, format: format).image { ctx in
        UIColor.white.setFill()
        ctx.fill(CGRect(origin: .zero, size: size))
        image.draw(in: CGRect(origin: .zero, size: size))
      }
      guard let data = drawn.jpegData(compressionQuality: CGFloat(quality)) else { throw MediaError("image_unreadable") }
      return ["base64": data.base64EncodedString(), "width": Int(size.width), "height": Int(size.height), "bytes": data.count]
    }

    // { pages, locked } of the PDF at `uri`; pages is 0 when it can't be opened
    AsyncFunction("pdfInfo") { (uri: String) -> [String: Any] in
      let url = uri.hasPrefix("file://") ? URL(string: uri) : URL(fileURLWithPath: uri)
      guard let url, let doc = PDFDocument(url: url) else {
        return ["pages": 0, "locked": false]
      }
      return ["pages": doc.pageCount, "locked": doc.isLocked]
    }

    OnDestroy {
      self.task?.cancel()
      self.teardown()
    }
  }

  // MARK: - Dictation

  private func start(locale: String) throws {
    task?.cancel()
    teardown()
    guard Self.speechStatus() == "granted", Self.microphoneStatus() == "granted" else { throw MediaError("not_authorized") }
    guard let recognizer = SFSpeechRecognizer(locale: Locale(identifier: locale)), recognizer.supportsOnDeviceRecognition else {
      throw MediaError("unavailable")
    }
    guard recognizer.isAvailable else { throw MediaError("busy") }

    let session = AVAudioSession.sharedInstance()
    try session.setCategory(.record, mode: .measurement, options: .duckOthers)
    try session.setActive(true, options: .notifyOthersOnDeactivation)

    let request = SFSpeechAudioBufferRecognitionRequest()
    request.shouldReportPartialResults = true
    // Never the network: no audio leaves the phone
    request.requiresOnDeviceRecognition = true
    if #available(iOS 16, *) { request.addsPunctuation = true }

    let engine = AVAudioEngine()
    let input = engine.inputNode
    let format = input.outputFormat(forBus: 0)
    guard format.sampleRate > 0, format.channelCount > 0 else {
      try? session.setActive(false, options: .notifyOthersOnDeactivation)
      throw MediaError("no_microphone")
    }
    input.installTap(onBus: 0, bufferSize: 1024, format: format) { [weak self] buffer, _ in
      request.append(buffer)
      self?.sendLevel(buffer)
    }
    engine.prepare()
    try engine.start()

    self.recognizer = recognizer
    self.request = request
    self.engine = engine
    task = recognizer.recognitionTask(with: request) { [weak self] result, error in
      guard let self else { return }
      if let result {
        let text = result.bestTranscription.formattedString
        self.sendEvent("onSpeech", ["type": result.isFinal ? "final" : "partial", "text": text])
        if result.isFinal {
          DispatchQueue.main.async { self.endTask() }
          return
        }
      }
      if let error {
        let nsError = error as NSError
        // Nothing was heard, or the user stopped before anything was: just the end
        let silent = nsError.domain == "kAFAssistantErrorDomain" && [203, 216, 301, 1110].contains(nsError.code)
        if !silent { self.sendEvent("onSpeech", ["type": "error", "code": "failed"]) }
        DispatchQueue.main.async { self.endTask() }
      }
    }
  }

  private func sendLevel(_ buffer: AVAudioPCMBuffer) {
    let now = Date().timeIntervalSince1970
    guard now - lastLevelAt > 0.08, let data = buffer.floatChannelData?[0] else { return }
    lastLevelAt = now
    let n = Int(buffer.frameLength)
    guard n > 0 else { return }
    var sum: Float = 0
    for i in 0..<n { sum += data[i] * data[i] }
    let rms = sqrt(sum / Float(n))
    // 0 (silence) to 1 (speaking up), on a log scale
    let db = 20 * log10(max(rms, 0.000_01))
    let level = max(0, min(1, (db + 50) / 40))
    sendEvent("onSpeech", ["type": "level", "level": level])
  }

  private func finishAudio() {
    guard let engine else { return }
    if engine.isRunning { engine.stop() }
    engine.inputNode.removeTap(onBus: 0)
    self.engine = nil
  }

  private func endTask() {
    guard task != nil || engine != nil else { return }
    teardown()
    sendEvent("onSpeech", ["type": "end"])
  }

  private func teardown() {
    finishAudio()
    request = nil
    task = nil
    recognizer = nil
    try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
  }

  // MARK: - Permissions

  private static func speechStatus() -> String {
    switch SFSpeechRecognizer.authorizationStatus() {
    case .authorized: return "granted"
    case .notDetermined: return "undetermined"
    default: return "denied"
    }
  }

  private static func microphoneStatus() -> String {
    if #available(iOS 17, *) {
      switch AVAudioApplication.shared.recordPermission {
      case .granted: return "granted"
      case .undetermined: return "undetermined"
      default: return "denied"
      }
    }
    switch AVAudioSession.sharedInstance().recordPermission {
    case .granted: return "granted"
    case .undetermined: return "undetermined"
    default: return "denied"
    }
  }

  private static func requestMicrophone(_ done: @escaping (Bool) -> Void) {
    if #available(iOS 17, *) {
      AVAudioApplication.requestRecordPermission(completionHandler: done)
    } else {
      AVAudioSession.sharedInstance().requestRecordPermission(done)
    }
  }
}

// The reason is a short code the JS side reads: not_authorized, unavailable, busy, no_microphone,
// image_unreadable
private final class MediaError: GenericException<String> {
  override var reason: String { param }
}
