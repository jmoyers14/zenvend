import SwiftData
import SwiftUI

/// One product: the four numbers looked at first, then which machines it is in
/// and every purchase of it. The phone's version of the web's
/// `/products/$productId`.
///
/// Shows the last saved copy of `GET /products/{id}/detail` and refreshes it
/// on open, so a product opened once with signal still answers without it.
struct ProductDetailView: View {
    let product: StoredProduct

    @Query private var detailRows: [CachedResponse]
    @Environment(ProductCache.self) private var cache
    @State private var tab = DetailTab.machines

    private enum DetailTab: Hashable {
        case machines
        case purchases
    }

    init(product: StoredProduct) {
        self.product = product
        _detailRows = Query(filter: CachedResponse.keyed(CachedResponse.productDetailKey(for: product.id)))
    }

    private var key: String { CachedResponse.productDetailKey(for: product.id) }
    private var detailRow: CachedResponse? { detailRows.first }
    private var detail: RemoteProductDetail? { detailRow?.decoded(as: RemoteProductDetail.self) }

    private var footerText: String? {
        CacheFreshness.footerText(fetchedAt: detailRow?.fetchedAt, state: cache.state(for: key), now: Date())
    }

    var body: some View {
        List {
            if let detail {
                content(detail, now: Date())
            } else {
                placeholder
            }
        }
        .lagoonBackground()
        .navigationTitle(product.name)
        .navigationBarTitleDisplayMode(.inline)
        .task { await cache.refreshDetail(productId: product.id) }
        .refreshable { await cache.refreshDetail(productId: product.id) }
        .safeAreaInset(edge: .bottom) {
            if let footerText {
                FreshnessFooter(text: footerText)
            }
        }
    }

    @ViewBuilder
    private func content(_ detail: RemoteProductDetail, now: Date) -> some View {
        let summary = ProductDetailSummary(machines: detail.machines)

        Section {
            SummaryTiles(cost: detail.cost, summary: summary)
                .listRowInsets(EdgeInsets())
                .listRowBackground(Color.clear)
        } header: {
            Text(product.category.capitalized)
                .font(.subheadline)
                .foregroundStyle(.secondaryText)
                .textCase(nil)
        } footer: {
            Text(ProductDetailSummary.costNote(
                cost: detail.cost, unvisitedMachineCount: summary.unvisitedMachineCount, now: now
            ))
            .font(.footnote)
            .foregroundStyle(.secondaryText)
        }

        Section {
            Picker("Section", selection: $tab) {
                Text("Machines · \(detail.machines.count)").tag(DetailTab.machines)
                Text("Purchases · \(detail.purchases.count)").tag(DetailTab.purchases)
            }
            .pickerStyle(.segmented)
            .listRowInsets(EdgeInsets())
            .listRowBackground(Color.clear)
        }

        switch tab {
        case .machines:
            if detail.machines.isEmpty {
                Section {
                    EmptyStateCard(
                        systemImage: "shippingbox",
                        title: "Not in any machine",
                        message: "No active machine's planogram has this product."
                    )
                }
            } else {
                ForEach(detail.machines, id: \.machineId) { machine in
                    MachineCard(display: MachineDisplay(machine: machine), name: machine.machineName, now: now)
                }
            }
        case .purchases:
            Section {
                if detail.purchases.isEmpty {
                    EmptyStateCard(
                        systemImage: "cart",
                        title: "No purchases yet",
                        message: "Purchases that include this product will show here."
                    )
                } else {
                    ForEach(detail.purchases, id: \.purchaseId) { purchase in
                        PurchaseHistoryRow(
                            vendor: purchase.vendor,
                            display: PurchaseDisplay(purchase: purchase, now: now)
                        )
                    }
                }
            }
        }
    }

    /// Nothing saved for this product yet.
    @ViewBuilder
    private var placeholder: some View {
        Section {
            switch cache.state(for: key) {
            case .idle, .refreshing, .refreshed:
                HStack {
                    Spacer()
                    ProgressView()
                    Spacer()
                }
                .padding(.vertical, 24)
            case .notFound:
                EmptyStateCard(
                    systemImage: "questionmark.folder",
                    title: "Product not found",
                    message: "It may have been deleted on the website."
                )
            case .failed:
                VStack(spacing: 12) {
                    EmptyStateCard(
                        systemImage: "wifi.slash",
                        title: "Not saved on this phone yet",
                        message: "Open this product once with signal to keep it for offline."
                    )
                    Button("Try Again") {
                        Task { await cache.refreshDetail(productId: product.id) }
                    }
                    .buttonStyle(.borderedProminent)
                    .padding(.bottom, 16)
                }
            }
        }
    }
}

