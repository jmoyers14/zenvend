import SwiftUI

/// The "As of 2 hours ago" bar under a screen showing saved data. Re-reads the
/// clock every minute, so a screen left open goes stale on its own.
struct FreshnessFooter: View {
    let fetchedAt: Date?
    let state: ProductCacheState

    var body: some View {
        TimelineView(.everyMinute) { timeline in
            if let text = CacheFreshness.footerText(fetchedAt: fetchedAt, state: state, now: timeline.date) {
                Text(text)
                    .font(.footnote)
                    .foregroundStyle(.secondaryText)
                    .multilineTextAlignment(.center)
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 8)
                    .padding(.horizontal, 16)
                    .background(.bar)
            }
        }
    }
}
