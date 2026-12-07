import Foundation

/// One Products row: what a unit cost us the last time we bought it. Machine
/// prices and margins live on the detail screen, one tap away.
nonisolated struct ProductRowDisplay: Equatable, Sendable {
    /// "$0.58", or "No cost yet".
    let costText: String
    let hasCost: Bool

    /// `pricing` is `nil` when the snapshot has no row for the product, such as
    /// one added since: the same as never bought, never $0.
    init(pricing: RemoteProductPricing?) {
        guard let lastPurchase = pricing?.lastPurchase else {
            costText = "No cost yet"
            hasCost = false
            return
        }
        costText = Money.formatCents(lastPurchase.unitCostCents)
        hasCost = true
    }
}

nonisolated enum DisplayFormat {
    /// The web's `formatPercent`: `Math.round`, so halves round up.
    static func percent(_ fraction: Double) -> String {
        "\(Int((fraction * 100 + 0.5).rounded(.down)))%"
    }

    /// The web's `formatShortDate`: "Nov 28", with the year only when it isn't
    /// this one.
    static func shortDate(_ date: Date, now: Date, timeZone: TimeZone = .current) -> String {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = timeZone
        let isThisYear = calendar.component(.year, from: date) == calendar.component(.year, from: now)

        var style = Date.FormatStyle(date: .omitted, time: .omitted, locale: Locale(identifier: "en_US"), timeZone: timeZone)
            .month(.abbreviated)
            .day()
        if !isThisYear {
            style = style.year()
        }
        return date.formatted(style)
    }

    /// "1 unit", "36 units".
    static func units(_ count: Int) -> String {
        count == 1 ? "1 unit" : "\(count) units"
    }
}

extension Money {
    /// "$1.25" when every price is the same, else "$1.25–$1.50".
    static func formatPriceRange(minCents: Int, maxCents: Int) -> String {
        guard minCents != maxCents else { return formatCents(minCents) }
        return "\(formatCents(minCents))–\(formatCents(maxCents))"
    }
}
