#if DEBUG
import SwiftData
import SwiftUI

/// The Products tab on Xcode's canvas, in each state the field hits: fresh,
/// a saved copy with no signal, and nothing saved with no signal.
@MainActor
private enum ProductPreviewData {
    static let now = Date()
    static func daysAgo(_ days: Double) -> Date { now.addingTimeInterval(-days * 86_400) }

    static let drPepper = StoredProduct(
        id: "p-drpepper", name: "Dr. Pepper - 12 oz", barcodes: ["00078000082401"],
        category: "drinks", defaultPriceCents: 125
    )
    static let doritos = StoredProduct(
        id: "p-doritos", name: "Doritos Nacho Cheese", category: "chips", defaultPriceCents: 150
    )
    static let snickers = StoredProduct(
        id: "p-snickers", name: "Snickers", category: "candy", defaultPriceCents: 150
    )
    static let newGum = StoredProduct(
        id: "p-gum", name: "Trident Spearmint", category: "candy", defaultPriceCents: 0
    )

    static let pricing: [RemoteProductPricing] = [
        RemoteProductPricing(
            productId: drPepper.id,
            lastPurchase: RemoteLastPurchase(units: 36, totalCostCents: 2079, unitCostCents: 58, purchasedAt: daysAgo(7), vendor: "Costco"),
            averageUnitCostCents: 59, suggestedPriceCents: 150,
            priceRange: RemotePriceRange(minPriceCents: 125, maxPriceCents: 150, machineCount: 2),
            machinePrices: [
                RemoteMachinePrice(machineId: "m-1", machineName: "Kisco Break Room", priceCents: 125, slotCodes: ["A4"], marginFraction: 0.538, isUnderTargetMarkup: true),
                RemoteMachinePrice(machineId: "m-2", machineName: "FBM Lobby", priceCents: 150, slotCodes: ["C2"], marginFraction: 0.615, isUnderTargetMarkup: false),
            ]
        ),
        RemoteProductPricing(
            productId: doritos.id,
            lastPurchase: RemoteLastPurchase(units: 30, totalCostCents: 1799, unitCostCents: 60, purchasedAt: daysAgo(20), vendor: "Sam's Club"),
            averageUnitCostCents: 61, suggestedPriceCents: 150,
            priceRange: RemotePriceRange(minPriceCents: 175, maxPriceCents: 175, machineCount: 1),
            machinePrices: [
                RemoteMachinePrice(machineId: "m-1", machineName: "Kisco Break Room", priceCents: 175, slotCodes: ["B1"], marginFraction: 0.657, isUnderTargetMarkup: false),
            ]
        ),
        RemoteProductPricing(
            productId: snickers.id, lastPurchase: nil, averageUnitCostCents: nil, suggestedPriceCents: nil,
            priceRange: RemotePriceRange(minPriceCents: 150, maxPriceCents: 150, machineCount: 1),
            machinePrices: [
                RemoteMachinePrice(machineId: "m-2", machineName: "FBM Lobby", priceCents: 150, slotCodes: ["D3"], marginFraction: nil, isUnderTargetMarkup: false),
            ]
        ),
    ]

    static let drPepperDetail = RemoteProductDetail(
        cost: RemoteProductCost(
            lastPurchase: pricing[0].lastPurchase, averageUnitCostCents: 59, suggestedPriceCents: 150
        ),
        machines: [
            RemoteProductMachine(
                machineId: "m-2", machineName: "FBM Lobby", locationId: "l-2", locationName: "FBM",
                lastVisitAt: nil, unitsLeft: nil,
                slots: [RemoteProductSlot(slotCode: "C2", priceCents: 150, marginFraction: 0.615, isUnderTargetMarkup: false, isShared: false, unitsLeft: nil)]
            ),
            RemoteProductMachine(
                machineId: "m-1", machineName: "Kisco Break Room", locationId: "l-1", locationName: "Kisco",
                lastVisitAt: daysAgo(2), unitsLeft: 11,
                slots: [
                    RemoteProductSlot(slotCode: "A4", priceCents: 125, marginFraction: 0.538, isUnderTargetMarkup: true, isShared: true, unitsLeft: 8),
                    RemoteProductSlot(slotCode: "A6", priceCents: 125, marginFraction: 0.538, isUnderTargetMarkup: true, isShared: false, unitsLeft: 3),
                ]
            ),
        ],
        purchases: [
            RemoteProductPurchase(purchaseId: "u-1", purchasedAt: daysAgo(7), vendor: "Costco", units: 36, totalCostCents: 2079, unitCostCents: 58, packNames: ["Dr Pepper 36pk"]),
            RemoteProductPurchase(purchaseId: "u-2", purchasedAt: daysAgo(40), vendor: "Previous Owner", units: 12, totalCostCents: 768, unitCostCents: 64, packNames: []),
        ]
    )

