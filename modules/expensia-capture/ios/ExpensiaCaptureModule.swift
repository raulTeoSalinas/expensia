import ExpoModulesCore
import Foundation

// The app's side of the Apple Pay capture. The App Group and its keys aren't spelled here: they
// come from PaymentStore (targets/payment-activity/_shared), which the app target compiles, through
// ExpensiaPaymentCapture.storeConfig. A module can't see the app's types, so it asks by name.
private struct Store {
  let defaults: UserDefaults
  let pending: String
  let categories: String
  let accounts: String
  let lang: String

  static let shared: Store? = {
    guard let cls = NSClassFromString("ExpensiaPaymentCapture"),
          let config = (cls as AnyObject).perform(NSSelectorFromString("storeConfig"))?.takeUnretainedValue() as? [String: String],
          let group = config["group"], let defaults = UserDefaults(suiteName: group),
          let pending = config["pending"], let categories = config["categories"],
          let accounts = config["accounts"], let lang = config["lang"] else { return nil }
    return Store(defaults: defaults, pending: pending, categories: categories, accounts: accounts, lang: lang)
  }()
}

public class ExpensiaCaptureModule: Module {
  public func definition() -> ModuleDefinition {
    Name("ExpensiaCapture")

    // Whether this build has the Shortcuts action and its App Group
    Function("isAvailable") { () -> Bool in
      Store.shared != nil
    }

    // The captured payments, as the JSON array the action wrote
    Function("getPending") { () -> String in
      guard let store = Store.shared else { return "[]" }
      return store.defaults.string(forKey: store.pending) ?? "[]"
    }

    // Takes these payments out, keeping any captured since they were read. Entries without an id
    // (which nothing can import or name) go too.
    Function("removePending") { (ids: [String]) in
      guard let store = Store.shared,
            let text = store.defaults.string(forKey: store.pending),
            let data = text.data(using: .utf8),
            let list = try? JSONSerialization.jsonObject(with: data) as? [Any] else { return }
      let kept = list.compactMap { $0 as? [String: Any] }.filter {
        guard let id = $0["id"] as? String, !id.isEmpty else { return false }
        return !ids.contains(id)
      }
      if let out = try? JSONSerialization.data(withJSONObject: kept), let json = String(data: out, encoding: .utf8) {
        store.defaults.set(json, forKey: store.pending)
      }
    }

    // The category buttons and the accounts to match cards with, so the action needs no JS
    Function("setContext") { (categories: String, accounts: String, lang: String) in
      guard let store = Store.shared else { return }
      store.defaults.set(categories, forKey: store.categories)
      store.defaults.set(accounts, forKey: store.accounts)
      store.defaults.set(lang, forKey: store.lang)
    }

    Function("clear") {
      guard let store = Store.shared else { return }
      for key in [store.pending, store.categories, store.accounts] { store.defaults.removeObject(forKey: key) }
    }

    // Development only: the same capture as the Shortcuts action, with the given data
    Function("simulatePayment") { (amount: String, merchant: String?, card: String?) in
      var payload: [String: Any] = ["amount": amount]
      if let merchant { payload["merchant"] = merchant }
      if let card { payload["card"] = card }
      Self.call("simulate:", payload)
    }

    // Ends the activities of these payments (saved or discarded), and any older than the limit
    Function("endActivities") { (ids: [String], olderThanSeconds: Double) in
      Self.call("endActivities:", ["ids": ids, "olderThan": olderThanSeconds])
    }
  }

  private static func call(_ selector: String, _ payload: [String: Any]) {
    guard let cls = NSClassFromString("ExpensiaPaymentCapture") else { return }
    _ = (cls as AnyObject).perform(NSSelectorFromString(selector), with: payload as NSDictionary)
  }
}
