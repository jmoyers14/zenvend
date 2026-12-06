import SwiftData
import XCTest

@testable import Zenvend

/// The cache that keeps prices and purchase history on screen in a store with
/// no signal. What matters is what a failure leaves behind: the last good copy,
/// untouched, and a reason to show beside it.
@MainActor
final class ProductCacheTests: XCTestCase {
    private var context: ModelContext!
    private var api: StubZenvendAPI!
    private var cache: ProductCache!

    private let firstFetch = Date(timeIntervalSince1970: 1_796_317_200)

    /// Called per test rather than from `setUpWithError`, which XCTest declares
    /// nonisolated. See `MirrorWriterTests`.
    private func setUpCache(now: Date? = nil) throws {
        context = ModelContext(try ZenvendStore.makeInMemoryContainer())
        api = StubZenvendAPI()
        let fixedNow = now ?? firstFetch
        cache = ProductCache(api: api, context: context, now: { fixedNow })
    }

    private func rows() throws -> [CachedResponse] {
        try context.fetch(FetchDescriptor<CachedResponse>(sortBy: [SortDescriptor(\.id)]))
    }

    private func row(_ key: String) throws -> CachedResponse? {
        try context.fetch(FetchDescriptor(predicate: CachedResponse.keyed(key))).first
    }

    // MARK: - Pricing

    func testRefreshingPricingStoresTheResponseWithItsFetchTime() async throws {
        try setUpCache()
        let pricing = [ProductInsightsFixtures.pricing()]
        api.productPricing = { pricing }

        await cache.refreshPricing()

        let stored = try XCTUnwrap(row(CachedResponse.productPricingKey))
        XCTAssertEqual(stored.fetchedAt, firstFetch)
        XCTAssertEqual(stored.decoded(as: [RemoteProductPricing].self), pricing)
        XCTAssertEqual(cache.state(for: CachedResponse.productPricingKey), .refreshed)
    }

    func testARefetchReplacesTheCopyRatherThanAddingOne() async throws {
        try setUpCache()
        api.productPricing = { [ProductInsightsFixtures.pricing(suggestedPriceCents: 150)] }
        await cache.refreshPricing()

        let newer = [ProductInsightsFixtures.pricing(suggestedPriceCents: 175)]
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
        XCTAssertEqual(stored.fetchedAt, firstFetch)
        XCTAssertEqual(stored.decoded(as: [RemoteProductPricing].self), pricing)
        XCTAssertEqual(
            cache.state(for: CachedResponse.productPricingKey),
            .failed(message: "couldn't reach the server")
        )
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

    /// `.task` and pull-to-refresh can overlap; the second must not double the
    /// request or let the slower one decide the state.
    func testASecondRefreshWhileOneIsInFlightIsIgnored() async throws {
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

        XCTAssertEqual(cache.state(for: "productDetail:p-1"), .refreshed)
        XCTAssertEqual(cache.state(for: "productDetail:p-2"), .failed(message: "couldn't reach the server"))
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

    func testASignedOutPhoneIsToldToSignIn() async throws {
        try setUpCache()
        api.productPricing = { throw ZenvendAPIError(statusCode: 401, message: nil) }

        await cache.refreshPricing()

        XCTAssertEqual(
            cache.state(for: CachedResponse.productPricingKey),
            .failed(message: "sign in to update")
        )
    }

    // MARK: - Reading a copy back

    /// An older build's payload after the shape changed: show nothing rather
    /// than crash, and the next refresh overwrites it.
    func testAPayloadThatNoLongerDecodesReadsAsNoCopy() throws {
        let stale = CachedResponse(
            id: CachedResponse.productPricingKey,
            payload: Data(#"[{"productId":"p-1"}]"#.utf8),
            fetchedAt: firstFetch
        )
        XCTAssertNil(stale.decoded(as: [RemoteProductPricing].self))
    }

    func testDatesSurviveTheRoundTrip() async throws {
        try setUpCache()
        let detail = ProductInsightsFixtures.detail(
            machines: [ProductInsightsFixtures.machine("Kisco Break Room", lastVisitAt: Date(timeIntervalSince1970: 1_796_317_200.25))]
        )
        api.onFetchProductDetail = { _ in detail }

        await cache.refreshDetail(productId: "p-1")

        let decoded = try XCTUnwrap(row("productDetail:p-1")?.decoded(as: RemoteProductDetail.self))
        XCTAssertEqual(decoded.machines.first?.lastVisitAt, Date(timeIntervalSince1970: 1_796_317_200.25))
    }
}
