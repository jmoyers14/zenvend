/** A login a sales provider uses to post one org's sales. */
export interface SalesConnection {
  id: string;
  orgId: string;
  provider: "cantaloupe";
  /** Unique across all orgs. */
  username: string;
  /** SHA-256, hex. The password itself is never stored. */
  passwordHash: string;
  /** Null while active. */
  disabledAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export type SalesConnectionInput = Pick<SalesConnection, "provider" | "username" | "passwordHash">;
