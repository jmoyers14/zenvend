#if DEBUG
import Foundation

/// The network for Xcode's canvas. Every call fails the way a phone with no
/// signal does, except the product reads it is given answers for, so a
/// preview never reaches for Clerk.
struct PreviewZenvendAPI: ZenvendAPI {
    var productPricing: [RemoteProductPricing]?
    var productDetails: [String: RemoteProductDetail] = [:]

    private var offline: URLError { URLError(.notConnectedToInternet) }

    func fetchClientSupport(build: Int) async throws -> RemoteClientSupport { throw offline }
    func fetchIdentity() async throws -> RemoteIdentity { throw offline }
    func fetchLocations() async throws -> [RemoteLocation] { throw offline }
    func fetchMachines() async throws -> [RemoteMachine] { throw offline }
    func fetchProducts() async throws -> [RemoteProduct] { throw offline }
    func fetchPacks() async throws -> [RemotePack] { throw offline }
    func fetchCurrentPlanograms() async throws -> [RemotePlanogram] { throw offline }
    func fetchLatestVisits() async throws -> [RemoteVisit] { throw offline }

    func fetchProductPricing() async throws -> [RemoteProductPricing] {
        guard let productPricing else { throw offline }
        return productPricing
    }

    func fetchProductDetail(productId: String) async throws -> RemoteProductDetail {
        guard let detail = productDetails[productId] else { throw offline }
        return detail
    }

    func fetchBarcodeCandidate(code: String) async throws -> RemoteCandidate? { throw offline }
    func createProduct(_ draft: RemoteProductDraft) async throws -> RemoteProduct { throw offline }
    func createPack(_ draft: RemotePackDraft) async throws -> RemotePack { throw offline }
    func attachProductBarcode(productId: String, code: String) async throws -> RemoteProduct { throw offline }
    func attachPackBarcode(packId: String, code: String) async throws -> RemotePack { throw offline }
}
#endif
