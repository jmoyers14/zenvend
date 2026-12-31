/** Mongo's unique-index violation: with an upsert, a concurrent writer saved the row first. */
export const isDuplicateKey = (error: unknown): boolean =>
  typeof error === "object" && error !== null && (error as { code?: unknown }).code === 11000;
