import ActivityKit
import AppIntents
import Foundation

// Only in the app target (plugins/withMainTargetSwift copies native/ios-app/ into it at prebuild),
// never in the widget: Shortcuts must run this action in the app's process, the only one that can
// start a Live Activity.

/// "Registrar pago con Apple Pay": the Shortcuts action for the Wallet "Transaction" automation.
/// Saves the payment in the App Group for the app to import and shows the activity with the
/// category buttons. Runs without opening the app; nothing is saved as an expense until the user
/// opens it and taps Save.
@available(iOS 17.0, *)
struct LogApplePayPaymentIntent: AppIntent, LiveActivityIntent {
  static var title: LocalizedStringResource = "Log Apple Pay payment"
  static var description = IntentDescription("Saves a payment made with Apple Pay so you can file it in Expensia.")
  static var openAppWhenRun: Bool = false

  // Text, not a number: Wallet's "Amount" can arrive with a currency sign ("MX$85.00")
  @Parameter(title: "Amount") var amount: String
  @Parameter(title: "Merchant") var merchant: String?
  @Parameter(title: "Card") var card: String?

  static var parameterSummary: some ParameterSummary {
    Summary("Log \(\.$amount) at \(\.$merchant) with \(\.$card)")
  }

  func perform() async throws -> some IntentResult {
    guard let value = PaymentCapture.parseAmount(amount), value > 0 else { return .result() }
    PaymentCapture.capture(amount: value, merchant: merchant, card: card)
    return .result()
  }
}

enum PaymentCapture {
  static let lifetime: TimeInterval = 60 * 60

  /// "85", "85.5", "$1,250.00", "MX$85,50", "1.250,00" → a number. Of "," and ".", the last one
  /// with one or two digits after it is the decimal point; the rest are thousands separators.
  static func parseAmount(_ text: String) -> Double? {
    let kept = text.filter { $0.isNumber || $0 == "." || $0 == "," }
    guard !kept.isEmpty else { return nil }
    var number = kept
    if let last = kept.lastIndex(where: { $0 == "." || $0 == "," }) {
      let decimals = kept.distance(from: last, to: kept.endIndex) - 1
      let integer = kept[..<last].filter { $0.isNumber }
      if decimals > 0 && decimals <= 2 {
        number = "\(integer).\(kept[kept.index(after: last)...])"
      } else {
        number = kept.filter { $0.isNumber }
      }
    }
    return Double(number)
  }

