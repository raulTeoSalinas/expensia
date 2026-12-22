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
    // An amount that doesn't read as a number still saves the payment, without one: it waits in
    // Por completar and the form asks for the amount
    let value = PaymentCapture.parseAmount(amount).flatMap { $0 > 0 ? $0 : nil }
    let currency = value == nil ? nil : PaymentCapture.foreignCurrency(amount)
    await PaymentCapture.capture(amount: value, currency: currency, merchant: merchant, card: card)
    return .result()
  }
}

enum PaymentCapture {
  static let lifetime: TimeInterval = 60 * 60
  /// iOS shows at most this many of an app's activities at once: a request past it fails silently
  static let maxActivities = 5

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

  // What Wallet writes around a peso amount: nothing, "$", "MX$", "MXN"
  private static let localMarks: Set<String> = ["", "$", "MX$", "MXN", "MXN$", "$MXN", "MEX$", "MN"]

  // Signs Wallet writes for other currencies whose code is certain; the rest are kept as written
  private static let codes: [String: String] = ["US$": "USD", "USD$": "USD", "€": "EUR", "£": "GBP", "CA$": "CAD"]

  /// The currency an amount came in when it isn't the local one: its code ("USD", "EUR") or, for a
  /// sign without a sure code, what's left of the text without the number, upper case. Nil for
  /// pesos or a bare number. Not converted: the app only flags it so the user checks the amount.
  static func foreignCurrency(_ text: String) -> String? {
    let mark = text.filter { !($0.isNumber || $0 == "." || $0 == "," || $0 == "-" || $0.isWhitespace) }.uppercased()
    return localMarks.contains(mark) ? nil : codes[mark] ?? mark
  }

  /// "$85.00", or "USD 12.50" in another currency; empty without an amount (the activity then
  /// shows "Apple Pay payment" in its place).
  static func amountText(_ value: Double?, currency: String?) -> String {
    guard let value else { return "" }
    let formatter = NumberFormatter()
    formatter.locale = Locale(identifier: "en_US")
    formatter.numberStyle = .decimal
    formatter.minimumFractionDigits = 2
    formatter.maximumFractionDigits = 2
    let number = formatter.string(from: NSNumber(value: value)) ?? String(format: "%.2f", value)
    return currency.map { "\($0) \(number)" } ?? "$" + number
  }

  static func today() -> String {
    let formatter = DateFormatter()
    formatter.calendar = Calendar(identifier: .gregorian)
    formatter.locale = Locale(identifier: "en_US_POSIX")
    formatter.dateFormat = "yyyy-MM-dd"
    return formatter.string(from: Date())
  }

  @discardableResult
  static func capture(amount: Double?, currency: String?, merchant: String?, card: String?) async -> PaymentStore.Pending {
    let clean = { (s: String?) -> String? in
      let t = s?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
      return t.isEmpty ? nil : t
    }
    let accounts = PaymentStore.read(PaymentStore.accountsKey, as: [PaymentStore.AccountOption].self) ?? []
    let account = PaymentStore.matchAccount(card: card, accounts: accounts)
    let pending = PaymentStore.Pending(
      id: UUID().uuidString.lowercased(),
      amount: amount,
      currency: currency,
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
      await startActivity(for: pending, accountName: account?.name)
    }
    return pending
  }

  @available(iOS 17.0, *)
  static func startActivity(for pending: PaymentStore.Pending, accountName: String?) async {
    guard ActivityAuthorizationInfo().areActivitiesEnabled else { return }
    // Activities past their hour end, and with iOS's limit reached the oldest give way: the newest
    // payment is the one the user is looking at. Theirs still wait in Por completar.
    let limit = Date().addingTimeInterval(-lifetime).timeIntervalSince1970
    let shown = Activity<PaymentActivityAttributes>.activities
      .filter { $0.activityState == .active || $0.activityState == .stale }
      .sorted { $0.attributes.createdAt < $1.attributes.createdAt }
    let expired = shown.filter { $0.attributes.createdAt < limit }
    let current = shown.filter { $0.attributes.createdAt >= limit }
    for activity in expired + current.prefix(max(0, current.count - (maxActivities - 1))) {
      await activity.end(ActivityContent(state: .init(done: true), staleDate: nil), dismissalPolicy: .immediate)
    }
    let categories = PaymentStore.read(PaymentStore.categoriesKey, as: [PaymentStore.CategoryOption].self) ?? []
    let attributes = PaymentActivityAttributes(
      paymentId: pending.id,
      amountText: amountText(pending.amount, currency: pending.currency),
      merchant: pending.merchant,
      card: accountName ?? pending.card,
      categories: Array(categories.prefix(3)),
      lang: PaymentStore.lang,
      createdAt: pending.createdAt
    )
    // Stale after an hour: the buttons give way to "open it in Expensia". It ends when its payment
    // is saved or discarded in the app, or on the next sweep after the hour (a capture, an import)
    let content = ActivityContent(state: PaymentActivityAttributes.ContentState(done: false), staleDate: Date().addingTimeInterval(lifetime))
    _ = try? Activity.request(attributes: attributes, content: content, pushType: nil)
  }

  /// Ends the activities of these payments, and every one older than `olderThan` seconds (by its
  /// own capture time: the payment itself may already be out of the App Group, in the app).
  @available(iOS 17.0, *)
  static func endActivities(ids: [String], olderThan: TimeInterval) {
    let limit = Date().addingTimeInterval(-olderThan).timeIntervalSince1970
    for activity in Activity<PaymentActivityAttributes>.activities {
      let id = activity.attributes.paymentId
      let old = activity.attributes.createdAt < limit
      if ids.contains(id) || old {
        Task { await activity.end(ActivityContent(state: .init(done: true), staleDate: nil), dismissalPolicy: .immediate) }
      }
    }
  }
}

/// What modules/expensia-capture calls (by name, since a module can't see the app's own types):
/// where the App Group and its keys are, the dev button's fake payment (through the same capture as
/// the Shortcuts action), and ending the activities of payments saved or discarded in the app.
@objc(ExpensiaPaymentCapture)
public class ExpensiaPaymentCapture: NSObject {
  /// PaymentStore's group and keys, so the module never spells them itself
  @objc public static func storeConfig() -> NSDictionary {
    [
      "group": PaymentStore.group,
      "pending": PaymentStore.pendingKey,
      "categories": PaymentStore.categoriesKey,
      "accounts": PaymentStore.accountsKey,
      "lang": PaymentStore.langKey,
    ]
  }

  @objc public static func simulate(_ payload: NSDictionary) {
    guard #available(iOS 17.0, *) else { return }
    var intent = LogApplePayPaymentIntent()
    intent.amount = payload["amount"] as? String ?? ""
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
