import Foundation

nonisolated enum DisplayFormat {
    /// The web's `formatPercent`, whose `Math.round` rounds halves up.
    static func percent(_ fraction: Double) -> String {
        "\(Int((fraction * 100 + 0.5).rounded(.down)))%"
    }

    static func units(_ count: Int) -> String {
        count == 1 ? "1 unit" : "\(count) units"
    }
}

/// The web's `formatShortDate`: "Nov 28", with the year only when it isn't
/// this one.
nonisolated struct ShortDateFormat: Sendable {
    let now: Date
    let timeZone: TimeZone

    static var current: ShortDateFormat {
        ShortDateFormat(now: Date(), timeZone: .current)
    }

    func format(_ date: Date) -> String {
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
}
