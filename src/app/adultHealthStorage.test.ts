import { describe, expect, it } from "vitest";
import { adultHealthStoragePrefix } from "./adultHealthStorage";

describe("adult family health storage isolation", () => {
  it("creates a stable, separate namespace for each adult", () => {
    expect(adultHealthStoragePrefix("member-one")).toBe("adultHealth:member-one:");
    expect(adultHealthStoragePrefix("member-two")).toBe("adultHealth:member-two:");
    expect(adultHealthStoragePrefix("member-one")).not.toBe(adultHealthStoragePrefix("member-two"));
  });

  it("does not share child or primary adult storage namespaces", () => {
    const prefix = adultHealthStoragePrefix("relative-1");
    expect(prefix).not.toContain("childHealth:");
    expect(prefix).not.toBe("");
    expect(prefix).toBe("adultHealth:relative-1:");
  });

  it("rejects malformed profile identifiers", () => {
    expect(() => adultHealthStoragePrefix("")).toThrow();
    expect(() => adultHealthStoragePrefix("../other")).toThrow();
    expect(() => adultHealthStoragePrefix("id:injected")).toThrow();
  });
});
