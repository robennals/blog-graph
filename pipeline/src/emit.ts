import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Blog, Post, BlogScore, PostScore, Curation } from "./types.js";

export interface PublishedBlog extends Blog {
  tier: BlogScore["tier"];
  pagerank: number;
  coreEndorsements: number;
  topClassicPostId: string | null;
}

export interface PublishedPost extends Post {
  score: number;
  inboundBlogs: string[];
  pinned: boolean;
}

export interface Bundle {
  cluster: string;
  generatedAt: string;
  blogs: PublishedBlog[];
  postsByBlog: Record<string, PublishedPost[]>;
  classics: PublishedPost[];
}

export function buildBundle(args: {
  cluster: string;
  generatedAt: string;
  blogs: Blog[];
  posts: Post[];
  blogScores: BlogScore[];
  postScores: PostScore[];
  curation: Curation;
}): Bundle {
  const { cluster, generatedAt, blogs, posts, blogScores, postScores, curation } = args;
  const scoreOf = new Map(postScores.map((s) => [s.postId, s]));
  const blogScoreOf = new Map(blogScores.map((s) => [s.blogId, s]));

  const published: PublishedPost[] = posts.map((p) => {
    const s = scoreOf.get(p.postId);
    return {
      ...p,
      score: s?.score ?? 0,
      inboundBlogs: s?.inboundBlogs ?? [],
      pinned: curation.posts[p.postId]?.pin === true,
    };
  });
  const visible = published.filter((p) => curation.posts[p.postId]?.hide !== true);

  const byClassic = (a: PublishedPost, b: PublishedPost) =>
    Number(b.pinned) - Number(a.pinned) || b.score - a.score || a.postId.localeCompare(b.postId);

  const postsByBlog: Record<string, PublishedPost[]> = {};
  for (const p of visible) {
    (postsByBlog[p.blogId] ??= []).push(p);
  }
  for (const list of Object.values(postsByBlog)) list.sort(byClassic);

  const publishedBlogs: PublishedBlog[] = blogs
    .map((b): PublishedBlog => {
      const s = blogScoreOf.get(b.id);
      const top = postsByBlog[b.id]?.[0]?.postId ?? null;
      return {
        ...b,
        tier: s?.tier ?? "periphery",
        pagerank: s?.pagerank ?? 0,
        coreEndorsements: s?.coreEndorsements ?? 0,
        topClassicPostId: top,
      };
    })
    .sort((a, b) => b.pagerank - a.pagerank || a.id.localeCompare(b.id));

  const classics = [...visible].sort(byClassic);

  return { cluster, generatedAt, blogs: publishedBlogs, postsByBlog, classics };
}

export async function writeBundle(dir: string, bundle: Bundle): Promise<void> {
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "bundle.json"), JSON.stringify(bundle, null, 2), "utf8");
}
