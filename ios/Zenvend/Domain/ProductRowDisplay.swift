import Foundation

/// One Products row: what a unit cost us the last time we bought it.
nonisolated struct ProductRowDisplay: Equatable, Sendable {
    /// "$0.58", or "No cost yet".
    let costText: String
    let hasCost: Bool

    /// `pricing` is `nil` for a product the snapshot predates.
    init(pricing: RemoteProductPricing?) {
        guard let lastPurchase = pricing?.lastPurchase else {
            costText = "No cost yet"
            hasCost = false
            return
        }
        costText = Money.formatCents(lastPurchase.unitCostCents)
        hasCost = true
    }
}
