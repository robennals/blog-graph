import * as cheerio from "cheerio";
import { normalizeUrl, homepageUrl } from "./url.js";

export interface ArchiveEntry {
  url: string;
  title: string;
  publishedAt: string;
  excerpt: string;
}

export function parseArchive(json: string): ArchiveEntry[] {
  const raw = JSON.parse(json) as Array<Record<string, unknown>>;
  return raw
    .filter((r) => typeof r.canonical_url === "string")
    .map((r) => ({
      url: normalizeUrl(r.canonical_url as string),
      title: String(r.title ?? ""),
      publishedAt: String(r.post_date ?? ""),
      excerpt: String(r.description ?? ""),
    }));
}

export function parseRecommendations(html: string): string[] {
  const $ = cheerio.load(html);
  const out = new Set<string>();
  $("a.publication[href]").each((_, el) => {
    const href = $(el).attr("href");
    if (href && /^https?:\/\//.test(href)) out.add(homepageUrl(href));
  });
  return [...out];
}

export function archiveApiUrl(blogHomepage: string, offset: number, limit = 50): string {
  return `${homepageUrl(blogHomepage)}/api/v1/archive?sort=new&offset=${offset}&limit=${limit}`;
}

export function recommendationsPageUrl(blogHomepage: string): string {
  return `${homepageUrl(blogHomepage)}/recommendations`;
}
