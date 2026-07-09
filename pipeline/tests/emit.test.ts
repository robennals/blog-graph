// pipeline/tests/emit.test.ts
import { describe, it, expect } from "vitest";
import { parseClusterConfig } from "../src/config.js";
import { buildBundle } from "../src/emit.js";
import type { Blog, Post, BlogScore, PostScore, Curation } from "../src/types.js";

describe("config", () => {
  it("applies defaults for missing fields", () => {
    const cfg = parseClusterConfig("name: test\nseeds:\n  - https://a.com\n");
    expect(cfg.innerThreshold).toBe(2);
    expect(cfg.weights).toEqual({ postLink: 1, recommendation: 3 });
    expect(cfg.seeds).toEqual(["https://a.com"]);
  });
});

describe("buildBundle", () => {
  const blogs: Blog[] = [
    { id: "a.com", url: "https://a.com", title: "A", description: "", platform: "substack", subscribeUrl: "", postCount: 1 },
  ];
  const posts: Post[] = [
    { postId: "a.com/p/1", blogId: "a.com", url: "", title: "Hit", publishedAt: "2020-01-01", excerpt: "" },
    { postId: "a.com/p/2", blogId: "a.com", url: "", title: "Pinned", publishedAt: "2021-01-01", excerpt: "" },
    { postId: "a.com/p/3", blogId: "a.com", url: "", title: "Hidden", publishedAt: "2022-01-01", excerpt: "" },
  ];
  const blogScores: BlogScore[] = [{ blogId: "a.com", pagerank: 0.9, coreEndorsements: 0, tier: "core" }];
  const postScores: PostScore[] = [
    { postId: "a.com/p/1", score: 5, inboundBlogs: ["b.com"] },
    { postId: "a.com/p/2", score: 1, inboundBlogs: ["c.com"] },
    { postId: "a.com/p/3", score: 9, inboundBlogs: ["d.com"] },
  ];
  const curation: Curation = { blogs: {}, posts: { "a.com/p/2": { pin: true }, "a.com/p/3": { hide: true } } };

  it("honors pin and hide and orders classics", () => {
    const b = buildBundle({ cluster: "test", generatedAt: "2026-07-08T00:00:00Z", blogs, posts, blogScores, postScores, curation });
    const ids = b.classics.map((p) => p.postId);
    expect(ids[0]).toBe("a.com/p/2");        // pinned first
    expect(ids).toContain("a.com/p/1");
    expect(ids).not.toContain("a.com/p/3");  // hidden
    expect(b.blogs[0].topClassicPostId).toBe("a.com/p/2"); // pinned beats score for top slot
  });
});
