import XCTest

@testable import Zenvend

/// `ScanResolution.resolve` is the resolver's first two arms, relocated
/// on-device: product by any of its barcodes, then pack by barcodes contains, then
/// unknown(gtin14, likelyCase), then invalid.
final class ScanResolutionTests: XCTestCase {
    private func product(id: String, barcodes: [String]) -> StoredProduct {
        StoredProduct(id: id, name: "Coke", barcodes: barcodes, category: "drinks", defaultPriceCents: 175)
    }

    private func pack(id: String, barcodes: [String]) -> StoredPack {
        StoredPack(id: id, name: "Coke case", barcodes: barcodes, contents: [PackContent(productId: "p1", units: 24)])
    }

    func testOwnProductBeatsEverything() {
        let products = [product(id: "p1", barcodes: ["00049000042559"])]
        XCTAssertEqual(
            ScanResolution.resolve("049000042559", products: products, packs: []),
            .product(id: "p1")
        )
    }

    func testProductByAnyOfItsUnitCodes() {
        let products = [product(id: "p1", barcodes: ["00049000006346", "00049000042559"])]
        XCTAssertEqual(
            ScanResolution.resolve("049000042559", products: products, packs: []),
            .product(id: "p1")
        )
        XCTAssertEqual(
            ScanResolution.resolve("049000006346", products: products, packs: []),
            .product(id: "p1")
        )
    }

    func testPackByAnyOfItsCaseCodes() {
        let packs = [pack(id: "k1", barcodes: ["10049000042556"])]
        XCTAssertEqual(
            ScanResolution.resolve("10049000042556", products: [], packs: packs),
            .pack(id: "k1")
        )
    }

    func testProductWinsWhenMirrorSomehowHoldsBoth() {
        let products = [product(id: "p1", barcodes: ["10049000042556"])]
        let packs = [pack(id: "k1", barcodes: ["10049000042556"])]
        XCTAssertEqual(
            ScanResolution.resolve("10049000042556", products: products, packs: packs),
            .product(id: "p1")
        )
    }

    func testUnknownCarriesGtin14AndLikelyCase() {
        guard case .unknown(let gtin14, let likelyCase) =
            ScanResolution.resolve("10049000042556", products: [], packs: [])
        else { return XCTFail("expected .unknown") }
        XCTAssertEqual(gtin14, "10049000042556")
        XCTAssertTrue(likelyCase)
    }

    func testGarbageIsInvalid() {
        XCTAssertEqual(ScanResolution.resolve("hello", products: [], packs: []), .invalid)
    }
}
