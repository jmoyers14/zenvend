import Foundation

/// The single seam between the app and the network.
///
/// Vends `Remote*` rather than the generated OpenAPI types so a stub stays two
/// lines and the bundled fixture remains usable as test input. The generated
/// types live behind `ZenvendAPIClient` and its middleware and nowhere else.
/// See ARCHITECTURE.md.
protocol ZenvendAPI: Sendable {
    /// Unauthenticated: a walled build likely holds an expired session too.
    func fetchClientSupport(build: Int) async throws -> RemoteClientSupport
    func fetchIdentity() async throws -> RemoteIdentity
    func fetchLocations() async throws -> [RemoteLocation]
    func fetchMachines() async throws -> [RemoteMachine]
    func fetchProducts() async throws -> [RemoteProduct]
    func fetchPacks() async throws -> [RemotePack]
    func fetchCurrentPlanograms() async throws -> [RemotePlanogram]
    func fetchLatestVisits() async throws -> [RemoteVisit]
    func fetchProductPricing() async throws -> [RemoteProductPricing]
    /// Throws a `ZenvendAPIError` with status 404 for a product the server no
    /// longer has, so the cache can tell that apart from no signal.
    func fetchProductDetail(productId: String) async throws -> RemoteProductDetail
    func fetchBarcodeCandidate(code: String) async throws -> RemoteCandidate?
    func createProduct(_ draft: RemoteProductDraft) async throws -> RemoteProduct
    func createPack(_ draft: RemotePackDraft) async throws -> RemotePack
    func attachProductBarcode(productId: String, code: String) async throws -> RemoteProduct
    func attachPackBarcode(packId: String, code: String) async throws -> RemotePack
}
