import type { Blog, Post, Edge, BlogScore, PostScore } from "./types.js";
import { blogIdFromUrl, homepageUrl } from "./url.js";
import { extractLinks, resolvePostEdges } from "./extract.js";
import { rankBlogs, rankPosts } from "./rank.js";
import { scoreCandidates } from "./frontier.js";

export interface RecEdge { srcBlog: string; dstBlog: string; dstUrl: string; }

export interface CoreCrawl {
  coreBlogIds: Set<string>;
  blogs: Blog[];                 // crawled core blogs
  posts: Post[];                 // crawled core posts
  bodies: Map<string, string>;   // canonical postId -> body html
  recEdges: RecEdge[];           // core blog -> recommended blog (canonical), with fetch url
}

export interface AssembledCandidate {
  blogId: string;
  url: string;
  coreEndorsements: number;
  endorsedBy: string[];
}

export interface Assembly {
  candidates: AssembledCandidate[];
  blogs: Blog[];                 // core (crawled) + neighbor stubs
  posts: Post[];
  postEdges: Edge[];
  blogScores: BlogScore[];
  postScores: PostScore[];
}

// Pure: turns a core crawl into candidates + a ranked known-graph bundle input.
// Neighbors (blogs core links to / recommends) become graph nodes and stub blogs
// but are NOT crawled (light classification).
export function assemble(
  input: CoreCrawl,
  weights: { postLink: number; recommendation: number },
  innerThreshold: number,
): Assembly {
  const { coreBlogIds: core, blogs, posts, bodies, recEdges } = input;

  const blogUrl = new Map<string, string>();
  for (const b of blogs) blogUrl.set(b.id, b.url);

  // Blog-level directed links (UNFILTERED dst): core post-body links + recommendations.
  const rawBlogLinks: Array<{ srcBlog: string; dstBlog: string }> = [];
  const weighted = new Map<string, { src: string; dst: string; weight: number }>();
  const addWeighted = (src: string, dst: string, w: number) => {
    if (src === dst) return;
    const key = `${src} ${dst}`;
    const cur = weighted.get(key);
    if (cur) cur.weight += w;
    else weighted.set(key, { src, dst, weight: w });
  };

  for (const p of posts) {
    const html = bodies.get(p.postId);
    if (!html) continue;
    for (const link of extractLinks(html)) {
      const dstBlog = blogIdFromUrl(link);
      if (dstBlog === p.blogId) continue;
      rawBlogLinks.push({ srcBlog: p.blogId, dstBlog });
      addWeighted(p.blogId, dstBlog, weights.postLink);
      if (!blogUrl.has(dstBlog)) blogUrl.set(dstBlog, homepageUrl(link));
    }
  }
  for (const r of recEdges) {
    rawBlogLinks.push({ srcBlog: r.srcBlog, dstBlog: r.dstBlog });
    addWeighted(r.srcBlog, r.dstBlog, weights.recommendation);
    if (!blogUrl.has(r.dstBlog)) blogUrl.set(r.dstBlog, r.dstUrl);
  }

  // C2: candidates from post-links AND recommendations.
  const candidates: AssembledCandidate[] = scoreCandidates(core, rawBlogLinks).map((c) => ({
    blogId: c.blogId,
    url: blogUrl.get(c.blogId) ?? `https://${c.blogId}`,
    coreEndorsements: c.coreEndorsements,
    endorsedBy: c.endorsedBy,
  }));

  // C1: rank over the known graph = core ∪ neighbors.
  const nodeIds = new Set<string>(blogs.map((b) => b.id));
  for (const { dstBlog } of rawBlogLinks) nodeIds.add(dstBlog);
  const blogEdges = [...weighted.values()];
  const blogScores = rankBlogs([...nodeIds], blogEdges, core, innerThreshold);
  const blogPagerank = new Map(blogScores.map((s) => [s.blogId, s.pagerank]));

  // Neighbor stubs for nodes we did not crawl.
  const crawledIds = new Set(blogs.map((b) => b.id));
  const allBlogs: Blog[] = [...blogs];
  for (const id of nodeIds) {
    if (crawledIds.has(id)) continue;
    allBlogs.push({
      id,
      url: blogUrl.get(id) ?? `https://${id}`,
      title: id,
      description: "",
      platform: "substack",
      subscribeUrl: "",
      postCount: 0,
    });
  }

  // Classic-post scoring over in-cluster (core->core) post links.
  const postEdges: Edge[] = [];
  for (const p of posts) {
    const html = bodies.get(p.postId);
    if (html) postEdges.push(...resolvePostEdges(p.postId, extractLinks(html), core));
  }
  const postScores = rankPosts(posts, postEdges, blogPagerank);

  return { candidates, blogs: allBlogs, posts, postEdges, blogScores, postScores };
}
