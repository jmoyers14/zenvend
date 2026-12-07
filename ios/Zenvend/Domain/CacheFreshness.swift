import Foundation

/// The line under a screen showing saved data: present whenever what is on
/// screen may not be current.
nonisolated enum CacheFreshness {
    /// Younger than this, a copy reads as current.
    static let freshFor: TimeInterval = 5 * 60

    static func footerText(fetchedAt: Date?, state: ProductCacheState, now: Date) -> String? {
        guard let fetchedAt else {
            switch state {
            case .refreshing: return "Loading…"
            case .failed(let failure): return "Nothing saved on this phone yet · \(failure.message)"
            case .idle, .synced, .notFound: return nil
            }
        }

        let age = relativeAge(of: fetchedAt, now: now)
        switch state {
        case .refreshing:
            return "Updating · as of \(age)"
        case .failed(let failure):
            return "As of \(age) · \(failure.message)"
        case .idle, .synced, .notFound:
            return now.timeIntervalSince(fetchedAt) < freshFor ? nil : "As of \(age)"
        }
    }

    private static func relativeAge(of date: Date, now: Date) -> String {
        let formatter = RelativeDateTimeFormatter()
        formatter.locale = Locale(identifier: "en_US")
        formatter.dateTimeStyle = .named
        return formatter.localizedString(for: date, relativeTo: now)
    }
}