  static func normalize(_ text: String) -> String {
    let folded = text.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: Locale(identifier: "en_US_POSIX")).lowercased()
    let spaced = String(folded.map { $0.isLetter || $0.isNumber ? $0 : " " })
    return spaced.split(separator: " ").joined(separator: " ")
  }

  /// The same rules as utils/cardMatch.js: the account named exactly like the card; else the one
  /// whose name is a word sequence of the card's (or the other way round); else the one whose bank
  /// the card names. Only when there's exactly one.
  static func matchAccount(card: String?, accounts: [PaymentStore.AccountOption]) -> PaymentStore.AccountOption? {
    let c = normalize(card ?? "")
    guard c.count >= 2 else { return nil }
    let padded = { (s: String) in " \(s) " }
    let exact = accounts.filter { normalize($0.name) == c }
    if exact.count == 1 { return exact[0] }
    let byName = accounts.filter {
      let n = normalize($0.name)
      return n.count >= 2 && (padded(c).contains(padded(n)) || padded(n).contains(padded(c)))
    }
    if byName.count == 1 { return byName[0] }
    if byName.count > 1 { return nil }
    let byBank = accounts.filter { account in account.keys.contains { $0.count >= 2 && padded(c).contains(padded($0)) } }
    return byBank.count == 1 ? byBank[0] : nil
  }

  static func amountText(_ value: Double) -> String {
    let formatter = NumberFormatter()
    formatter.locale = Locale(identifier: "en_US")
    formatter.numberStyle = .decimal
    formatter.minimumFractionDigits = 2
    formatter.maximumFractionDigits = 2
    return "$" + (formatter.string(from: NSNumber(value: value)) ?? String(format: "%.2f", value))
  }

  static func today() -> String {
    let formatter = DateFormatter()
    formatter.calendar = Calendar(identifier: .gregorian)
    formatter.locale = Locale(identifier: "en_US_POSIX")
    formatter.dateFormat = "yyyy-MM-dd"
    return formatter.string(from: Date())
  }

  @discardableResult
  static func capture(amount: Double, merchant: String?, card: String?) -> PaymentStore.Pending {
    let clean = { (s: String?) -> String? in
      let t = s?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
      return t.isEmpty ? nil : t
    }
    let accounts = PaymentStore.read(PaymentStore.accountsKey, as: [PaymentStore.AccountOption].self) ?? []
    let account = matchAccount(card: card, accounts: accounts)
    let pending = PaymentStore.Pending(
      id: UUID().uuidString.lowercased(),
      amount: amount,
      merchant: clean(merchant),
      card: clean(card),
      accountId: account?.id,
      date: today(),
      createdAt: Date().timeIntervalSince1970
    )
    var list = PaymentStore.pending()
    list.append(pending)
    PaymentStore.savePending(list)
    if #available(iOS 17.0, *) {
      startActivity(for: pending, accountName: account?.name)
    }
    return pending
  }

  @available(iOS 17.0, *)
  static func startActivity(for pending: PaymentStore.Pending, accountName: String?) {
    guard ActivityAuthorizationInfo().areActivitiesEnabled else { return }
    endActivities(ids: [], olderThan: lifetime)
    let categories = PaymentStore.read(PaymentStore.categoriesKey, as: [PaymentStore.CategoryOption].self) ?? []
    let attributes = PaymentActivityAttributes(
      paymentId: pending.id,
      amountText: amountText(pending.amount),
      merchant: pending.merchant,
      card: accountName ?? pending.card,
      categories: Array(categories.prefix(3)),
      lang: PaymentStore.lang
    )
    // Stale after an hour: the buttons give way to "open it in Expensia", and the next capture or
    // the next time the app opens ends it
    let content = ActivityContent(state: PaymentActivityAttributes.ContentState(done: false), staleDate: Date().addingTimeInterval(lifetime))
    _ = try? Activity.request(attributes: attributes, content: content, pushType: nil)
  }

  /// Ends the activities of these payments, and every one older than `olderThan` seconds.
  @available(iOS 17.0, *)
  static func endActivities(ids: [String], olderThan: TimeInterval) {
    let limit = Date().addingTimeInterval(-olderThan).timeIntervalSince1970
    let createdAt = Dictionary(PaymentStore.pending().map { ($0.id, $0.createdAt) }, uniquingKeysWith: { a, _ in a })
    for activity in Activity<PaymentActivityAttributes>.activities {
      let id = activity.attributes.paymentId
      let old = (createdAt[id] ?? 0) < limit
      if ids.contains(id) || old {
        Task { await activity.end(ActivityContent(state: .init(done: true), staleDate: nil), dismissalPolicy: .immediate) }
      }
    }
  }
}

/// What modules/expensia-capture calls (by name, since a module can't see the app's own types):
/// the dev button's fake payment, through the same capture as the Shortcuts action, and ending
/// the activities of payments the app already imported.
@objc(ExpensiaPaymentCapture)
public class ExpensiaPaymentCapture: NSObject {
  @objc public static func simulate(_ payload: NSDictionary) {
    guard #available(iOS 17.0, *) else { return }
    var intent = LogApplePayPaymentIntent()
    intent.amount = payload["amount"] as? String ?? "0"
    intent.merchant = payload["merchant"] as? String
    intent.card = payload["card"] as? String
    let configured = intent
    Task { _ = try? await configured.perform() }
  }

  @objc public static func endActivities(_ payload: NSDictionary) {
    guard #available(iOS 17.0, *) else { return }
    let ids = payload["ids"] as? [String] ?? []
    let olderThan = payload["olderThan"] as? Double ?? PaymentCapture.lifetime
    PaymentCapture.endActivities(ids: ids, olderThan: olderThan)
  }
}