/// Last paid, average, machine price and units left, two by two.
private struct SummaryTiles: View {
    let cost: RemoteProductCost
    let summary: ProductDetailSummary

    var body: some View {
        Grid(horizontalSpacing: 12, verticalSpacing: 12) {
            GridRow {
                SummaryTile(label: "Last paid", value: cost.lastPurchase.map { Money.formatCents($0.unitCostCents) })
                SummaryTile(label: "Average", value: cost.averageUnitCostCents.map(Money.formatCents))
            }
            GridRow {
                SummaryTile(label: "Machine price", value: summary.priceRangeText)
                SummaryTile(label: "Left in machines", value: summary.unitsLeft.map(String.init))
            }
        }
    }
}

private struct SummaryTile: View {
    let label: String
    /// `nil` shows the unknown dash, never 0.
    let value: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(label)
                .font(.footnote)
                .foregroundStyle(.secondaryText)
            Text(value ?? Money.unknownAmount)
                .font(.title3.weight(.semibold).monospacedDigit())
                .foregroundStyle(.heading)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(14)
        .background(.card, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
    }
}

/// Name and price on top; slots and units left at the last visit under them.
private struct MachineCard: View {
    let display: MachineDisplay
    let name: String
    let now: Date

    var body: some View {
        Section {
            HStack(alignment: .firstTextBaseline) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(name)
                        .font(.headline)
                        .foregroundStyle(.heading)
                    Text(display.locationText)
                        .font(.footnote)
                        .foregroundStyle(.secondaryText)
                }
                Spacer(minLength: 12)
                VStack(alignment: .trailing, spacing: 2) {
                    Text(display.priceText)
                        .font(.body.monospacedDigit())
                        .foregroundStyle(.heading)
                    MarginLabel(text: display.marginText, needsAttention: display.isUnderTargetMarkup)
                        .font(.footnote)
                }
            }
            HStack(alignment: .firstTextBaseline) {
                Text(display.slotsText)
                    .foregroundStyle(.secondaryText)
                Spacer(minLength: 12)
                VStack(alignment: .trailing, spacing: 2) {
                    Text(display.unitsLeftText(now: now))
                        .foregroundStyle(.bodyText)
                    if let breakdown = display.slotBreakdownText {
                        Text(breakdown)
                            .foregroundStyle(.secondaryText)
                    }
                }
                .monospacedDigit()
            }
            .font(.footnote)
        }
    }
}

/// Vendor and unit cost on top; packs, then date · units and the total.
private struct PurchaseHistoryRow: View {
    let vendor: String
    let display: PurchaseDisplay

    var body: some View {
        HStack(alignment: .firstTextBaseline) {
            VStack(alignment: .leading, spacing: 4) {
                Text(vendor)
                    .font(.headline)
                    .foregroundStyle(.heading)
                if let packs = display.packsText {
                    HStack(spacing: 6) {
                        KindBadge(isPack: true)
                        Text(packs)
                            .lineLimit(1)
                    }
                    .font(.footnote)
                    .foregroundStyle(.secondaryText)
                }
                Text(display.dateAndUnitsText)
                    .font(.footnote)
                    .foregroundStyle(.secondaryText)
            }
            Spacer(minLength: 12)
            VStack(alignment: .trailing, spacing: 4) {
                Text(display.unitCostText)
                    .font(.body.monospacedDigit())
                    .foregroundStyle(.heading)
                Text("\(display.totalText) total")
                    .font(.footnote.monospacedDigit())
                    .foregroundStyle(.secondaryText)
            }
        }
        .padding(.vertical, 2)
    }
}

/// "54% margin", with an icon as well as the color when it is under target.
private struct MarginLabel: View {
    let text: String
    let needsAttention: Bool

    var body: some View {
        HStack(spacing: 4) {
            if needsAttention {
                Image(systemName: "exclamationmark.triangle.fill")
                    .foregroundStyle(.warningAccent)
                    .accessibilityLabel("Under target")
            }
            Text(text)
                .monospacedDigit()
                .foregroundStyle(needsAttention ? .warning : .secondaryText)
        }
    }
}
