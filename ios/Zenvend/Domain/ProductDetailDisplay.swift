import Foundation

/// The tiles above the Machines and Purchases tabs, as the web's
/// `buildDetailSummary` computes them.
nonisolated struct ProductDetailSummary: Equatable, Sendable {
    /// `nil` when the product is in no machine.
    let priceRangeText: String?
    /// `nil` when no machine's last visit counted the product: unknown, not 0.
    let unitsLeft: Int?
    let unvisitedMachineCount: Int

    init(machines: [RemoteProductMachine]) {
        let prices = machines.flatMap { $0.slots.map(\.priceCents) }
        if let low = prices.min(), let high = prices.max() {
            priceRangeText = Money.formatPriceRange(minCents: low, maxCents: high)
        } else {
            priceRangeText = nil
        }

        let counted = machines.compactMap(\.unitsLeft)
        unitsLeft = counted.isEmpty ? nil : counted.reduce(0, +)
        unvisitedMachineCount = machines.filter { $0.lastVisitAt == nil }.count
    }

    /// The sentence under the tiles.
    func costNote(for cost: RemoteProductCost, dates: ShortDateFormat) -> String {
        var sentences: [String] = []
        if let last = cost.lastPurchase {
            sentences.append("Last bought at \(last.vendor), \(dates.format(last.purchasedAt)): \(last.units) for \(Money.formatCents(last.totalCostCents)).")
        } else {
            sentences.append("No purchases yet.")
        }
        if let suggested = cost.suggestedPriceCents {
            sentences.append("Suggested price \(Money.formatCents(suggested)).")
        }
        switch unvisitedMachineCount {
        case 0: break
        case 1: sentences.append("1 machine has no visit yet.")
        default: sentences.append("\(unvisitedMachineCount) machines have no visit yet.")
        }
        return sentences.joined(separator: " ")
    }
}

/// One machine card. Price and margin are at the cheapest slot, the worst
/// case, as the web's `buildMachineDisplay` has them.
nonisolated struct ProductMachineDisplay: Equatable, Sendable {
    let priceText: String
    /// "54% margin", or "No cost yet".
    let marginText: String
    let isUnderTargetMarkup: Bool
    /// "Slot A4 (shared)", "Slots A4, B2".
    let slotsText: String
    let locationText: String
    /// "A4: 6 · B2: —" when the product is in more than one slot.
    let slotBreakdownText: String?

    private let lastVisitAt: Date?
    private let unitsLeft: Int?

    init(machine: RemoteProductMachine) {
        let prices = machine.slots.map(\.priceCents)
        let cheapest = machine.slots.min { $0.priceCents < $1.priceCents }
        priceText = Money.formatPriceRange(minCents: prices.min() ?? 0, maxCents: prices.max() ?? 0)
        marginText = cheapest?.marginFraction.map { "\(DisplayFormat.percent($0)) margin" } ?? "No cost yet"
        isUnderTargetMarkup = cheapest?.isUnderTargetMarkup ?? false

        let codes = machine.slots.map { $0.isShared ? "\($0.slotCode) (shared)" : $0.slotCode }
        slotsText = "\(codes.count > 1 ? "Slots" : "Slot") \(codes.joined(separator: ", "))"
        locationText = machine.locationName ?? "No location"

        slotBreakdownText = machine.slots.count > 1
            ? machine.slots.map { "\($0.slotCode): \($0.unitsLeft.map(String.init) ?? Money.unknownAmount)" }
                .joined(separator: " · ")
            : nil
        lastVisitAt = machine.lastVisitAt
        unitsLeft = machine.unitsLeft
    }

    /// "11 left after Dec 3", "Not counted on Dec 3", or "No visit yet".
    func unitsLeftText(dates: ShortDateFormat) -> String {
        guard let lastVisitAt else { return "No visit yet" }
        let date = dates.format(lastVisitAt)
        guard let unitsLeft else { return "Not counted on \(date)" }
        return "\(unitsLeft) left after \(date)"
    }
}

/// One row on the Purchases tab.
nonisolated struct ProductPurchaseDisplay: Equatable, Sendable {
    let unitCostText: String
    /// "Nov 28 · 36 units".
    let dateAndUnitsText: String
    let totalText: String
    /// `nil` when bought loose.
    let packsText: String?

    init(purchase: RemoteProductPurchase, dates: ShortDateFormat) {
        unitCostText = purchase.unitCostCents.map(Money.formatCents) ?? Money.unknownAmount
        dateAndUnitsText = "\(dates.format(purchase.purchasedAt)) · \(DisplayFormat.units(purchase.units))"
        totalText = Money.formatCents(purchase.totalCostCents)
        packsText = purchase.packNames.isEmpty ? nil : purchase.packNames.joined(separator: ", ")
    }
}
