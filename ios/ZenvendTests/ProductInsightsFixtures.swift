import Foundation

@testable import Zenvend

/// Defaults describe Dr. Pepper as the seed data has it: 36 for $20.79 at
/// Costco, $1.25 in a machine.
enum ProductInsightsFixtures {
    /// 2026-11-28 18:00 UTC.
    static let lastBoughtAt = Date(timeIntervalSince1970: 1_795_888_800)

    static func lastPurchase(
        unitCostCents: Int = 58,
        vendor: String = "Costco",
        purchasedAt: Date = lastBoughtAt
    ) -> RemoteLastPurchase {
        RemoteLastPurchase(
            units: 36, totalCostCents: 2079, unitCostCents: unitCostCents,
            purchasedAt: purchasedAt, vendor: vendor
        )
    }

    static func pricing(
        productId: String = "p-drpepper",
        lastPurchase: RemoteLastPurchase? = lastPurchase()
    ) -> RemoteProductPricing {
        RemoteProductPricing(productId: productId, lastPurchase: lastPurchase)
    }

    static func slot(
        _ slotCode: String,
        priceCents: Int = 125,
        marginFraction: Double? = 0.54,
        isUnderTargetMarkup: Bool = false,
        isShared: Bool = false,
        unitsLeft: Int? = 11
    ) -> RemoteProductSlot {
        RemoteProductSlot(
            slotCode: slotCode, priceCents: priceCents, marginFraction: marginFraction,
            isUnderTargetMarkup: isUnderTargetMarkup, isShared: isShared, unitsLeft: unitsLeft
        )
    }

    static func machine(
        _ machineName: String,
        locationName: String? = "Kisco",
        lastVisitAt: Date? = lastBoughtAt,
        unitsLeft: Int? = 11,
        slots: [RemoteProductSlot] = [slot("A4")]
    ) -> RemoteProductMachine {
        RemoteProductMachine(
            machineId: "m-\(machineName)", machineName: machineName, locationId: "l-1",
            locationName: locationName, lastVisitAt: lastVisitAt, unitsLeft: unitsLeft, slots: slots
        )
    }

    static func detail(
        lastPurchase: RemoteLastPurchase? = lastPurchase(),
        machines: [RemoteProductMachine] = [machine("Kisco Break Room")],
        purchases: [RemoteProductPurchase] = []
    ) -> RemoteProductDetail {
        RemoteProductDetail(
            cost: RemoteProductCost(
                lastPurchase: lastPurchase,
                averageUnitCostCents: lastPurchase == nil ? nil : 59,
                suggestedPriceCents: lastPurchase == nil ? nil : 150
            ),
            machines: machines,
            purchases: purchases
        )
    }
}
