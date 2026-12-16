import type { Pack } from "@zenvend/platform";
import type { PackFlavor, PackRate, ProductSales } from "./PnlService.ts";

const DAYS_PER_PERIOD = 30;

interface RatedFlavor extends PackFlavor {
  boxes: number;
}

/**
 * Boxes or cases per 30 days for every active pack holding a product sold in
 * the window. A variety box is set by its fastest flavor, which decides when
 * the next box is bought. Packs bought recently come first.
 */
export const buildPackRates = ({
  packs,
  products,
  recentlyBoughtPackIds,
}: {
  packs: readonly Pack[];
  products: readonly ProductSales[];
  recentlyBoughtPackIds: ReadonlySet<string>;
}): PackRate[] => {
  const salesById = new Map(products.map((product) => [product.productId, product]));

  return packs
    .filter((pack) => pack.active)
    .filter((pack) =>
      pack.contents.some((content) => (salesById.get(content.productId)?.units ?? 0) > 0),
    )
    .map((pack): PackRate => {
      const flavors = pack.contents
        .flatMap((content): RatedFlavor[] => {
          const sales = salesById.get(content.productId);
          if (!sales || sales.perDay === null || content.units <= 0) {
            return [];
          }
          const unitsPer30Days = sales.perDay * DAYS_PER_PERIOD;
          return [
            {
              productId: sales.productId,
              productName: sales.productName,
              unitsPer30Days,
              boxes: unitsPer30Days / content.units,
            },
          ];
        })
        .sort((a, b) => b.boxes - a.boxes);

      const fastest = flavors[0] ?? null;
      const slowest = flavors.length > 1 ? (flavors.at(-1) ?? null) : null;
      return {
        packId: pack.id,
        packName: pack.name,
        boxesPer30Days: fastest?.boxes ?? null,
        productIds: pack.contents.map((content) => content.productId),
        fastest: fastest && flavorOf(fastest),
        slowest: slowest && flavorOf(slowest),
        isRecentlyBought: recentlyBoughtPackIds.has(pack.id),
      };
    })
    .sort(
      (a, b) =>
        Number(b.isRecentlyBought) - Number(a.isRecentlyBought) ||
        (b.boxesPer30Days ?? -1) - (a.boxesPer30Days ?? -1) ||
        a.packName.localeCompare(b.packName),
    );
};

const flavorOf = ({ productId, productName, unitsPer30Days }: RatedFlavor): PackFlavor => ({
  productId,
  productName,
  unitsPer30Days,
});
