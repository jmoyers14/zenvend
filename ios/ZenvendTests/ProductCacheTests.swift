import SwiftData
import XCTest

@testable import Zenvend

@MainActor
final class ProductCacheTests: XCTestCase {
    private var context: ModelContext!
    private var api: StubZenvendAPI!
    private var cache: ProductCache!

    private let fetchedAt = Date(timeIntervalSince1970: 1_796_317_200)

    /// Called per test rather than from `setUpWithError`, which XCTest declares
    /// nonisolated.
    private func setUpCache() throws {
        context = ModelContext(try ZenvendStore.makeInMemoryContainer())
        context.insert(StoreMetadata(orgId: "org-a"))
        try context.save()
        api = StubZenvendAPI()
        let fetchedAt = fetchedAt
        cache = ProductCache(api: api, context: context, now: { fetchedAt })
    }

    private func rows() throws -> [CachedResponse] {
        try context.fetch(FetchDescriptor<CachedResponse>(sortBy: [SortDescriptor(\.id)]))
    }

    private func row(_ key: String) throws -> CachedResponse? {
        try context.fetch(FetchDescriptor(predicate: CachedResponse.predicate(forKey: key))).first
    }

    private func saveCopy(_ key: String, payload: some Encodable) throws {
        context.insert(CachedResponse(id: key, payload: try CachedResponse.encoder.encode(payload), fetchedAt: fetchedAt))
        try context.save()
    }

    // MARK: - Pricing

    func testRefreshingPricingStoresTheResponseWithItsFetchTime() async throws {
        try setUpCache()
        let pricing = [ProductInsightsFixtures.pricing()]
        api.productPricing = { pricing }

        await cache.refreshPricing()

        let stored = try XCTUnwrap(row(CachedResponse.productPricingKey))
        XCTAssertEqual(stored.fetchedAt, fetchedAt)
        XCTAssertEqual(stored.decoded(as: [RemoteProductPricing].self), pricing)
        XCTAssertEqual(cache.state(for: CachedResponse.productPricingKey), .synced)
    }

    func testARefetchReplacesTheCopyRatherThanAddingOne() async throws {
        try setUpCache()
        api.productPricing = { [ProductInsightsFixtures.pricing(lastPurchase: nil)] }
        await cache.refreshPricing()

        let newer = [ProductInsightsFixtures.pricing()]
        api.productPricing = { newer }
        await cache.refreshPricing()

        XCTAssertEqual(try rows().count, 1)
        XCTAssertEqual(try row(CachedResponse.productPricingKey)?.decoded(as: [RemoteProductPricing].self), newer)
    }

    func testAFailedRefreshKeepsTheLastCopyAndSaysWhy() async throws {
        try setUpCache()
        let pricing = [ProductInsightsFixtures.pricing()]
        api.productPricing = { pricing }
        await cache.refreshPricing()

        api.productPricing = { throw URLError(.notConnectedToInternet) }
        await cache.refreshPricing()

        let stored = try XCTUnwrap(row(CachedResponse.productPricingKey))
        XCTAssertEqual(stored.decoded(as: [RemoteProductPricing].self), pricing)
        XCTAssertEqual(cache.state(for: CachedResponse.productPricingKey), .failed(.offline))
    }

    func testAFailedFirstRefreshWritesNothing() async throws {
        try setUpCache()
        api.productPricing = { throw URLError(.timedOut) }

        await cache.refreshPricing()

        XCTAssertEqual(try rows().count, 0)
    }

    func testNothingHasBeenTriedBeforeTheFirstRefresh() throws {
        try setUpCache()
        XCTAssertEqual(cache.state(for: CachedResponse.productPricingKey), .idle)
    }

    func testASecondRefreshWhileOneIsInFlightIsIgnored_soOverlappingTaskAndPullDoNotDoubleTheRequest() async throws {
        try setUpCache()
        api.productPricing = {
            try await Task.sleep(for: .milliseconds(200))
            return []
        }

        let first = Task { await cache.refreshPricing() }
        while cache.state(for: CachedResponse.productPricingKey) != .refreshing {
            await Task.yield()
        }
        await cache.refreshPricing()
        await first.value

        XCTAssertEqual(api.callCount, 1)
    }

    func testAResponseThatLandsAfterAnOrgSwitchIsDiscarded_soTheWipeIsNotUndone() async throws {
        try setUpCache()
        api.productPricing = {
            try await Task.sleep(for: .milliseconds(200))
            return [ProductInsightsFixtures.pricing()]
        }

        let refresh = Task { await cache.refreshPricing() }
        while cache.state(for: CachedResponse.productPricingKey) != .refreshing {
            await Task.yield()
        }
        try context.fetch(FetchDescriptor<StoreMetadata>()).first?.orgId = "org-b"
        try context.save()
        await refresh.value

        XCTAssertEqual(try rows().count, 0)
        XCTAssertEqual(cache.state(for: CachedResponse.productPricingKey), .idle)
    }

