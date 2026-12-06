import Foundation
import SwiftData

/// The last response of a server-computed view, kept so the screen still has
/// something to show without signal. An opaque snapshot rather than a model per
/// field, so a new server field needs no migration. See "Mirror, cache, or
/// live" in `docs/diagrams/phone-sync.md`.
///
/// Written only by `ProductCache`. Like the mirror, it carries no `orgId`: an
/// org change wipes it with everything else.
@Model
final class CachedResponse {
    #Unique<CachedResponse>([\.id])

    /// The cache key, e.g. `productPricing` or `productDetail:<productId>`.
    var id: String

    /// The `Remote*` value, JSON-encoded.
    var payload: Data = Data()

    var fetchedAt: Date = Date.distantPast

    init(id: String, payload: Data, fetchedAt: Date) {
        self.id = id
        self.payload = payload
        self.fetchedAt = fetchedAt
    }
}

extension CachedResponse {
    static let productPricingKey = "productPricing"

    static func productDetailKey(for productId: String) -> String {
        "productDetail:\(productId)"
    }

    static func keyed(_ key: String) -> Predicate<CachedResponse> {
        #Predicate { $0.id == key }
    }
}
