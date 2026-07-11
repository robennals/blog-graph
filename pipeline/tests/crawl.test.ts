import { describe, it, expect } from "vitest";
import { blogFromArchive } from "../src/crawl.js";
import type { ArchiveEntry } from "../src/substack.js";

describe("blogFromArchive", () => {
  it("builds a blog and posts from archive entries", () => {
    const entries: ArchiveEntry[] = [
      { url: "https://a.substack.com/p/one", title: "One", publishedAt: "2021-01-01T00:00:00Z", excerpt: "e1" },
      { url: "https://a.substack.com/p/two", title: "Two", publishedAt: "2022-01-01T00:00:00Z", excerpt: "e2" },
    ];
    const { blog, posts } = blogFromArchive("https://a.substack.com", entries);
    expect(blog.id).toBe("a.substack.com");
    expect(blog.platform).toBe("substack");
    expect(blog.postCount).toBe(2);
    expect(posts.map((p) => p.postId)).toEqual(["a.substack.com/p/one", "a.substack.com/p/two"]);
    expect(posts[0].blogId).toBe("a.substack.com");
  });
});