    // MARK: - Failures

    func testASignedOutPhoneIsToldToSignIn() async throws {
        try setUpCache()
        api.productPricing = { throw ZenvendAPIError(statusCode: 401, message: nil) }

        await cache.refreshPricing()

        XCTAssertEqual(cache.state(for: CachedResponse.productPricingKey), .failed(.signedOut))
    }

    func testAUserWithNoOrganizationIsToldSo() async throws {
        try setUpCache()
        api.productPricing = { throw ZenvendAPIError(statusCode: 403, message: nil) }

        await cache.refreshPricing()

        XCTAssertEqual(cache.state(for: CachedResponse.productPricingKey), .failed(.noOrganization))
    }

    func testFailureMessagesReadAsAClauseAfterTheAge() {
        XCTAssertEqual(CacheFailure.offline.message, "couldn't reach the server")
        XCTAssertEqual(CacheFailure.signedOut.message, "sign in to update")
        XCTAssertEqual(CacheFailure.noOrganization.message, "you're not in an organization")
        XCTAssertEqual(CacheFailure.localStore.message, "couldn't save to this phone")
    }

    // MARK: - Detail

    func testDetailIsCachedPerProduct() async throws {
        try setUpCache()
        let withMachine = ProductInsightsFixtures.detail()
        let withoutMachine = ProductInsightsFixtures.detail(machines: [])
        api.onFetchProductDetail = { productId in
            productId == "p-1" ? withMachine : withoutMachine
        }

        await cache.refreshDetail(productId: "p-1")
        await cache.refreshDetail(productId: "p-2")

        XCTAssertEqual(try rows().map(\.id), ["productDetail:p-1", "productDetail:p-2"])
        XCTAssertEqual(try row("productDetail:p-1")?.decoded(as: RemoteProductDetail.self), withMachine)
        XCTAssertEqual(try row("productDetail:p-2")?.decoded(as: RemoteProductDetail.self), withoutMachine)
    }

    func testOneProductsFailureDoesNotTouchAnothersState() async throws {
        try setUpCache()
        api.onFetchProductDetail = { productId in
            guard productId == "p-1" else { throw URLError(.notConnectedToInternet) }
            return ProductInsightsFixtures.detail()
        }

        await cache.refreshDetail(productId: "p-1")
        await cache.refreshDetail(productId: "p-2")

        XCTAssertEqual(cache.state(for: "productDetail:p-1"), .synced)
        XCTAssertEqual(cache.state(for: "productDetail:p-2"), .failed(.offline))
    }

    func testAProductTheServerNoLongerHasReadsAsNotFound() async throws {
        try setUpCache()
        api.onFetchProductDetail = { _ in
            throw ZenvendAPIError(statusCode: 404, message: "Product not found")
        }

        await cache.refreshDetail(productId: "p-gone")

        XCTAssertEqual(cache.state(for: "productDetail:p-gone"), .notFound)
        XCTAssertEqual(try rows().count, 0)
    }

    func testAProductTheServerNoLongerHasLosesItsSavedCopy_soItsOldFiguresAreNeverShownAsCurrent() async throws {
        try setUpCache()
        try saveCopy("productDetail:p-gone", payload: ProductInsightsFixtures.detail())
        try saveCopy("productDetail:p-kept", payload: ProductInsightsFixtures.detail())
        api.onFetchProductDetail = { _ in
            throw ZenvendAPIError(statusCode: 404, message: "Product not found")
        }

        await cache.refreshDetail(productId: "p-gone")

        XCTAssertEqual(try rows().map(\.id), ["productDetail:p-kept"])
    }

    // MARK: - Reading a copy back

    func testAPayloadThatNoLongerDecodesReadsAsNoCopy_suchAsOneAnOlderBuildWrote() {
        let stale = CachedResponse(
            id: CachedResponse.productPricingKey,
            payload: Data(#"[{"lastPurchase":7}]"#.utf8),
            fetchedAt: fetchedAt
        )
        XCTAssertNil(stale.decoded(as: [RemoteProductPricing].self))
    }

    func testDatesSurviveTheRoundTrip() async throws {
        try setUpCache()
        let visitedAt = Date(timeIntervalSince1970: 1_796_317_200.25)
        let detail = ProductInsightsFixtures.detail(
            machines: [ProductInsightsFixtures.machine("Kisco Break Room", lastVisitAt: visitedAt)]
        )
        api.onFetchProductDetail = { _ in detail }

        await cache.refreshDetail(productId: "p-1")

        let decoded = try XCTUnwrap(row("productDetail:p-1")?.decoded(as: RemoteProductDetail.self))
        XCTAssertEqual(decoded.machines.first?.lastVisitAt, visitedAt)
    }
}
