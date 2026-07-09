import { join } from "node:path";
import { mkdir, writeFile } from "node:fs/promises";
import { createFetcher } from "./fetcher.js";
import { loadClusterConfig } from "./config.js";
import { loadCuration, saveCuration, mergeCandidates } from "./curation.js";
import { crawlBlog, crawlBlogBodies } from "./crawl.js";
import { parseRecommendations, recommendationsPageUrl } from "./substack.js";
import { assemble, type RecEdge } from "./assemble.js";
import { buildBundle, writeBundle } from "./emit.js";
import { blogIdFromUrl, homepageUrl } from "./url.js";
import type { Blog, Post } from "./types.js";

const CACHE_DIR = new URL("../cache", import.meta.url).pathname;
const WEB_DATA_DIR = new URL("../../web/public/data", import.meta.url).pathname;

async function gather(clusterDir: string) {
  const config = await loadClusterConfig(join(clusterDir, "cluster.yaml"));
  const curation = await loadCuration(join(clusterDir, "curation.yaml"));
  const fetcher = createFetcher({ cacheDir: CACHE_DIR });

  // Core blogs to crawl = curated core ∪ seeds, each with a fetch homepage URL.
  const coreUrl = new Map<string, string>();
  for (const [id, dec] of Object.entries(curation.blogs)) {
    if (dec.status === "core") coreUrl.set(id, dec.url ?? `https://${id}`);
  }
  for (const seed of config.seeds) coreUrl.set(blogIdFromUrl(seed), homepageUrl(seed));
  const core = new Set(coreUrl.keys());

  const blogs: Blog[] = [];
  const posts: Post[] = [];
  const bodies = new Map<string, string>();
  const recEdges: RecEdge[] = [];

  for (const [blogId, url] of coreUrl) {
    try {
      const { blog, posts: blogPosts } = await crawlBlog(url, fetcher);
      blogs.push(blog);
      posts.push(...blogPosts);
      for (const [id, html] of await crawlBlogBodies(blogPosts, fetcher)) bodies.set(id, html);
    } catch (err) {
      console.error(`skip blog ${blogId} (${url}): ${(err as Error).message}`);
      continue;
    }
    try {
      const recs = parseRecommendations(await fetcher.get(recommendationsPageUrl(url)));
      for (const rec of recs) {
        recEdges.push({ srcBlog: blogId, dstBlog: blogIdFromUrl(rec), dstUrl: homepageUrl(rec) });
      }
    } catch {
      // no recommendations page; skip
    }
  }

  return { config, curation, core, blogs, posts, bodies, recEdges };
}

async function main() {
  const [cmd, clusterDir] = process.argv.slice(2);
  if (!cmd || !clusterDir || (cmd !== "expand" && cmd !== "build")) {
    console.error("usage: pipeline <expand|build> <clusterDir>");
    process.exit(1);
  }

  const { config, curation, core, blogs, posts, bodies, recEdges } = await gather(clusterDir);
  const asm = assemble(
    { coreBlogIds: core, blogs, posts, bodies, recEdges },
    config.weights,
    config.innerThreshold,
  );

  if (cmd === "expand") {
    const merged = mergeCandidates(
      curation,
      asm.candidates.map((c) => ({ blogId: c.blogId, url: c.url })),
    );
    await saveCuration(join(clusterDir, "curation.yaml"), merged);
    console.log(`expand: ${asm.candidates.length} candidates written as pending`);
    return;
  }

  // build: derived scores + published bundle.
  const derivedDir = join(clusterDir, "derived");
  await mkdir(derivedDir, { recursive: true });
  await writeFile(
    join(derivedDir, "scores.json"),
    JSON.stringify({ blogScores: asm.blogScores, postScores: asm.postScores }, null, 2),
  );

  const bundle = buildBundle({
    cluster: config.name,
    generatedAt: new Date().toISOString(),
    blogs: asm.blogs,
    posts: asm.posts,
    blogScores: asm.blogScores,
    postScores: asm.postScores,
    curation,
  });
  await writeBundle(join(WEB_DATA_DIR, config.name), bundle);
  console.log(`build: ${asm.blogs.length} blogs (incl neighbors), ${asm.posts.length} posts; bundle written`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
