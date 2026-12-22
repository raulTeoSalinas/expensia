import ActivityKit
import Foundation

// Shared by the app and the PaymentActivity widget (targets/payment-activity/_shared).
// The app's JS side reads and writes the same App Group keys through modules/expensia-capture.

enum PaymentStore {
  static let group = "group.com.raul-salinas.expensia"
  static let pendingKey = "applePay.pending"
  static let categoriesKey = "applePay.categories"
  static let accountsKey = "applePay.accounts"
  static let langKey = "applePay.lang"

  static var defaults: UserDefaults? { UserDefaults(suiteName: group) }

  /// A payment captured by the Shortcuts action, waiting for the app to import it.
  struct Pending: Codable {
    var id: String
    var amount: Double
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

  static func pending() -> [Pending] { read(pendingKey, as: [Pending].self) ?? [] }
  static func savePending(_ list: [Pending]) { write(pendingKey, list) }
  static var lang: String { defaults?.string(forKey: langKey) == "en" ? "en" : "es" }
}

@available(iOS 16.2, *)
struct PaymentActivityAttributes: ActivityAttributes {
  struct ContentState: Codable, Hashable {
    var done: Bool
  }

  var paymentId: String
  var amountText: String
  var merchant: String?
  var card: String?
  var categories: [PaymentStore.CategoryOption]
  var lang: String
}
