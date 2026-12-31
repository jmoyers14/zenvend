import type { SalesConnection, SalesConnectionInput } from "./types.ts";

export * from "./types.ts";

export interface SalesConnectionRepository {
  create(orgId: string, input: SalesConnectionInput): Promise<SalesConnection>;
  /**
   * Not org-scoped: a delivery's org comes from the login that sent it.
   * Returns disabled logins too, so the caller can refuse them.
   */
  findByUsername(username: string): Promise<SalesConnection | null>;
}
