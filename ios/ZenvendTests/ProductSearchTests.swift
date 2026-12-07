import XCTest

@testable import Zenvend

/// Finding a product on the Products tab: by name, category or barcode, as the
/// web's Products search does, plus a category filter.
final class ProductSearchTests: XCTestCase {
    private func product(
        _ name: String,
        category: String = "drinks",
        barcodes: [String] = [],
        active: Bool = true,
        deletedAt: Date? = nil
    ) -> StoredProduct {
        StoredProduct(
            id: "p-\(name)", name: name, barcodes: barcodes, category: category,
            defaultPriceCents: 0, active: active, deletedAt: deletedAt
        )
    }

    private lazy var catalog = [
        product("Coke Zero 12oz", barcodes: ["00049000042566"]),
        product("Diet Coke 12oz"),
        product("Doritos Nacho Cheese", category: "chips", barcodes: ["00028400090858"]),
        product("Snickers", category: "Candy", barcodes: ["00012345000065"]),
    ]

    private func names(_ query: String, category: String? = nil) -> [String] {
        ProductSearch.filter(catalog, matching: query, inCategory: category).map(\.name)
    }

    // MARK: - Search

    func testAnEmptyQueryKeepsEveryProductInOrder() {
        XCTAssertEqual(names(""), ["Coke Zero 12oz", "Diet Coke 12oz", "Doritos Nacho Cheese", "Snickers"])
        XCTAssertEqual(names("   "), names(""))
    }

    func testEveryTermMustMatchSoMoreWordsNarrow() {
        XCTAssertEqual(names("coke"), ["Coke Zero 12oz", "Diet Coke 12oz"])
        XCTAssertEqual(names("coke diet"), ["Diet Coke 12oz"])
    }

    func testMatchesTheCategory() {
        XCTAssertEqual(names("chips"), ["Doritos Nacho Cheese"])
    }

    func testMatchesPartOfABarcode() {
        XCTAssertEqual(names("90858"), ["Doritos Nacho Cheese"])
    }

    /// The UPC-A printed under the bars is the stored GTIN-14 without its
    /// leading zeros.
    func testMatchesAFullUpcA() {
        XCTAssertEqual(names("028400090858"), ["Doritos Nacho Cheese"])
    }

    /// UPC-E is the 8-digit short form on small packs; it only matches once
    /// expanded. 01234565 expands to 012345000065.
    func testMatchesAUpcEByItsExpandedForm() {
        XCTAssertEqual(names("01234565"), ["Snickers"])
    }

    // MARK: - Category

    func testTheCategoryFilterKeepsOnlyThatCategory() {
        XCTAssertEqual(names("", category: "drinks"), ["Coke Zero 12oz", "Diet Coke 12oz"])
    }

    func testTheCategoryFilterIgnoresCase() {
        XCTAssertEqual(names("", category: "candy"), ["Snickers"])
    }

    func testSearchAndCategoryCombine() {
        XCTAssertEqual(names("zero", category: "drinks"), ["Coke Zero 12oz"])
        XCTAssertEqual(names("zero", category: "chips"), [])
    }

    func testCategoriesAreDistinctAndSortedIgnoringCase() {
        let categories = ProductSearch.categories(of: catalog + [product("Pepsi", category: "Drinks")])
        XCTAssertEqual(categories, ["Candy", "chips", "drinks"])
    }

    func testABlankCategoryIsNotOffered() {
        XCTAssertEqual(ProductSearch.categories(of: [product("Mystery", category: " ")]), [])
    }

    // MARK: - What is listed

    func testRetiredAndDeletedProductsAreNotListed() {
        let listed = ProductSearch.filter(
            [product("Old"), product("Retired", active: false), product("Gone", deletedAt: Date())],
            matching: "",
            inCategory: nil
        )
        XCTAssertEqual(listed.map(\.name), ["Old"])
    }

    func testARetiredProductsCategoryIsNotOffered() {
        XCTAssertEqual(ProductSearch.categories(of: [product("Retired", category: "gum", active: false)]), [])
    }
}
