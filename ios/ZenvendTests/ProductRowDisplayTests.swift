import XCTest

@testable import Zenvend

final class ProductRowDisplayTests: XCTestCase {
    private typealias F = ProductInsightsFixtures

    func testShowsTheLastUnitCost() {
        let row = ProductRowDisplay(pricing: F.pricing(lastPurchase: F.lastPurchase(unitCostCents: 58)))
        XCTAssertEqual(row.costText, "$0.58")
        XCTAssertTrue(row.hasCost)
    }

    func testANeverBoughtProductHasNoCostYet_neverZero() {
        let row = ProductRowDisplay(pricing: F.pricing(lastPurchase: nil))
        XCTAssertEqual(row.costText, "No cost yet")
        XCTAssertFalse(row.hasCost)
    }

    func testAProductAddedSinceTheSnapshotHasNoCostYet() {
        let row = ProductRowDisplay(pricing: nil)
        XCTAssertEqual(row.costText, "No cost yet")
        XCTAssertFalse(row.hasCost)
    }
}
