/** Invented rows in the layout of Seed Live's "Transaction Line Item Export". */
export const EXPORT_HEADER =
  "Device Serial Num,Ref Nbr,Trans Type Code,Masked Card Number,Tran Amount,Item,Line Item Price,Line Item MDB Number,Quantity,Tran Date,Tran Time,Line Item Description,Card Id";

export const MASKED_CARD = "411111******9876";
export const CARD_ID = "7730018842";

const CASH_CELLS = {
  device: "VJ000000001",
  transaction: "23466047620",
  type: "C",
  card: "",
  total: "1.5",
  item: "0143",
  price: "1.5",
  mdb: "143",
  quantity: "1",
  date: "12/30/2026",
  time: "11:33:40",
  description: "0143",
  cardId: "",
};

type ExportCells = typeof CASH_CELLS;

export const exportRow = (over: Partial<ExportCells> = {}): string =>
  Object.values({ ...CASH_CELLS, ...over }).join(",");

/** A card sale's two rows: the item, and the surcharge. */
export const cardSaleRows = (over: Partial<ExportCells> = {}): string[] => {
  const shared = {
    device: "VK000000001",
    transaction: "23466047999",
    type: "R",
    card: MASKED_CARD,
    total: "3.6",
    cardId: CARD_ID,
  };
  return [
    exportRow({ ...shared, item: "0005", price: "3.5", mdb: "5", description: "0005", ...over }),
    exportRow({ ...shared, item: "Two-Tier Pricing", price: "0.1", mdb: "", description: "Two-Tier Pricing", ...over }),
  ];
};

export const exportFile = (...rows: string[]): string => [EXPORT_HEADER, ...rows].join("\r\n");
