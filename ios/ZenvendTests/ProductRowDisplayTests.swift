import XCTest

@testable import Zenvend

/// One Products row: the name and what a unit cost us last time.
final class ProductRowDisplayTests: XCTestCase {
    private typealias F = ProductInsightsFixtures

    // MARK: - Cost

    func testShowsTheLastUnitCost() {
        let row = ProductRowDisplay(pricing: F.pricing(lastPurchase: F.lastPurchase(unitCostCents: 58)))
        XCTAssertEqual(row.costText, "$0.58")
        XCTAssertTrue(row.hasCost)
    }

    /// The last price paid, not the average: what she'd expect to pay again.
    func testTheLastPriceWinsOverTheAverage() {
        let pricing = F.pricing(lastPurchase: F.lastPurchase(unitCostCents: 64))
        XCTAssertEqual(pricing.averageUnitCostCents, 59)
        XCTAssertEqual(ProductRowDisplay(pricing: pricing).costText, "$0.64")
    }

    func testANeverBoughtProductHasNoCostYet() {
        let row = ProductRowDisplay(pricing: F.pricing(lastPurchase: nil))
        XCTAssertEqual(row.costText, "No cost yet")
        XCTAssertFalse(row.hasCost)
    }

    /// The snapshot has no row for a product added since it was taken.
    func testAProductMissingFromThePricingHasNoCostNotZero() {
        let row = ProductRowDisplay(pricing: nil)
        XCTAssertEqual(row.costText, "No cost yet")
        XCTAssertFalse(row.hasCost)
    }

    // MARK: - Formatting

    /// JavaScript's `Math.round`, which the web's `formatPercent` uses: halves
    /// go up.
    func testPercentRoundsHalvesUpLikeTheWeb() {
        XCTAssertEqual(DisplayFormat.percent(0.545), "55%")
        XCTAssertEqual(DisplayFormat.percent(0.5449), "54%")
        XCTAssertEqual(DisplayFormat.percent(-0.165), "-16%")
    }

    func testAPriceRangeCollapsesWhenBothEndsMatch() {
        XCTAssertEqual(Money.formatPriceRange(minCents: 125, maxCents: 125), "$1.25")
        XCTAssertEqual(Money.formatPriceRange(minCents: 125, maxCents: 150), "$1.25–$1.50")
    }

    func testAShortDateCarriesTheYearOnlyWhenItIsNotThisOne() {
        let utc = TimeZone(identifier: "UTC")!
        let now = Date(timeIntervalSince1970: 1_796_500_800)
        XCTAssertEqual(DisplayFormat.shortDate(F.lastBoughtAt, now: now, timeZone: utc), "Nov 28")
        XCTAssertEqual(
            DisplayFormat.shortDate(Date(timeIntervalSince1970: 1_764_352_800), now: now, timeZone: utc),
            "Nov 28, 2025"
        )
    }
}
