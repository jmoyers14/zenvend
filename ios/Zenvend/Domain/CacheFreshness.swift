import Foundation

/// The line under a cached screen: shown whenever what is on screen may not be
/// current, and never once a refresh has just succeeded.
nonisolated enum CacheFreshness {
    static func footerText(fetchedAt: Date?, state: CacheRefreshState, now: Date) -> String? {
        guard let fetchedAt else {
            switch state {
            case .refreshing: return "Loading…"
            case .failed(let message): return "Not saved on this phone yet · \(message)"
            case .idle, .refreshed, .notFound: return nil
            }
        }

        let age = relativeAge(of: fetchedAt, now: now)
        switch state {
        case .idle: return "As of \(age)"
        case .refreshing: return "Updating · as of \(age)"
        case .failed(let message): return "As of \(age) · \(message)"
        case .refreshed, .notFound: return nil
        }
    }

    /// "2 hours ago", the same wording as the Locations badge.
    private static func relativeAge(of date: Date, now: Date) -> String {
        let formatter = RelativeDateTimeFormatter()
        formatter.locale = Locale(identifier: "en_US")
        formatter.dateTimeStyle = .named
        return formatter.localizedString(for: date, relativeTo: now)
    }
}
