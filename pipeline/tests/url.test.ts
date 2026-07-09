import { describe, it, expect } from "vitest";
import { normalizeUrl, blogIdFromUrl, postIdFromUrl, homepageUrl } from "../src/url.js";

describe("url", () => {
  it("normalizes host and strips tracking params + trailing slash", () => {
    expect(normalizeUrl("https://WWW.Astralcodexten.substack.com/p/foo/?utm_source=x#top"))
      .toBe("https://astralcodexten.substack.com/p/foo");
  });
  it("derives blog id from host", () => {
    expect(blogIdFromUrl("https://astralcodexten.substack.com/p/foo")).toBe("astralcodexten.substack.com");
  });
  it("derives post id from host + path", () => {
    expect(postIdFromUrl("https://astralcodexten.substack.com/p/foo?ref=y")).toBe("astralcodexten.substack.com/p/foo");
  });
  it("builds homepage url", () => {
    expect(homepageUrl("https://astralcodexten.substack.com/p/foo")).toBe("https://astralcodexten.substack.com");
  });
});
