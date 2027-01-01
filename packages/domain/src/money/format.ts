const CENTS_PER_DOLLAR = 100;

/** Render integer cents as "$1.75". */
export const formatCents = (cents: number): string =>
  (cents / CENTS_PER_DOLLAR).toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
  });
