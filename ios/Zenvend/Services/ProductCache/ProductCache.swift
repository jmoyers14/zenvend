import Foundation
import SwiftData

/// What the last refresh of one cached response did. Status, never rows.
///
/// A `failed` message is a lowercase clause: the footer appends it after
/// "As of 2 hours ago · ".
nonisolated enum CacheRefreshState: Equatable, Sendable {
    case idle
    case refreshing
    case refreshed
    case failed(message: String)
    /// The server no longer has the product. Detail only.
    case notFound
}

/// Keeps the last pricing and product-detail responses so the Products tab
/// still answers in a store with no signal.
///
/// Writes `CachedResponse` rows and reports status per key; views `@Query`
/// the rows. A failed fetch writes nothing, so the last good copy stays on
/// screen. Separate from `MirrorRefresher` so a pricing failure can never fail
/// the mirror.
@MainActor
@Observable
final class ProductCache {
    private var states: [String: CacheRefreshState] = [:]

    private let api: any ZenvendAPI
    private let context: ModelContext
    private let now: () -> Date

    init(api: any ZenvendAPI, context: ModelContext, now: @escaping () -> Date = Date.init) {
        self.api = api
        self.context = context
        self.now = now
    }

    func state(for key: String) -> CacheRefreshState {
        states[key] ?? .idle
    }

    func refreshPricing() async {
        let api = api
        await refresh(key: CachedResponse.productPricingKey) {
            try await api.fetchProductPricing()
        }
    }

    func refreshDetail(productId: String) async {
        let api = api
        await refresh(key: CachedResponse.productDetailKey(for: productId)) {
            try await api.fetchProductDetail(productId: productId)
        }
    }

    private func refresh<Value: Encodable & Sendable>(
        key: String,
        fetch: @Sendable () async throws -> Value
    ) async {
        guard state(for: key) != .refreshing else { return }
        states[key] = .refreshing

        let value: Value
        do {
            value = try await fetch()
        } catch {
            states[key] = Self.state(after: error)
            return
        }

        do {
            try store(value, key: key)
            states[key] = .refreshed
        } catch {
            context.rollback()
            states[key] = .failed(message: "couldn't save to the local store")
        }
    }

    private func store<Value: Encodable>(_ value: Value, key: String) throws {
        let payload = try CachedResponse.encoder.encode(value)
        let fetchedAt = now()
        let existing = try context.fetch(FetchDescriptor(predicate: CachedResponse.keyed(key))).first
        if let existing {
            existing.payload = payload
            existing.fetchedAt = fetchedAt
        } else {
            context.insert(CachedResponse(id: key, payload: payload, fetchedAt: fetchedAt))
        }
        try context.save()
    }

    private static func state(after error: any Error) -> CacheRefreshState {
        switch (error as? ZenvendAPIError)?.statusCode {
        case 404: .notFound
        case 401: .failed(message: "sign in to update")
        case 403: .failed(message: "you're not in an organization")
        default: .failed(message: "couldn't reach the server")
        }
    }
}

extension CachedResponse {
    /// One pair for writing and reading, so the date strategy can't disagree.
    nonisolated static let encoder = JSONEncoder()
    nonisolated static let decoder = JSONDecoder()

    /// `nil` when the payload no longer fits `Value`, such as one written by an
    /// older build. The next refresh overwrites it.
    func decoded<Value: Decodable>(as type: Value.Type) -> Value? {
        try? Self.decoder.decode(type, from: payload)
    }
}
