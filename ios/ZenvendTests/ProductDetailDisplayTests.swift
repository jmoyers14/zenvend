import XCTest

@testable import Zenvend

/// Summary and machine figures follow the web's `productDetail.ts`.
final class ProductDetailDisplayTests: XCTestCase {
    private typealias F = ProductInsightsFixtures

    /// 2026-12-05 20:00 UTC.
    private let dates = ShortDateFormat(now: Date(timeIntervalSince1970: 1_796_500_800), timeZone: TimeZone(identifier: "UTC")!)
    /// 2026-12-03 17:00 UTC.
    private let dec3 = Date(timeIntervalSince1970: 1_796_317_200)

    // MARK: - Summary

    func testThePriceRangeSpansEverySlotOfEveryMachine() {
        let summary = ProductDetailSummary(machines: [
            F.machine("Kisco Break Room", slots: [F.slot("A4", priceCents: 125), F.slot("B2", priceCents: 175)]),
            F.machine("Kisco HQ", slots: [F.slot("C1", priceCents: 150)]),
        ])
        XCTAssertEqual(summary.priceRangeText, "$1.25–$1.75")
    }

    func testNoMachinesMeansNoPriceAndNoUnits() {
        let summary = ProductDetailSummary(machines: [])
        XCTAssertNil(summary.priceRangeText)
        XCTAssertNil(summary.unitsLeft)
        XCTAssertEqual(summary.unvisitedMachineCount, 0)
    }

    func testUnitsLeftAddUpOnlyTheMachinesThatWereCounted() {
        let summary = ProductDetailSummary(machines: [
            F.machine("A", unitsLeft: 12),
            F.machine("B", unitsLeft: nil),
            F.machine("C", unitsLeft: 22),
        ])
        XCTAssertEqual(summary.unitsLeft, 34)
    }

    func testNoCountedMachineMeansUnitsLeftAreUnknown_notZero() {
        let summary = ProductDetailSummary(machines: [F.machine("A", unitsLeft: nil)])
        XCTAssertNil(summary.unitsLeft)
    }

    func testCountsMachinesNeverVisited() {
        let summary = ProductDetailSummary(machines: [
            F.machine("A", lastVisitAt: nil, unitsLeft: nil),
            F.machine("B"),
            F.machine("C", lastVisitAt: nil, unitsLeft: nil),
        ])
        XCTAssertEqual(summary.unvisitedMachineCount, 2)
    }

    // MARK: - The sentence under the summary

    private func summary(unvisitedMachines count: Int) -> ProductDetailSummary {
        ProductDetailSummary(machines: Array(repeating: F.machine("Unvisited", lastVisitAt: nil, unitsLeft: nil), count: count))
    }

    func testTheCostNoteSaysWhereWhenAndForHowMuch() {
        let note = summary(unvisitedMachines: 0).costNote(for: F.detail().cost, dates: dates)
        XCTAssertEqual(note, "Last bought at Costco, Nov 28: 36 for $20.79. Suggested price $1.50.")
    }

    func testTheCostNoteForANeverBoughtProduct() {
        let note = summary(unvisitedMachines: 0).costNote(for: F.detail(lastPurchase: nil).cost, dates: dates)
        XCTAssertEqual(note, "No purchases yet.")
    }

    func testTheCostNoteMentionsMachinesNotYetVisited() {
        let cost = F.detail(lastPurchase: nil).cost
        XCTAssertEqual(
            summary(unvisitedMachines: 1).costNote(for: cost, dates: dates),
            "No purchases yet. 1 machine has no visit yet."
        )
        XCTAssertEqual(
            summary(unvisitedMachines: 2).costNote(for: cost, dates: dates),
            "No purchases yet. 2 machines have no visit yet."
        )
    }

    // MARK: - A machine card

