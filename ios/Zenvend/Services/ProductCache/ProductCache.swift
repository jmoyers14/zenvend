import Foundation
import SwiftData

nonisolated enum CacheFailure: Equatable, Sendable {
    case offline
    case signedOut
    case noOrganization
    case localStore

    /// A lowercase clause: the footer appends it after "As of 2 hours ago · ".
    var message: String {
        switch self {
        case .offline: "couldn't reach the server"
        case .signedOut: "sign in to update"
        case .noOrganization: "you're not in an organization"
        case .localStore: "couldn't save to this phone"
        }
    }
}

/// What the last refresh of one cached response did. Status, never rows.
nonisolated enum ProductCacheState: Equatable, Sendable {
    case idle
    case refreshing
    case failed(CacheFailure)
    case synced
    /// The server no longer has the product. Detail only.
    case notFound
}

/// Keeps the last pricing and product-detail responses as `CachedResponse`
/// rows. A failed fetch writes nothing, so the last good copy stays on screen.
@MainActor
@Observable
final class ProductCache {
    private var states: [String: ProductCacheState] = [:]

    private let api: any ZenvendAPI
    private let context: ModelContext
    private let now: () -> Date

    init(api: any ZenvendAPI, context: ModelContext, now: @escaping () -> Date = Date.init) {
        self.api = api
        self.context = context
        self.now = now
    }

    func state(for key: String) -> ProductCacheState {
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
        let orgId = currentOrgId()

        let value: Value
        do {
            value = try await fetch()
        } catch {
            handle(error, key: key)
            return
        }

        // The org changed while the request was out: storing it would bring
        // the previous org's figures back after the wipe.
        guard currentOrgId() == orgId else {
            states[key] = .idle
            return
        }

        do {
            try store(value, key: key)
            states[key] = .synced
        } catch {
            context.rollback()
            states[key] = .failed(.localStore)
        }
    }

    private func handle(_ error: any Error, key: String) {
        switch (error as? ZenvendAPIError)?.statusCode {
        case 404:
            deleteCopy(key: key)
            states[key] = .notFound
        case 401:
            states[key] = .failed(.signedOut)
        case 403:
            states[key] = .failed(.noOrganization)
        default:
            states[key] = .failed(.offline)
        }
    }

    private func currentOrgId() -> String? {
        try? context.fetch(FetchDescriptor<StoreMetadata>()).first?.orgId
    }

    private func copy(key: String) throws -> CachedResponse? {
        try context.fetch(FetchDescriptor(predicate: CachedResponse.predicate(forKey: key))).first
    }

    private func store<Value: Encodable>(_ value: Value, key: String) throws {
        let payload = try CachedResponse.encoder.encode(value)
        let fetchedAt = now()
        if let existing = try copy(key: key) {
            existing.payload = payload
            existing.fetchedAt = fetchedAt
        } else {
            context.insert(CachedResponse(id: key, payload: payload, fetchedAt: fetchedAt))
        }
        try context.save()
    }

    private func deleteCopy(key: String) {
        guard let existing = try? copy(key: key) else { return }
        context.delete(existing)
        do {
            try context.save()
        } catch {
            context.rollback()
            print("[product-cache] couldn't delete \(key): \(error)")
        }
    }
}
