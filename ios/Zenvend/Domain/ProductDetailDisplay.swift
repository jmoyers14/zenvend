import Foundation

/// The figures above the Machines and Purchases tabs. Ported from the web's
/// `buildDetailSummary`.
nonisolated struct ProductDetailSummary: Equatable, Sendable {
    /// Across every slot of every machine. `nil` when the product is in none.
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

    /// The sentence under the summary: where the last price came from, the
    /// suggested price, and why units left may be short.
    static func costNote(
        cost: RemoteProductCost,
        unvisitedMachineCount: Int,
        now: Date,
        timeZone: TimeZone = .current
    ) -> String {
        var sentences: [String] = []
        if let last = cost.lastPurchase {
            let date = DisplayFormat.shortDate(last.purchasedAt, now: now, timeZone: timeZone)
            sentences.append("Last bought at \(last.vendor), \(date): \(last.units) for \(Money.formatCents(last.totalCostCents)).")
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

/// One machine card on the Machines tab. Price and margin are at the cheapest
/// slot, the worst case, as the web's `buildMachineDisplay` has them.
nonisolated struct MachineDisplay: Equatable, Sendable {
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
    func unitsLeftText(now: Date, timeZone: TimeZone = .current) -> String {
        guard let lastVisitAt else { return "No visit yet" }
        let date = DisplayFormat.shortDate(lastVisitAt, now: now, timeZone: timeZone)
        guard let unitsLeft else { return "Not counted on \(date)" }
        return "\(unitsLeft) left after \(date)"
    }
}

/// One row on the Purchases tab.
nonisolated struct PurchaseDisplay: Equatable, Sendable {
    let unitCostText: String
    /// "Nov 28 · 36 units".
    let dateAndUnitsText: String
    let totalText: String
    /// `nil` when bought loose.
    let packsText: String?

    init(purchase: RemoteProductPurchase, now: Date, timeZone: TimeZone = .current) {
        unitCostText = purchase.unitCostCents.map(Money.formatCents) ?? Money.unknownAmount
        let date = DisplayFormat.shortDate(purchase.purchasedAt, now: now, timeZone: timeZone)
        dateAndUnitsText = "\(date) · \(DisplayFormat.units(purchase.units))"
        totalText = Money.formatCents(purchase.totalCostCents)
        packsText = purchase.packNames.isEmpty ? nil : purchase.packNames.joined(separator: ", ")
    }
}

extension Money {
    /// The web's `UNKNOWN_AMOUNT`: a figure we don't have, never 0.
    static let unknownAmount = "—"
}
