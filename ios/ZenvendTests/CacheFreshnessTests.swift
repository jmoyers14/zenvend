import XCTest

@testable import Zenvend

final class CacheFreshnessTests: XCTestCase {
    /// 2026-12-05 20:00 UTC.
    private let now = Date(timeIntervalSince1970: 1_796_500_800)
    private var twoHoursAgo: Date { now.addingTimeInterval(-2 * 3600) }
    private var aMinuteAgo: Date { now.addingTimeInterval(-60) }

    private func text(fetchedAt: Date?, state: ProductCacheState) -> String? {
        CacheFreshness.footerText(fetchedAt: fetchedAt, state: state, now: now)
    }

    // MARK: - A saved copy on screen

    func testAJustFetchedCopyNeedsNoFooter() {
        XCTAssertNil(text(fetchedAt: aMinuteAgo, state: .synced))
        XCTAssertNil(text(fetchedAt: aMinuteAgo, state: .idle))
    }

    func testAnOldCopySaysHowOldItIs_evenAfterThisSessionRefreshedIt_soHoursInTheBackgroundDoNotLookCurrent() {
        XCTAssertEqual(text(fetchedAt: twoHoursAgo, state: .synced), "As of 2 hours ago")
        XCTAssertEqual(text(fetchedAt: twoHoursAgo, state: .idle), "As of 2 hours ago")
    }

    func testAnUpdateInFlightKeepsTheAgeInView() {
        XCTAssertEqual(text(fetchedAt: twoHoursAgo, state: .refreshing), "Updating · as of 2 hours ago")
    }

    func testAFailedUpdateSaysWhyBesideTheAge_howeverRecentTheCopy() {
        XCTAssertEqual(
            text(fetchedAt: aMinuteAgo, state: .failed(.offline)),
            "As of 1 minute ago · couldn't reach the server"
        )
        XCTAssertEqual(
            text(fetchedAt: twoHoursAgo, state: .failed(.signedOut)),
            "As of 2 hours ago · sign in to update"
        )
    }

    // MARK: - Nothing saved

    func testNoCopyWhileLoadingSaysSo() {
        XCTAssertEqual(text(fetchedAt: nil, state: .refreshing), "Loading…")
    }

    func testNoCopyAndNoSignal() {
        XCTAssertEqual(
            text(fetchedAt: nil, state: .failed(.offline)),
            "Nothing saved on this phone yet · couldn't reach the server"
        )
    }

    func testNoCopyBeforeAnyAttemptHasNoFooter() {
        XCTAssertNil(text(fetchedAt: nil, state: .idle))
        XCTAssertNil(text(fetchedAt: nil, state: .notFound))
    }
}
