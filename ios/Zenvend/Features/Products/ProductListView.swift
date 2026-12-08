import SwiftData
import SwiftUI

/// Names, categories and barcodes come from the mirror, so the list works
/// offline; the cost comes from the cached pricing snapshot.
struct ProductListView: View {
    @Query(sort: [SortDescriptor(\StoredProduct.name, comparator: .localizedStandard)])
    private var products: [StoredProduct]

    @Query(filter: CachedResponse.predicate(forKey: CachedResponse.productPricingKey))
    private var pricingRows: [CachedResponse]

    @Environment(ProductCache.self) private var cache
    @Environment(\.scenePhase) private var scenePhase

    @State private var query = ""
    @State private var category: String?
    /// Decoded once per fetch rather than on every keystroke of a search.
    @State private var pricingByProductId: [String: RemoteProductPricing]?

    private var pricingRow: CachedResponse? { pricingRows.first }

    var body: some View {
        NavigationStack {
            let matches = ProductSearch.filter(products, matching: query, inCategory: category)

            List {
                ForEach(matches) { product in
                    NavigationLink(value: product) {
                        ProductRow(product: product, pricingByProductId: pricingByProductId)
                    }
                }
            }
            .overlay {
                if matches.isEmpty {
                    emptyState
                }
            }
            .navigationDestination(for: StoredProduct.self) { product in
                ProductDetailView(product: product)
            }
            .searchable(text: $query, prompt: "Name, category or barcode")
            .safeAreaInset(edge: .top, spacing: 0) {
                CategoryChips(categories: ProductSearch.categories(of: products), selection: $category)
            }
            .lagoonBackground()
            .navigationTitle("Products")
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    NavigationLink(destination: AccountView()) {
                        Image(systemName: "person.crop.circle")
                    }
                    .accessibilityLabel("Account")
                }
            }
            .task { await cache.refreshPricing() }
            .refreshable { await cache.refreshPricing() }
            .onChange(of: scenePhase) { _, phase in
                guard phase == .active else { return }
                Task { await cache.refreshPricing() }
            }
            .onChange(of: pricingRow?.fetchedAt, initial: true) {
                pricingByProductId = pricingRow?
                    .decoded(as: [RemoteProductPricing].self)
                    .map { Dictionary($0.map { ($0.productId, $0) }) { first, _ in first } }
            }
            .safeAreaInset(edge: .bottom, spacing: 0) {
                FreshnessFooter(
                    fetchedAt: pricingRow?.fetchedAt,
                    state: cache.state(for: CachedResponse.productPricingKey)
                )
            }
        }
    }

    @ViewBuilder
    private var emptyState: some View {
        if products.isEmpty {
            ContentUnavailableView(
                "No products",
                systemImage: "shippingbox",
                description: Text("This organization has no products yet.")
            )
        } else if query.trimmed.isEmpty {
            ContentUnavailableView(
                "No products in \(category ?? "this category")",
                systemImage: "line.3.horizontal.decrease.circle"
            )
        } else {
            ContentUnavailableView.search(text: query)
        }
    }
}

private struct ProductRow: View {
    let product: StoredProduct
    /// `nil` until a pricing snapshot exists on this phone.
    let pricingByProductId: [String: RemoteProductPricing]?

    var body: some View {
        HStack(alignment: .firstTextBaseline) {
            Text(product.name)
                .foregroundStyle(.heading)
            Spacer(minLength: 12)
            if let pricingByProductId {
                let display = ProductRowDisplay(pricing: pricingByProductId[product.id])
                Text(display.costText)
                    .font(display.hasCost ? .body.monospacedDigit() : .footnote)
                    .foregroundStyle(display.hasCost ? .heading : .secondaryText)
            }
        }
        .padding(.vertical, 2)
    }
}

/// Tapping the selected chip again clears it.
private struct CategoryChips: View {
    let categories: [String]
    @Binding var selection: String?

    var body: some View {
        if categories.count > 1 {
            ScrollView(.horizontal) {
                HStack(spacing: 8) {
                    chip("All", isSelected: selection == nil) { selection = nil }
                    ForEach(categories, id: \.self) { category in
                        let isSelected = selection?.caseInsensitiveCompare(category) == .orderedSame
                        chip(category.capitalized, isSelected: isSelected) {
                            selection = isSelected ? nil : category
                        }
                    }
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 8)
            }
            .scrollIndicators(.hidden)
            .background(.appBackground)
        }
    }

    private func chip(_ title: String, isSelected: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(title)
                .font(.subheadline.weight(.semibold))
                .padding(.horizontal, 14)
                .padding(.vertical, 6)
                .foregroundStyle(isSelected ? .linkText : .bodyText)
                .background(isSelected ? .actionSoft : .card, in: Capsule())
                .overlay(Capsule().strokeBorder(isSelected ? .focus : .line))
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }
}
