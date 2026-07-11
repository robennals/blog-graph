import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { extractLinks, resolvePostEdges } from "../src/extract.js";

const html = readFileSync(join(__dirname, "fixtures", "post.html"), "utf8");

describe("extract", () => {
  it("extracts normalized http links only, deduped", () => {
    const links = extractLinks(html);
    expect(links).toContain("https://b.substack.com/p/great-post");
    expect(links).toContain("https://c.substack.com/p/other");
    expect(links).not.toContain("mailto:hi@x.com");
  });

  it("resolves in-cluster cross-blog edges only", () => {
    const known = new Set(["a.substack.com", "b.substack.com", "c.substack.com"]);
    const edges = resolvePostEdges("a.substack.com/p/mine", extractLinks(html), known);
    const dsts = edges.map((e) => e.dst).sort();
    expect(dsts).toEqual(["b.substack.com/p/great-post", "c.substack.com/p/other"]);
    expect(edges.every((e) => e.type === "post-link")).toBe(true);
    // same-blog (a.substack.com/p/self) and off-cluster (random.example.com) excluded
  });
});
