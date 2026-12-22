import ExpoModulesCore
import Foundation

// The app's side of the Apple Pay capture. The App Group keys are the same ones the app target's
// Shortcuts action and the PaymentActivity widget use (targets/payment-activity/_shared).
private let group = "group.com.raul-salinas.expensia"
private let pendingKey = "applePay.pending"
private let categoriesKey = "applePay.categories"
private let accountsKey = "applePay.accounts"
private let langKey = "applePay.lang"

public class ExpensiaCaptureModule: Module {
  public func definition() -> ModuleDefinition {
    Name("ExpensiaCapture")

    // Whether this build has the Shortcuts action (the class lives in the app target)
    Function("isAvailable") { () -> Bool in
      NSClassFromString("ExpensiaPaymentCapture") != nil && UserDefaults(suiteName: group) != nil
    }

    // The captured payments, as the JSON array the action wrote
    Function("getPending") { () -> String in
      UserDefaults(suiteName: group)?.string(forKey: pendingKey) ?? "[]"
    }

    // Takes the imported payments out, keeping any captured since they were read
    Function("removePending") { (ids: [String]) in
      guard let defaults = UserDefaults(suiteName: group),
            let text = defaults.string(forKey: pendingKey),
            let data = text.data(using: .utf8),
            let list = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]] else { return }
      let kept = list.filter { !ids.contains(($0["id"] as? String) ?? "") }
      if let out = try? JSONSerialization.data(withJSONObject: kept), let json = String(data: out, encoding: .utf8) {
        defaults.set(json, forKey: pendingKey)
      }
    }

    // The category buttons and the accounts to match cards with, so the action needs no JS
    Function("setContext") { (categories: String, accounts: String, lang: String) in
      let defaults = UserDefaults(suiteName: group)
      defaults?.set(categories, forKey: categoriesKey)
      defaults?.set(accounts, forKey: accountsKey)
      defaults?.set(lang, forKey: langKey)
    }

    Function("clear") {
      let defaults = UserDefaults(suiteName: group)
      for key in [pendingKey, categoriesKey, accountsKey] { defaults?.removeObject(forKey: key) }
    }

    // Development only: the same capture as the Shortcuts action, with the given data
    Function("simulatePayment") { (amount: String, merchant: String?, card: String?) in
      var payload: [String: Any] = ["amount": amount]
      if let merchant { payload["merchant"] = merchant }
      if let card { payload["card"] = card }
      Self.call("simulate:", payload)
    }

    Function("endActivities") { (ids: [String], olderThanSeconds: Double) in
      Self.call("endActivities:", ["ids": ids, "olderThan": olderThanSeconds])
    }
  }

  private static func call(_ selector: String, _ payload: [String: Any]) {
    guard let cls = NSClassFromString("ExpensiaPaymentCapture") else { return }
    _ = (cls as AnyObject).perform(NSSelectorFromString(selector), with: payload as NSDictionary)
  }
}
