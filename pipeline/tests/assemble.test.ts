import { describe, it, expect } from "vitest";
import { assemble } from "../src/assemble.js";
import type { Blog, Post } from "../src/types.js";

function post(blogId: string, n: number): Post {
  return { postId: `${blogId}/p/${n}`, blogId, url: `https://${blogId}/p/${n}`, title: `${blogId}-${n}`, publishedAt: "2020-01-01", excerpt: "" };
}
function blog(id: string): Blog {
  return { id, url: `https://${id}`, title: id, description: "", platform: "substack", subscribeUrl: "", postCount: 1 };
}

describe("assemble (integration)", () => {
  const core = new Set(["a.com", "b.com"]);
  const blogs: Blog[] = [blog("a.com"), blog("b.com")];
  const posts: Post[] = [post("a.com", 1), post("b.com", 1)];
  // a1 links to c.com (neighbor via post-link) and b.com (core). b1 links to c.com.
  const bodies = new Map<string, string>([
    ["a.com/p/1", `<a href="https://c.com/p/9">c</a> <a href="https://b.com/p/1">b</a>`],
    ["b.com/p/1", `<a href="https://c.com/p/9">c</a>`],
  ]);
  // a.com recommends d.com (recommendation only)
  const recEdges = [{ srcBlog: "a.com", dstBlog: "d.com", dstUrl: "https://d.com" }];
  const out = assemble({ coreBlogIds: core, blogs, posts, bodies, recEdges }, { postLink: 1, recommendation: 3 }, 2);

  it("C2: post-link-only blog surfaces as a candidate with correct endorsement count", () => {
    const c = out.candidates.find((x) => x.blogId === "c.com");
    expect(c).toBeTruthy();
    expect(c!.coreEndorsements).toBe(2);           // a.com + b.com via post bodies
    expect(c!.url).toBe("https://c.com");
    const d = out.candidates.find((x) => x.blogId === "d.com");
    expect(d!.coreEndorsements).toBe(1);           // recommendation from a.com
  });

  it("C1: neighbors are ranked non-core nodes with inner/periphery tiers", () => {
    const byId = new Map(out.blogScores.map((s) => [s.blogId, s]));
    expect(byId.get("a.com")!.tier).toBe("core");
    expect(byId.get("b.com")!.tier).toBe("core");
    expect(byId.get("c.com")!.tier).toBe("inner");      // 2 core endorsements >= 2
    expect(byId.get("d.com")!.tier).toBe("periphery");  // 1 core endorsement < 2
    expect(byId.get("c.com")!.pagerank).toBeGreaterThan(0);
  });

  it("emits neighbor blog stubs (postCount 0) alongside core blogs", () => {
    expect(out.blogs.map((b) => b.id).sort()).toEqual(["a.com", "b.com", "c.com", "d.com"]);
    const c = out.blogs.find((b) => b.id === "c.com")!;
    expect(c.postCount).toBe(0);
    expect(c.url).toBe("https://c.com");
  });

  it("classic-post scoring counts inbound core->core post links", () => {
    const byId = new Map(out.postScores.map((s) => [s.postId, s]));
    expect(byId.get("b.com/p/1")!.score).toBeGreaterThan(0);
    expect(byId.get("b.com/p/1")!.inboundBlogs).toContain("a.com");
  });
});
