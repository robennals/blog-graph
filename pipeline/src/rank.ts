import type { Edge, Post, BlogScore, PostScore } from "./types.js";
import { pagerank } from "./pagerank.js";

export function buildBlogEdges(
  edges: Edge[],
  blogOfPost: Map<string, string>,
  weights: { postLink: number; recommendation: number },
): Array<{ src: string; dst: string; weight: number }> {
  const agg = new Map<string, { src: string; dst: string; weight: number }>();
  const add = (src: string, dst: string, weight: number) => {
    if (src === dst) return;
    const key = `${src}→${dst}`;
    const cur = agg.get(key);
    if (cur) cur.weight += weight;
    else agg.set(key, { src, dst, weight });
  };
  for (const e of edges) {
    if (e.type === "recommendation") {
      add(e.src, e.dst, weights.recommendation);
    } else {
      const src = blogOfPost.get(e.src);
      const dst = blogOfPost.get(e.dst);
      if (src && dst) add(src, dst, weights.postLink);
    }
  }
  return [...agg.values()];
}

export function rankBlogs(
  blogIds: string[],
  blogEdges: Array<{ src: string; dst: string; weight: number }>,
  core: Set<string>,
  innerThreshold: number,
): BlogScore[] {
  const pr = pagerank(blogIds, blogEdges);
  const endorsers = new Map<string, Set<string>>();
  for (const { src, dst } of blogEdges) {
    if (!core.has(src) || core.has(dst)) continue;
    if (!endorsers.has(dst)) endorsers.set(dst, new Set());
    endorsers.get(dst)!.add(src);
  }
  return blogIds
    .map((blogId): BlogScore => {
      const coreEndorsements = endorsers.get(blogId)?.size ?? 0;
      const tier = core.has(blogId)
        ? "core"
        : coreEndorsements >= innerThreshold
          ? "inner"
          : "periphery";
      return { blogId, pagerank: pr.get(blogId) ?? 0, coreEndorsements, tier };
    })
    .sort((a, b) => b.pagerank - a.pagerank || a.blogId.localeCompare(b.blogId));
}

export function rankPosts(
  posts: Post[],
  edges: Edge[],
  blogPagerank: Map<string, number>,
): PostScore[] {
  const blogOfPost = new Map(posts.map((p) => [p.postId, p.blogId]));
  const extractBlogId = (postId: string): string => {
    const idx = postId.indexOf("/p/");
    return idx >= 0 ? postId.substring(0, idx) : postId;
  };
  const acc = new Map<string, { score: number; blogs: Set<string> }>();
  for (const e of edges) {
    if (e.type !== "post-link") continue;
    const srcBlog = blogOfPost.get(e.src) ?? extractBlogId(e.src);
    const dstBlog = blogOfPost.get(e.dst) ?? extractBlogId(e.dst);
    if (!srcBlog || !dstBlog || srcBlog === dstBlog) continue;
    if (!acc.has(e.dst)) acc.set(e.dst, { score: 0, blogs: new Set() });
    const entry = acc.get(e.dst)!;
    entry.score += blogPagerank.get(srcBlog) ?? 0;
    entry.blogs.add(srcBlog);
  }
  return posts
    .map((p): PostScore => {
      const entry = acc.get(p.postId);
      return {
        postId: p.postId,
        score: entry?.score ?? 0,
        inboundBlogs: entry ? [...entry.blogs] : [],
      };
    })
    .sort((a, b) => b.score - a.score || a.postId.localeCompare(b.postId));
}