    func testAMachinesPriceAndMarginAreAtItsCheapestSlot() {
        let machine = ProductMachineDisplay(machine: F.machine("Kisco", slots: [
            F.slot("A4", priceCents: 150, marginFraction: 0.61),
            F.slot("B2", priceCents: 125, marginFraction: 0.54, isUnderTargetMarkup: true),
        ]))
        XCTAssertEqual(machine.priceText, "$1.25–$1.50")
        XCTAssertEqual(machine.marginText, "54% margin")
        XCTAssertTrue(machine.isUnderTargetMarkup)
    }

    func testAMachineWithNoCostYetSaysSo() {
        let machine = ProductMachineDisplay(machine: F.machine("Kisco", slots: [F.slot("A4", marginFraction: nil)]))
        XCTAssertEqual(machine.marginText, "No cost yet")
    }

    func testTheSlotLineMarksASharedSlot() {
        XCTAssertEqual(ProductMachineDisplay(machine: F.machine("Kisco", slots: [F.slot("A4", isShared: true)])).slotsText, "Slot A4 (shared)")
        XCTAssertEqual(
            ProductMachineDisplay(machine: F.machine("Kisco", slots: [F.slot("A4"), F.slot("B2", isShared: true)])).slotsText,
            "Slots A4, B2 (shared)"
        )
    }

    func testTheLocationOfADeletedLocationReadsAsNone() {
        XCTAssertEqual(ProductMachineDisplay(machine: F.machine("Kisco", locationName: nil)).locationText, "No location")
    }

    func testUnitsLeftAfterTheLastVisit() {
        let machine = ProductMachineDisplay(machine: F.machine("Kisco", lastVisitAt: dec3, unitsLeft: 11))
        XCTAssertEqual(machine.unitsLeftText(dates: dates), "11 left after Dec 3")
        XCTAssertNil(machine.slotBreakdownText)
    }

    func testAMachineNeverVisited() {
        let machine = ProductMachineDisplay(machine: F.machine("Kisco", lastVisitAt: nil, unitsLeft: nil))
        XCTAssertEqual(machine.unitsLeftText(dates: dates), "No visit yet")
    }

    func testAVisitThatDidNotCountTheProduct() {
        let machine = ProductMachineDisplay(machine: F.machine("Kisco", lastVisitAt: dec3, unitsLeft: nil))
        XCTAssertEqual(machine.unitsLeftText(dates: dates), "Not counted on Dec 3")
    }

    func testSeveralSlotsGetABreakdownWithUnknownsMarked() {
        let machine = ProductMachineDisplay(machine: F.machine("Kisco", lastVisitAt: dec3, unitsLeft: 6, slots: [
            F.slot("A4", unitsLeft: 6),
            F.slot("B2", unitsLeft: nil),
        ]))
        XCTAssertEqual(machine.slotBreakdownText, "A4: 6 · B2: —")
    }

    // MARK: - A purchase row

    func testAPurchaseRowWithPacks() {
        let purchase = RemoteProductPurchase(
            purchaseId: "u-1", purchasedAt: F.lastBoughtAt, vendor: "Costco", units: 36,
            totalCostCents: 2079, unitCostCents: 58, packNames: ["Dr Pepper 36pk"]
        )
        let row = ProductPurchaseDisplay(purchase: purchase, dates: dates)
        XCTAssertEqual(row.unitCostText, "$0.58")
        XCTAssertEqual(row.dateAndUnitsText, "Nov 28 · 36 units")
        XCTAssertEqual(row.totalText, "$20.79")
        XCTAssertEqual(row.packsText, "Dr Pepper 36pk")
    }

    func testAZeroUnitPurchaseHasNoUnitCost() {
        let purchase = RemoteProductPurchase(
            purchaseId: "u-1", purchasedAt: F.lastBoughtAt, vendor: "Costco", units: 1,
            totalCostCents: 0, unitCostCents: nil, packNames: []
        )
        let row = ProductPurchaseDisplay(purchase: purchase, dates: dates)
        XCTAssertEqual(row.unitCostText, "—")
        XCTAssertEqual(row.dateAndUnitsText, "Nov 28 · 1 unit")
        XCTAssertNil(row.packsText)
    }
}
