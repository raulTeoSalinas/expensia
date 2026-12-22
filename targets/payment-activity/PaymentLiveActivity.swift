import ActivityKit
import SwiftUI
import WidgetKit

// The activity a captured Apple Pay payment shows: the amount, where and with what, the user's three
// most used expense categories as buttons and a fourth, Other. Every tap opens the app on that
// payment's form, where the user reviews it and taps Save: a category button with that category
// already chosen (expensia://pending?id=...&cat=...&kind=...), Other or the card itself without one.
// Nothing is saved from the lock screen.

private let ink = Color(red: 6 / 255, green: 27 / 255, blue: 32 / 255) // #061b20
private let lime = Color(red: 198 / 255, green: 244 / 255, blue: 50 / 255) // #c6f432

private extension Color {
  init(hex: String) {
    let digits = hex.trimmingCharacters(in: CharacterSet(charactersIn: "#"))
    var value: UInt64 = 0
    Scanner(string: digits).scanHexInt64(&value)
    self.init(
      red: Double((value >> 16) & 0xFF) / 255,
      green: Double((value >> 8) & 0xFF) / 255,
      blue: Double(value & 0xFF) / 255
    )
  }
}

private struct Copy {
  let lang: String
  var kicker: String { "APPLE PAY" }
  var openToFinish: String { lang == "en" ? "Open Expensia to finish it" : "Ábrelo en Expensia para completarlo" }
  var other: String { lang == "en" ? "Other" : "Otra" }
  /// In place of the amount when Wallet's couldn't be read
  var noAmount: String { lang == "en" ? "Apple Pay payment" : "Pago con Apple Pay" }
}

/// The amount, or "Pago con Apple Pay" without one
@available(iOS 17.0, *)
private func headline(_ attributes: PaymentActivityAttributes) -> String {
  attributes.amountText.isEmpty ? Copy(lang: attributes.lang).noAmount : attributes.amountText
}

@available(iOS 17.0, *)
private func detailLine(_ attributes: PaymentActivityAttributes) -> String {
  [attributes.merchant, attributes.card].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " · ")
}

@available(iOS 17.0, *)
private func shortAmount(_ text: String) -> String {
  if text.isEmpty { return "—" }
  return text.hasSuffix(".00") ? String(text.dropLast(3)) : text
}

@available(iOS 17.0, *)
private func openURL(_ attributes: PaymentActivityAttributes, category: PaymentStore.CategoryOption? = nil) -> URL? {
  var components = URLComponents()
  components.scheme = "expensia"
  components.host = "pending"
  components.queryItems = [URLQueryItem(name: "id", value: attributes.paymentId)]
  if let category {
    components.queryItems? += [URLQueryItem(name: "cat", value: category.id), URLQueryItem(name: "kind", value: category.kind)]
  }
  return components.url
}

@available(iOS 17.0, *)
private struct CategoryButtons: View {
  let attributes: PaymentActivityAttributes
  var compact = false

  var body: some View {
    HStack(spacing: compact ? 6 : 8) {
      ForEach(attributes.categories.prefix(3), id: \.self) { category in
        if let url = openURL(attributes, category: category) {
          Link(destination: url) {
            label(symbol: category.symbol, name: category.name, color: Color(hex: category.color))
          }
        }
      }
      // Other: the same as tapping the card, it opens the payment's form in the app
      if let url = openURL(attributes) {
        Link(destination: url) {
          label(symbol: "ellipsis", name: Copy(lang: attributes.lang).other, color: .white.opacity(0.7))
        }
      }
    }
  }

  private func label(symbol: String, name: String, color: Color) -> some View {
    VStack(spacing: 4) {
      Image(systemName: symbol)
        .font(.system(size: compact ? 13 : 15, weight: .semibold))
        .foregroundStyle(color)
        .frame(height: compact ? 16 : 18)
      Text(name)
        .font(.system(size: compact ? 10 : 11, weight: .medium))
        .lineLimit(1)
        .minimumScaleFactor(0.75)
        .foregroundStyle(.white)
    }
    .frame(maxWidth: .infinity)
    .padding(.vertical, compact ? 6 : 8)
    .padding(.horizontal, 4)
    .background(RoundedRectangle(cornerRadius: 12, style: .continuous).fill(.white.opacity(0.1)))
  }
}

