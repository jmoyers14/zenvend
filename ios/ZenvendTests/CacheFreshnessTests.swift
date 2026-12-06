import XCTest

@testable import Zenvend

/// The line under a cached screen. It appears whenever what is shown might not
/// be current: a saved copy, an update in flight, or one that failed.
final class CacheFreshnessTests: XCTestCase {
    /// 2026-12-05 20:00 UTC.
    private let now = Date(timeIntervalSince1970: 1_796_500_800)
    private var twoHoursAgo: Date { now.addingTimeInterval(-2 * 3600) }

    private func text(fetchedAt: Date?, state: CacheRefreshState) -> String? {
        CacheFreshness.footerText(fetchedAt: fetchedAt, state: state, now: now)
    }

    func testASavedCopyNotYetRefreshedSaysHowOldItIs() {
        XCTAssertEqual(text(fetchedAt: twoHoursAgo, state: .idle), "As of 2 hours ago")
    }

    func testAnUpdateInFlightKeepsTheAgeInView() {
        XCTAssertEqual(text(fetchedAt: twoHoursAgo, state: .refreshing), "Updating · as of 2 hours ago")
    }

    func testAFailedUpdateSaysWhyBesideTheAge() {
        XCTAssertEqual(
            text(fetchedAt: twoHoursAgo, state: .failed(message: "couldn't reach the server")),
            "As of 2 hours ago · couldn't reach the server"
        )
    }

    func testAFreshCopyNeedsNoFooter() {
        XCTAssertNil(text(fetchedAt: now, state: .refreshed))
    }

    func testNoCopyWhileLoadingSaysSo() {
        XCTAssertEqual(text(fetchedAt: nil, state: .refreshing), "Loading…")
    }

    func testNoCopyAndNoSignal() {
        XCTAssertEqual(
            text(fetchedAt: nil, state: .failed(message: "couldn't reach the server")),
            "Not saved on this phone yet · couldn't reach the server"
        )
    }

    func testNoCopyBeforeAnyAttemptHasNoFooter() {
        XCTAssertNil(text(fetchedAt: nil, state: .idle))
    }
}
