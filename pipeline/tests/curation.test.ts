import { describe, it, expect } from "vitest";
import { parseCuration, serializeCuration, mergeCandidates, coreBlogIds, emptyCuration } from "../src/curation.js";

describe("curation", () => {
  it("round-trips through yaml", () => {
    const c = { blogs: { "a.com": { status: "core" as const } }, posts: { "a.com/p/1": { pin: true } } };
    expect(parseCuration(serializeCuration(c))).toEqual(c);
  });

  it("merge adds pending candidates without touching existing verdicts", () => {
    const existing = parseCuration(serializeCuration({
      blogs: { "a.com": { status: "core" }, "z.com": { status: "rejected" } },
      posts: {},
    }));
    const merged = mergeCandidates(existing, ["a.com", "z.com", "new.com"]);
    expect(merged.blogs["a.com"].status).toBe("core");      // untouched
    expect(merged.blogs["z.com"].status).toBe("rejected");  // untouched (not re-suggested)
    expect(merged.blogs["new.com"].status).toBe("pending"); // added
  });

  it("extracts core blog ids", () => {
    const c = parseCuration(serializeCuration({
      blogs: { "a.com": { status: "core" }, "b.com": { status: "pending" } }, posts: {},
    }));
    expect(coreBlogIds(c)).toEqual(new Set(["a.com"]));
  });

  it("empty curation has empty sections", () => {
    expect(emptyCuration()).toEqual({ blogs: {}, posts: {} });
  });
});
