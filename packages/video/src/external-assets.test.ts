import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// What did not come out of our code (ADR 0052) has its origin, author, licence and date written
// down, and a licence that lets the videos be sold and monetized for nothing.
const read = (path: string) =>
  JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8")) as Record<string, unknown>;
const assets = read("../external-assets.json") as Record<
  string,
  { author: string; license: string; source: string; added: string }
>;
const fonts = Object.keys(read("../package.json").dependencies as object).filter((name) =>
  name.startsWith("@fontsource"),
);
const ALLOWED = ["OFL-1.1", "Apache-2.0", "CC0-1.0", "MIT"];

describe("external assets", () => {
  it("every type that comes with the project is written down, and nothing else", () => {
    expect(Object.keys(assets).sort()).toEqual([...fonts].sort());
  });

  it.each(Object.entries(assets))("%s says where it comes from and can be used", (name, asset) => {
    expect(asset.author.length).toBeGreaterThan(3);
    expect(asset.source).toMatch(/^https:/);
    expect(asset.added).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(ALLOWED).toContain(asset.license);
    expect(read(`../node_modules/${name}/package.json`).license).toBe(asset.license);
  });
});
