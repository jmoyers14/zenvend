import { describe, expect, it } from "bun:test";
import { basicLoginFrom, buildLogin, hashPassword, isPasswordCorrect } from "./login.ts";

const header = (login: string, scheme = "Basic"): string => `${scheme} ${Buffer.from(login).toString("base64")}`;

describe("basicLoginFrom", () => {
  it("reads the username and password, colons in the password included", () => {
    expect(basicLoginFrom(header("user:pa:ss"))).toEqual({ username: "user", password: "pa:ss" });
    expect(basicLoginFrom(header("user:pass", "basic"))).toEqual({ username: "user", password: "pass" });
  });

  it.each([null, "", "Basic", header("no-colon"), "Bearer abc", "Basic !!!"])("reads no login from %p", (value) => {
    expect(basicLoginFrom(value)).toBeNull();
  });
});

describe("buildLogin", () => {
  it("makes a new username and a 32-byte password each time", () => {
    const first = buildLogin();
    const second = buildLogin();

    expect(Buffer.from(first.password, "base64url")).toHaveLength(32);
    expect(first.username).not.toBe(second.username);
    expect(first.password).not.toBe(second.password);
    expect(basicLoginFrom(header(`${first.username}:${first.password}`))).toEqual(first);
  });
});

describe("isPasswordCorrect", () => {
  it("accepts only the password that was hashed", () => {
    const hash = hashPassword("right");

    expect(hash).toBe("27042f4e6eca7d0b2a7ee4026df2ecfa51d3339e6d122aa099118ecd8563bad9");
    expect(isPasswordCorrect("right", hash)).toBe(true);
    expect(isPasswordCorrect("wrong", hash)).toBe(false);
    expect(isPasswordCorrect("", hash)).toBe(false);
  });
});
