import Foundation

/// The two server-computed product views the phone caches rather than mirrors:
/// `GET /products/pricing` and `GET /products/{id}/detail`. Codable both ways
/// because the cache stores them as JSON. See "Mirror, cache, or live" in
/// `docs/diagrams/phone-sync.md`.

/// The latest purchase line of one product.
nonisolated struct RemoteLastPurchase: Codable, Equatable, Sendable {
    let units: Int
    let totalCostCents: Int
    /// Display only: total ÷ units, rounded. Never multiply it by a count.
    let unitCostCents: Int
    let purchasedAt: Date
    let vendor: String
}

nonisolated struct RemotePriceRange: Codable, Equatable, Sendable {
    let minPriceCents: Int
    let maxPriceCents: Int
    let machineCount: Int
}

nonisolated struct RemoteMachinePrice: Codable, Equatable, Sendable {
    let machineId: String
    let machineName: String
    let priceCents: Int
    let slotCodes: [String]
    /// Over the last price paid. `nil` with no cost yet.
    let marginFraction: Double?
    let isUnderTargetMarkup: Bool
}

/// One row of `GET /products/pricing`.
nonisolated struct RemoteProductPricing: Codable, Equatable, Sendable {
    let productId: String
    /// `nil` when the product has never been bought: no cost yet, never $0.
    let lastPurchase: RemoteLastPurchase?
    let averageUnitCostCents: Int?
    let suggestedPriceCents: Int?
    /// `nil` when the product is in no machine.
    let priceRange: RemotePriceRange?
    let machinePrices: [RemoteMachinePrice]
}

/// `GET /products/{id}/detail` without its `product`: the mirror already has
/// the name and category, and a cached copy of them would only go stale.
nonisolated struct RemoteProductDetail: Codable, Equatable, Sendable {
    let cost: RemoteProductCost
    let machines: [RemoteProductMachine]
    let purchases: [RemoteProductPurchase]
}

nonisolated struct RemoteProductCost: Codable, Equatable, Sendable {
    let lastPurchase: RemoteLastPurchase?
    let averageUnitCostCents: Int?
    let suggestedPriceCents: Int?
}

nonisolated struct RemoteProductMachine: Codable, Equatable, Sendable {
    let machineId: String
    let machineName: String
    let locationId: String
    /// `nil` when the location has been deleted.
    let locationName: String?
    /// `nil` when the machine has never been visited.
    let lastVisitAt: Date?
    /// Summed over the slots the last visit counted. `nil` when none was, never 0.
    let unitsLeft: Int?
    let slots: [RemoteProductSlot]
}

nonisolated struct RemoteProductSlot: Codable, Equatable, Sendable {
    let slotCode: String
    let priceCents: Int
    let marginFraction: Double?
    let isUnderTargetMarkup: Bool
    /// Another product is in this slot too. `unitsLeft` is still only this one's.
    let isShared: Bool
    let unitsLeft: Int?
}

nonisolated struct RemoteProductPurchase: Codable, Equatable, Sendable {
    let purchaseId: String
    let purchasedAt: Date
    let vendor: String
    /// This product's units, loose and from packs.
    let units: Int
    let totalCostCents: Int
    /// `nil` when `units` is 0.
    let unitCostCents: Int?
    /// Empty when bought loose.
    let packNames: [String]
}
