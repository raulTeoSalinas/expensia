import Foundation
#if canImport(ActivityKit)
import ActivityKit
#endif

// Shared by the app and the PaymentActivity widget (targets/payment-activity/_shared). The one
// place that names the App Group and its keys: modules/expensia-capture reads them from here at
// run time (ExpensiaPaymentCapture.storeConfig), and scripts/check-apple-pay.mjs checks the group
// against app.json's entitlement. Plain Foundation apart from the activity's type, so that script
// can compile this file on the Mac to run the card matching cases.

enum PaymentStore {
  static let group = "group.com.raul-salinas.expensia"
  static let pendingKey = "applePay.pending"
  static let categoriesKey = "applePay.categories"
  static let accountsKey = "applePay.accounts"
  static let langKey = "applePay.lang"

  static var defaults: UserDefaults? { UserDefaults(suiteName: group) }

  /// A payment captured by the Shortcuts action, waiting for the app to import it. `amount` is nil
  /// when Wallet's text couldn't be read as a number (the user types it in the form); `currency` is
  /// set only when the amount came in another currency than the local one ("USD", "€").
  struct Pending: Codable {
    var id: String
    var amount: Double?
    var currency: String?
    var merchant: String?
    var card: String?
    var accountId: String?
    var date: String
    var createdAt: Double
  }

  /// One of the category buttons (the user's most used expense categories, written by the app).
  struct CategoryOption: Codable, Hashable {
    var id: String
    var kind: String // "global" or "custom"
    var name: String
    var symbol: String
    var color: String
  }

  /// An Expensia account, with the normalized words that name it (its name, its bank's names).
  struct AccountOption: Codable {
    var id: String
    var name: String
    var keys: [String]
  }

  static func read<T: Decodable>(_ key: String, as type: T.Type) -> T? {
    guard let text = defaults?.string(forKey: key), let data = text.data(using: .utf8) else { return nil }
    return try? JSONDecoder().decode(type, from: data)
  }

  static func write<T: Encodable>(_ key: String, _ value: T) {
    guard let data = try? JSONEncoder().encode(value), let text = String(data: data, encoding: .utf8) else { return }
    defaults?.set(text, forKey: key)
  }

  /// The captured payments. One entry that doesn't read (no id, a broken field) is left out
  /// instead of losing the whole list; the next save drops it.
  static func pending() -> [Pending] {
    guard let text = defaults?.string(forKey: pendingKey), let data = text.data(using: .utf8),
          let items = try? JSONDecoder().decode([Lossy<Pending>].self, from: data) else { return [] }
    return items.compactMap(\.value).filter { !$0.id.isEmpty }
  }

  static func savePending(_ list: [Pending]) { write(pendingKey, list) }
  static var lang: String { defaults?.string(forKey: langKey) == "en" ? "en" : "es" }

  /// Lower case, no accents, words separated by single spaces (utils/cardMatch.js cardWords).
  static func normalize(_ text: String) -> String {
    let folded = text.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: Locale(identifier: "en_US_POSIX")).lowercased()
    let spaced = String(folded.map { $0.isLetter || $0.isNumber ? $0 : " " })
    return spaced.split(separator: " ").joined(separator: " ")
  }

  /// The same rules as utils/cardMatch.js matchAccount (both run the cases in
  /// scripts/apple-pay/card-match-cases.json): the account named exactly like the card; else the
  /// one whose name is a word sequence of the card's (or the other way round); else the one whose
  /// bank the card names. Only when there's exactly one.
  static func matchAccount(card: String?, accounts: [AccountOption]) -> AccountOption? {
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
}

/// Decodes to nil instead of failing the array it's in.
struct Lossy<T: Decodable>: Decodable {
  let value: T?
  init(from decoder: Decoder) throws { value = try? T(from: decoder) }
}

#if canImport(ActivityKit) && os(iOS)
@available(iOS 16.2, *)
struct PaymentActivityAttributes: ActivityAttributes {
  struct ContentState: Codable, Hashable {
    var done: Bool
  }

  var paymentId: String
  /// "$85.00", "USD 12.50"; empty when the amount couldn't be read
  var amountText: String
  var merchant: String?
  var card: String?
  var categories: [PaymentStore.CategoryOption]
  var lang: String
  /// When the payment was captured: activities older than the lifetime end on the next sweep
  var createdAt: Double
}
#endif
