import { describe, it, expect } from "vitest";
import { normalizeUrl, blogIdFromUrl, postIdFromUrl, homepageUrl, canonicalHost } from "../src/url.js";

describe("url", () => {
  it("normalizeUrl preserves www and strips tracking params + trailing slash + fragment", () => {
    expect(normalizeUrl("https://WWW.Astralcodexten.com/p/foo/?utm_source=x#top"))
      .toBe("https://www.astralcodexten.com/p/foo");
  });
  it("normalizeUrl leaves an apex host untouched", () => {
    expect(normalizeUrl("https://astralcodexten.substack.com/p/foo?ref=y"))
      .toBe("https://astralcodexten.substack.com/p/foo");
  });
  it("canonicalHost strips a leading www", () => {
    expect(canonicalHost("https://www.astralcodexten.com/p/x")).toBe("astralcodexten.com");
    expect(canonicalHost("https://a.substack.com/p/x")).toBe("a.substack.com");
  });
  it("blogIdFromUrl is the canonical (www-stripped) host", () => {
    expect(blogIdFromUrl("https://www.astralcodexten.com/p/x")).toBe("astralcodexten.com");
    expect(blogIdFromUrl("https://a.substack.com/p/foo")).toBe("a.substack.com");
  });
  it("postIdFromUrl uses the canonical host + path", () => {
    expect(postIdFromUrl("https://www.astralcodexten.com/p/x?ref=y")).toBe("astralcodexten.com/p/x");
    expect(postIdFromUrl("https://a.substack.com/p/foo")).toBe("a.substack.com/p/foo");
  });
  it("homepageUrl preserves the fetch host (incl www)", () => {
    expect(homepageUrl("https://www.astralcodexten.com/p/x")).toBe("https://www.astralcodexten.com");
    expect(homepageUrl("https://a.substack.com/p/foo")).toBe("https://a.substack.com");
  });
});
