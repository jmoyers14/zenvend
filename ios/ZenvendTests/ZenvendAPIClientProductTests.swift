import HTTPTypes
import OpenAPIRuntime
import XCTest

@testable import Zenvend

/// The two cached product reads through the generated client: every nullable
/// field arriving as `null` and as a value, and the 404 the cache tells apart
/// from no signal.
@MainActor
final class ZenvendAPIClientProductTests: XCTestCase {
    private let productId = String(repeating: "a", count: 24)

    private func makeClient(status: Int, json: String) -> ZenvendAPIClient {
        ZenvendAPIClient(
            transport: StubTransport { _, _ in
                (HTTPResponse(status: .init(code: status)), HTTPBody(json))
            },
            middlewares: []
        )
    }

    // MARK: - Pricing

    func testPricingMapsEveryField() async throws {
        let client = makeClient(status: 200, json: """
        [{"productId":"p-1",
          "lastPurchase":{"units":36,"totalCostCents":2079,"unitCostCents":58,
                          "purchasedAt":"2026-11-28T18:00:00.000Z","vendor":"Costco"},
          "averageUnitCostCents":59,"suggestedPriceCents":150,
          "priceRange":{"minPriceCents":125,"maxPriceCents":150,"machineCount":2},
          "machinePrices":[{"machineId":"m-1","machineName":"Kisco Break Room","priceCents":125,
                            "slotCodes":["A4","B2"],"marginFraction":0.538,"isUnderTargetMarkup":true}]}]
        """)

        let pricing = try await client.fetchProductPricing()

        XCTAssertEqual(pricing, [
            RemoteProductPricing(
                productId: "p-1",
                lastPurchase: RemoteLastPurchase(
                    units: 36, totalCostCents: 2079, unitCostCents: 58,
                    purchasedAt: Date(timeIntervalSince1970: 1_795_888_800), vendor: "Costco"
                ),
                averageUnitCostCents: 59,
                suggestedPriceCents: 150,
                priceRange: RemotePriceRange(minPriceCents: 125, maxPriceCents: 150, machineCount: 2),
                machinePrices: [
                    RemoteMachinePrice(
                        machineId: "m-1", machineName: "Kisco Break Room", priceCents: 125,
                        slotCodes: ["A4", "B2"], marginFraction: 0.538, isUnderTargetMarkup: true
                    ),
                ]
            ),
        ])
    }

    func testPricingForANeverBoughtProductInNoMachine() async throws {
        let client = makeClient(status: 200, json: """
        [{"productId":"p-1","lastPurchase":null,"averageUnitCostCents":null,
          "suggestedPriceCents":null,"priceRange":null,"machinePrices":[]}]
        """)

        let pricing = try await client.fetchProductPricing()

        XCTAssertEqual(pricing, [
            RemoteProductPricing(
                productId: "p-1", lastPurchase: nil, averageUnitCostCents: nil,
                suggestedPriceCents: nil, priceRange: nil, machinePrices: []
            ),
        ])
    }

    // MARK: - Detail

    private var productJson: String {
        """
        {"id":"\(productId)","name":"Dr. Pepper - 12 oz","barcodes":[],"category":"drinks",
         "taxClass":null,"imageUrl":null,"defaultPriceCents":125,"active":true,
         "tracksExpiration":false,"createdAt":"2026-10-20T08:00:00Z","updatedAt":"2026-10-20T08:00:00Z"}
        """
    }

    func testDetailMapsMachinesSlotsAndPurchases() async throws {
        let client = makeClient(status: 200, json: """
        {"product":\(productJson),
         "cost":{"lastPurchase":{"units":36,"totalCostCents":2079,"unitCostCents":58,
                                 "purchasedAt":"2026-11-28T18:00:00.000Z","vendor":"Costco"},
                 "averageUnitCostCents":59,"suggestedPriceCents":150},
         "machines":[{"machineId":"m-1","machineName":"Kisco Break Room","locationId":"l-1",
                      "locationName":"Kisco","lastVisitAt":"2026-12-03T17:00:00.000Z","unitsLeft":11,
                      "slots":[{"slotCode":"A4","priceCents":125,"marginFraction":0.538,
                                "isUnderTargetMarkup":true,"isShared":true,"unitsLeft":11}]}],
         "purchases":[{"purchaseId":"u-1","purchasedAt":"2026-11-28T18:00:00.000Z","vendor":"Costco",
                       "units":36,"totalCostCents":2079,"unitCostCents":58,"packNames":["Dr Pepper 36pk"]}]}
        """)

        let detail = try await client.fetchProductDetail(productId: productId)

        XCTAssertEqual(detail.cost.lastPurchase?.vendor, "Costco")
        XCTAssertEqual(detail.cost.suggestedPriceCents, 150)
        XCTAssertEqual(detail.machines, [
            RemoteProductMachine(
                machineId: "m-1", machineName: "Kisco Break Room", locationId: "l-1",
                locationName: "Kisco", lastVisitAt: Date(timeIntervalSince1970: 1_796_317_200), unitsLeft: 11,
                slots: [
                    RemoteProductSlot(
                        slotCode: "A4", priceCents: 125, marginFraction: 0.538,
                        isUnderTargetMarkup: true, isShared: true, unitsLeft: 11
                    ),
                ]
            ),
        ])
        XCTAssertEqual(detail.purchases, [
            RemoteProductPurchase(
                purchaseId: "u-1", purchasedAt: Date(timeIntervalSince1970: 1_795_888_800), vendor: "Costco",
                units: 36, totalCostCents: 2079, unitCostCents: 58, packNames: ["Dr Pepper 36pk"]
            ),
        ])
    }

    /// Every null the server documents: no cost, a deleted location, a machine
    /// never visited, a slot not counted, a zero-unit line.
    func testDetailKeepsEveryNullAsUnknown() async throws {
        let client = makeClient(status: 200, json: """
        {"product":\(productJson),
         "cost":{"lastPurchase":null,"averageUnitCostCents":null,"suggestedPriceCents":null},
         "machines":[{"machineId":"m-1","machineName":"Kisco Break Room","locationId":"l-1",
                      "locationName":null,"lastVisitAt":null,"unitsLeft":null,
                      "slots":[{"slotCode":"A4","priceCents":125,"marginFraction":null,
                                "isUnderTargetMarkup":false,"isShared":false,"unitsLeft":null}]}],
         "purchases":[{"purchaseId":"u-1","purchasedAt":"2026-11-28T18:00:00.000Z","vendor":"Costco",
                       "units":0,"totalCostCents":0,"unitCostCents":null,"packNames":[]}]}
        """)

        let detail = try await client.fetchProductDetail(productId: productId)

        XCTAssertEqual(detail.cost, RemoteProductCost(lastPurchase: nil, averageUnitCostCents: nil, suggestedPriceCents: nil))
        let machine = try XCTUnwrap(detail.machines.first)
        XCTAssertNil(machine.locationName)
        XCTAssertNil(machine.lastVisitAt)
        XCTAssertNil(machine.unitsLeft)
        XCTAssertNil(machine.slots.first?.marginFraction)
        XCTAssertNil(machine.slots.first?.unitsLeft)
        XCTAssertNil(detail.purchases.first?.unitCostCents)
    }

    func testAMissingProductIsA404TheCacheCanRecognize() async throws {
        let client = makeClient(status: 404, json: #"{"message":"Product not found","code":"NOT_FOUND"}"#)

        do {
            _ = try await client.fetchProductDetail(productId: productId)
            XCTFail("a 404 must not read as a success")
        } catch {
            XCTAssertEqual((error as? ZenvendAPIError)?.statusCode, 404)
        }
    }
}