@available(iOS 17.0, *)
private struct LockScreenView: View {
  let context: ActivityViewContext<PaymentActivityAttributes>

  var body: some View {
    let attributes = context.attributes
    let copy = Copy(lang: attributes.lang)
    let detail = detailLine(attributes)
    // The lock screen gives an activity at most 160 points: one header row and the buttons
    VStack(alignment: .leading, spacing: 10) {
      HStack(alignment: .center, spacing: 10) {
        Image(systemName: "creditcard.fill")
          .font(.system(size: 15, weight: .semibold))
          .foregroundStyle(ink)
          .frame(width: 32, height: 32)
          .background(Circle().fill(lime))
        VStack(alignment: .leading, spacing: 0) {
          Text(headline(attributes))
            .font(.system(size: attributes.amountText.isEmpty ? 20 : 24, weight: .bold, design: .rounded))
            .foregroundStyle(.white)
            .minimumScaleFactor(0.7)
            .lineLimit(1)
          if !detail.isEmpty {
            Text(detail)
              .font(.footnote)
              .foregroundStyle(.white.opacity(0.7))
              .lineLimit(1)
          }
        }
        Spacer(minLength: 8)
        Text(copy.kicker)
          .font(.system(size: 10, weight: .semibold))
          .tracking(1)
          .foregroundStyle(lime)
          .lineLimit(1)
      }
      if context.isStale || attributes.categories.isEmpty {
        Text(copy.openToFinish)
          .font(.footnote)
          .foregroundStyle(.white.opacity(0.7))
      } else {
        CategoryButtons(attributes: attributes, compact: true)
      }
    }
    .padding(.horizontal, 16)
    .padding(.vertical, 14)
  }
}

@available(iOS 17.0, *)
struct PaymentLiveActivity: Widget {
  var body: some WidgetConfiguration {
    ActivityConfiguration(for: PaymentActivityAttributes.self) { context in
      LockScreenView(context: context)
        .activityBackgroundTint(ink)
        .activitySystemActionForegroundColor(lime)
        .widgetURL(openURL(context.attributes))
    } dynamicIsland: { context in
      let attributes = context.attributes
      let copy = Copy(lang: attributes.lang)
      return DynamicIsland {
        DynamicIslandExpandedRegion(.leading) {
          VStack(alignment: .leading, spacing: 2) {
            Text("APPLE PAY")
              .font(.system(size: 9, weight: .semibold))
              .tracking(1)
              .foregroundStyle(lime)
              .lineLimit(1)
            // Without an amount, "Pago con Apple Pay" takes two short lines: the region is narrow
            Text(headline(attributes))
              .font(.system(size: attributes.amountText.isEmpty ? 15 : 22, weight: .bold, design: .rounded))
              .foregroundStyle(.white)
              .lineLimit(attributes.amountText.isEmpty ? 2 : 1)
              .minimumScaleFactor(0.7)
              .fixedSize(horizontal: false, vertical: true)
          }
          .padding(.leading, 8)
        }
        DynamicIslandExpandedRegion(.trailing) {
          Text(detailLine(attributes))
            .font(.caption)
            .foregroundStyle(.white.opacity(0.7))
            .lineLimit(2)
            .multilineTextAlignment(.trailing)
            .padding(.trailing, 4)
        }
        DynamicIslandExpandedRegion(.bottom) {
          if context.isStale || attributes.categories.isEmpty {
            Text(copy.openToFinish).font(.caption).foregroundStyle(.white.opacity(0.7))
          } else {
            CategoryButtons(attributes: attributes, compact: true)
          }
        }
      } compactLeading: {
        Image(systemName: "creditcard.fill").foregroundStyle(lime)
      } compactTrailing: {
        Text(shortAmount(attributes.amountText))
          .font(.system(size: 14, weight: .semibold, design: .rounded))
          .foregroundStyle(lime)
      } minimal: {
        Image(systemName: "creditcard.fill").foregroundStyle(lime)
      }
      .widgetURL(openURL(attributes))
      .keylineTint(lime)
    }
  }
}
