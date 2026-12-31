import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

export interface Login {
  username: string;
  password: string;
}

/** The login in a Basic `Authorization` header, or null when there isn't a readable one. */
export function basicLoginFrom(header: string | null): Login | null {
  const [, encoded] = /^Basic +([A-Za-z0-9+/_=-]+)$/i.exec(header ?? "") ?? [];
  if (encoded === undefined) {
    return null;
  }
  const decoded = Buffer.from(encoded, "base64").toString("utf8");
  const colon = decoded.indexOf(":");
  if (colon === -1) {
    return null;
  }
  return { username: decoded.slice(0, colon), password: decoded.slice(colon + 1) };
}

export function buildLogin(): Login {
  return {
    username: `seedlive-${randomBytes(6).toString("hex")}`,
    password: randomBytes(32).toString("base64url"),
  };
}

/** A fast hash is safe only because `buildLogin` makes the passwords; switch to Argon2 if people ever choose them. */
export function hashPassword(password: string): string {
  return createHash("sha256").update(password).digest("hex");
}

/** Compares in constant time. */
export function isPasswordCorrect(password: string, passwordHash: string): boolean {
  return timingSafeEqual(Buffer.from(hashPassword(password), "hex"), Buffer.from(passwordHash, "hex"));
}
