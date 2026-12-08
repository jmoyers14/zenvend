import XCTest

@testable import Zenvend

final class DisplayFormatTests: XCTestCase {
    func testPercentRoundsHalvesUp_likeJavaScriptsMathRoundOnTheWeb() {
        XCTAssertEqual(DisplayFormat.percent(0.545), "55%")
        XCTAssertEqual(DisplayFormat.percent(0.5449), "54%")
        XCTAssertEqual(DisplayFormat.percent(-0.165), "-16%")
    }

    func testUnitsAgreeWithTheCount() {
        XCTAssertEqual(DisplayFormat.units(1), "1 unit")
        XCTAssertEqual(DisplayFormat.units(36), "36 units")
    }

    func testAShortDateCarriesTheYearOnlyWhenItIsNotThisOne() {
        let dates = ShortDateFormat(now: Date(timeIntervalSince1970: 1_796_500_800), timeZone: TimeZone(identifier: "UTC")!)
        XCTAssertEqual(dates.format(ProductInsightsFixtures.lastBoughtAt), "Nov 28")
        XCTAssertEqual(dates.format(Date(timeIntervalSince1970: 1_764_352_800)), "Nov 28, 2025")
    }
}
