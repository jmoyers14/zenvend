import Foundation

/// Like the web's Products search: every term must appear in the name,
/// category or barcodes.
nonisolated enum ProductSearch {
    /// `category` matches ignoring case; `nil` means all.
    static func filter(
        _ products: [StoredProduct],
        matching query: String,
        inCategory category: String?
    ) -> [StoredProduct] {
        let terms = query.lowercased().split(whereSeparator: \.isWhitespace).map(String.init)
        return listed(products).filter { product in
            if let category, product.category.caseInsensitiveCompare(category) != .orderedSame {
                return false
            }
            return terms.allSatisfy { matches(product, term: $0) }
        }
    }

    /// Distinct ignoring case; the first spelling wins.
    static func categories(of products: [StoredProduct]) -> [String] {
        var byKey: [String: String] = [:]
        for product in listed(products) {
            let category = product.category.trimmed
            guard !category.isEmpty else { continue }
            let key = category.lowercased()
            if byKey[key] == nil { byKey[key] = category }
        }
        return byKey.values.sorted { $0.localizedCaseInsensitiveCompare($1) == .orderedAscending }
    }

    private static func listed(_ products: [StoredProduct]) -> [StoredProduct] {
        products.filter { $0.active && $0.deletedAt == nil }
    }

    /// A typed UPC-A or EAN-13 is already a substring of the stored GTIN-14;
    /// only a UPC-E needs expanding first.
    private static func matches(_ product: StoredProduct, term: String) -> Bool {
        let haystack = "\(product.name) \(product.category) \(product.barcodes.joined(separator: " "))".lowercased()
        if haystack.contains(term) { return true }
        guard let gtin = Gtin.normalize(term) else { return false }
        return product.barcodes.contains(gtin.gtin14)
    }
}
