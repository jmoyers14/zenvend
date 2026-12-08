import Foundation

/// The two product views the phone caches rather than mirrors. Codable both
/// ways because `CachedResponse` stores them as JSON.

nonisolated struct RemoteLastPurchase: Codable, Equatable, Sendable {
    let units: Int
    let totalCostCents: Int
    /// Display only: total ÷ units, rounded. Never multiply it by a count.
    let unitCostCents: Int
    let purchasedAt: Date
    let vendor: String
}

/// One row of `GET /products/pricing`, cut to what the Products list shows.
nonisolated struct RemoteProductPricing: Codable, Equatable, Sendable {
    let productId: String
    /// `nil` when never bought: no cost yet, never $0.
    let lastPurchase: RemoteLastPurchase?
}

/// `GET /products/{id}/detail` without `product`, which the mirror already has.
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
    /// `nil` when never visited.
    let lastVisitAt: Date?
    /// `nil` when the last visit counted none of its slots: unknown, never 0.
    let unitsLeft: Int?
    let slots: [RemoteProductSlot]
}

nonisolated struct RemoteProductSlot: Codable, Equatable, Sendable {
    let slotCode: String
    let priceCents: Int
    let marginFraction: Double?
    let isUnderTargetMarkup: Bool
    /// Another product shares the slot; `unitsLeft` is still only this one's.
    let isShared: Bool
    let unitsLeft: Int?
}

nonisolated struct RemoteProductPurchase: Codable, Equatable, Sendable {
    let purchaseId: String
    let purchasedAt: Date
    let vendor: String
    let units: Int
    let totalCostCents: Int
    /// `nil` when `units` is 0.
    let unitCostCents: Int?
    let packNames: [String]
}
