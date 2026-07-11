import { describe, it, expect } from "vitest";
import { buildBlogEdges, rankBlogs, rankPosts } from "../src/rank.js";
import type { Edge, Post } from "../src/types.js";

const blogOfPost = new Map([
  ["a.com/p/1", "a.com"], ["b.com/p/1", "b.com"], ["c.com/p/1", "c.com"],
]);

describe("rank", () => {
  it("lifts post-link edges to weighted blog edges and aggregates", () => {
    const edges: Edge[] = [
      { src: "a.com/p/1", dst: "c.com/p/1", type: "post-link" },
      { src: "b.com/p/1", dst: "c.com/p/1", type: "post-link" },
      { src: "a.com", dst: "b.com", type: "recommendation" },
    ];
    const be = buildBlogEdges(edges, blogOfPost, { postLink: 1, recommendation: 3 });
    expect(be).toContainEqual({ src: "a.com", dst: "c.com", weight: 1 });
    expect(be).toContainEqual({ src: "b.com", dst: "c.com", weight: 1 });
    expect(be).toContainEqual({ src: "a.com", dst: "b.com", weight: 3 });
  });

  it("assigns tiers from core membership and endorsement threshold", () => {
    const be = [
      { src: "a.com", dst: "c.com", weight: 1 },
      { src: "b.com", dst: "c.com", weight: 1 },
      { src: "a.com", dst: "d.com", weight: 1 },
    ];
    const scores = rankBlogs(["a.com", "b.com", "c.com", "d.com"], be, new Set(["a.com", "b.com"]), 2);
    const byId = new Map(scores.map((s) => [s.blogId, s]));
    expect(byId.get("a.com")!.tier).toBe("core");
    expect(byId.get("c.com")!.tier).toBe("inner");      // 2 core endorsements >= 2
    expect(byId.get("d.com")!.tier).toBe("periphery");  // 1 core endorsement < 2
  });

  it("ranks classic posts by inbound cross-blog links weighted by blog pagerank", () => {
    const posts: Post[] = [
      { postId: "c.com/p/1", blogId: "c.com", url: "", title: "Classic", publishedAt: "2020-01-01", excerpt: "" },
      { postId: "a.com/p/1", blogId: "a.com", url: "", title: "Other", publishedAt: "2020-01-01", excerpt: "" },
    ];
    const edges: Edge[] = [
      { src: "a.com/p/1", dst: "c.com/p/1", type: "post-link" },
      { src: "b.com/p/1", dst: "c.com/p/1", type: "post-link" },
    ];
    const pr = new Map([["a.com", 0.5], ["b.com", 0.5]]);
    const scores = rankPosts(posts, edges, pr);
    expect(scores[0].postId).toBe("c.com/p/1");
    expect(scores[0].score).toBeCloseTo(1.0, 5);
    expect(scores[0].inboundBlogs.sort()).toEqual(["a.com", "b.com"]);
  });
});
