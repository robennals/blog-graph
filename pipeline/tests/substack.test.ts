import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArchive, parseRecommendations, archiveApiUrl, recommendationsPageUrl } from "../src/substack.js";

const fx = (n: string) => readFileSync(join(__dirname, "fixtures", n), "utf8");

describe("substack parsers", () => {
  it("parses archive json into normalized entries", () => {
    const entries = parseArchive(fx("archive.json"));
    expect(entries).toHaveLength(2);
    expect(entries[0]).toEqual({
      url: "https://a.substack.com/p/one",
      title: "Post One",
      publishedAt: "2021-03-04T12:00:00Z",
      excerpt: "First excerpt",
    });
  });

  it("parses recommendation links to normalized homepages", () => {
    const recs = parseRecommendations(fx("recommendations.html"));
    expect(recs).toContain("https://b.substack.com");
    expect(recs).toContain("https://www.c.substack.com");
    expect(recs).toHaveLength(2);
  });

  it("builds archive api and recommendations urls", () => {
    expect(archiveApiUrl("https://a.substack.com", 0)).toBe(
      "https://a.substack.com/api/v1/archive?sort=new&offset=0&limit=50");
    expect(recommendationsPageUrl("https://a.substack.com")).toBe(
      "https://a.substack.com/recommendations");
  });
});
