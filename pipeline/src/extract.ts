import * as cheerio from "cheerio";
import type { Edge } from "./types.js";
import { normalizeUrl, blogIdFromUrl, postIdFromUrl } from "./url.js";

export function extractLinks(bodyHtml: string): string[] {
  const $ = cheerio.load(bodyHtml);
  const out = new Set<string>();
  $("a[href]").each((_, el) => {
    const href = $(el).attr("href");
    if (!href || !/^https?:\/\//i.test(href)) return;
    try {
      out.add(normalizeUrl(href));
    } catch {
      // ignore unparseable URLs
    }
  });
  return [...out];
}

export function resolvePostEdges(
  sourcePostId: string,
  links: string[],
  knownBlogIds: Set<string>,
): Edge[] {
  const sourceBlog = sourcePostId.split("/")[0];
  const edges: Edge[] = [];
  for (const link of links) {
    const blog = blogIdFromUrl(link);
    if (!knownBlogIds.has(blog) || blog === sourceBlog) continue;
    edges.push({ src: sourcePostId, dst: postIdFromUrl(link), type: "post-link" });
  }
  return edges;
}
