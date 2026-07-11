import type { Blog, Post } from "./types.js";
import type { Fetcher } from "./fetcher.js";
import { ArchiveEntry, parseArchive, archiveApiUrl } from "./substack.js";
import { blogIdFromUrl, homepageUrl, postIdFromUrl } from "./url.js";

export function blogFromArchive(
  homepage: string,
  entries: ArchiveEntry[],
): { blog: Blog; posts: Post[] } {
  const id = blogIdFromUrl(homepage);
  const url = homepageUrl(homepage);
  const posts: Post[] = entries.map((e) => ({
    postId: postIdFromUrl(e.url),
    blogId: id,
    url: e.url,
    title: e.title,
    publishedAt: e.publishedAt,
    excerpt: e.excerpt,
  }));
  const blog: Blog = {
    id,
    url,
    title: id,
    description: "",
    platform: "substack",
    subscribeUrl: `${url}/subscribe`,
    postCount: posts.length,
  };
  return { blog, posts };
}

export async function crawlBlog(
  homepage: string,
  fetcher: Fetcher,
): Promise<{ blog: Blog; posts: Post[] }> {
  const all: ArchiveEntry[] = [];
  for (let offset = 0; ; offset += 50) {
    const page = parseArchive(await fetcher.get(archiveApiUrl(homepage, offset)));
    if (page.length === 0) break;
    all.push(...page);
  }
  return blogFromArchive(homepage, all);
}

export async function crawlBlogBodies(
  posts: Post[],
  fetcher: Fetcher,
): Promise<Map<string, string>> {
  const bodies = new Map<string, string>();
  for (const p of posts) {
    try {
      bodies.set(p.postId, await fetcher.get(p.url));
    } catch {
      // skip posts that fail to fetch; continue crawling
    }
  }
  return bodies;
}