    static let snickersDetail = RemoteProductDetail(
        cost: RemoteProductCost(lastPurchase: nil, averageUnitCostCents: nil, suggestedPriceCents: nil),
        machines: [],
        purchases: []
    )

    /// `savedAt` puts a saved copy of the pricing and Dr. Pepper's detail in
    /// the store, as if fetched then.
    static func makeContainer(savedAt: Date?) -> ModelContainer {
        let container = try! ZenvendStore.makeInMemoryContainer()
        let context = container.mainContext
        for product in [drPepper, doritos, snickers, newGum] {
            context.insert(product)
        }
        if let savedAt {
            context.insert(CachedResponse(id: CachedResponse.productPricingKey, payload: try! CachedResponse.encoder.encode(pricing), fetchedAt: savedAt))
            context.insert(CachedResponse(id: CachedResponse.productDetailKey(for: drPepper.id), payload: try! CachedResponse.encoder.encode(drPepperDetail), fetchedAt: savedAt))
        }
        return container
    }
}

private struct ProductPreview<Content: View>: View {
    let container: ModelContainer
    let api: PreviewZenvendAPI
    @ViewBuilder let content: () -> Content

    init(savedAt: Date?, isOnline: Bool, @ViewBuilder content: @escaping () -> Content) {
        container = ProductPreviewData.makeContainer(savedAt: savedAt)
        api = isOnline
            ? PreviewZenvendAPI(
                productPricing: ProductPreviewData.pricing,
                productDetails: [
                    ProductPreviewData.drPepper.id: ProductPreviewData.drPepperDetail,
                    ProductPreviewData.snickers.id: ProductPreviewData.snickersDetail,
                ]
            )
            : PreviewZenvendAPI()
        self.content = content
    }

    var body: some View {
        content()
            .environment(ProductCache(api: api, context: container.mainContext))
            .modelContainer(container)
    }
}

#Preview("List · online") {
    ProductPreview(savedAt: nil, isOnline: true) { ProductListView() }
}

#Preview("List · saved, no signal") {
    ProductPreview(savedAt: ProductPreviewData.daysAgo(0.1), isOnline: false) { ProductListView() }
}

#Preview("List · nothing saved, no signal") {
    ProductPreview(savedAt: nil, isOnline: false) { ProductListView() }
}

#Preview("Detail · two machines") {
    ProductPreview(savedAt: nil, isOnline: true) {
        NavigationStack { ProductDetailView(product: ProductPreviewData.drPepper) }
    }
}

#Preview("Detail · no purchases") {
    ProductPreview(savedAt: nil, isOnline: true) {
        NavigationStack { ProductDetailView(product: ProductPreviewData.snickers) }
    }
}

#Preview("Detail · saved, no signal") {
    ProductPreview(savedAt: ProductPreviewData.daysAgo(0.1), isOnline: false) {
        NavigationStack { ProductDetailView(product: ProductPreviewData.drPepper) }
    }
}

#Preview("Detail · nothing saved, no signal") {
    ProductPreview(savedAt: nil, isOnline: false) {
        NavigationStack { ProductDetailView(product: ProductPreviewData.doritos) }
    }
}
#endif
