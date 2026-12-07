import Foundation
import SwiftData

/// The last response of a server-computed view, as one opaque row per key so
/// a new server field needs no migration. Wiped with the mirror on an org change.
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

    static func predicate(forKey key: String) -> Predicate<CachedResponse> {
        #Predicate { $0.id == key }
    }

    nonisolated static let encoder = JSONEncoder()
    nonisolated static let decoder = JSONDecoder()

    /// `nil` when the payload no longer fits `Value`, e.g. one an older build wrote.
    func decoded<Value: Decodable>(as type: Value.Type) -> Value? {
        try? Self.decoder.decode(type, from: payload)
    }
}
