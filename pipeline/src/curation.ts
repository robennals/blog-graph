import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { parse, stringify } from "yaml";
import type { Curation } from "./types.js";

export function emptyCuration(): Curation {
  return { blogs: {}, posts: {} };
}

export function parseCuration(yamlText: string): Curation {
  const raw = (parse(yamlText) ?? {}) as Partial<Curation>;
  return { blogs: raw.blogs ?? {}, posts: raw.posts ?? {} };
}

export function serializeCuration(c: Curation): string {
  return stringify(c);
}

export async function loadCuration(path: string): Promise<Curation> {
  try {
    return parseCuration(await readFile(path, "utf8"));
  } catch {
    return emptyCuration();
  }
}

export async function saveCuration(path: string, c: Curation): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, serializeCuration(c), "utf8");
}

export function mergeCandidates(
  existing: Curation,
  candidates: Array<{ blogId: string; url?: string }>,
): Curation {
  const blogs = { ...existing.blogs };
  for (const { blogId, url } of candidates) {
    if (!(blogId in blogs)) blogs[blogId] = url ? { status: "pending", url } : { status: "pending" };
  }
  return { blogs, posts: { ...existing.posts } };
}

export function coreBlogIds(c: Curation): Set<string> {
  return new Set(Object.entries(c.blogs).filter(([, d]) => d.status === "core").map(([id]) => id));
}
