import { join } from "node:path";
import { mkdir, writeFile } from "node:fs/promises";
import { createFetcher } from "./fetcher.js";
import { loadClusterConfig } from "./config.js";
import { loadCuration, saveCuration, mergeCandidates, coreBlogIds } from "./curation.js";
import { crawlBlog, crawlBlogBodies } from "./crawl.js";
import { parseRecommendations, recommendationsPageUrl } from "./substack.js";
import { extractLinks, resolvePostEdges } from "./extract.js";
import { scoreCandidates } from "./frontier.js";
import { buildBlogEdges, rankBlogs, rankPosts } from "./rank.js";
import { buildBundle, writeBundle } from "./emit.js";
import { blogIdFromUrl } from "./url.js";
import type { Blog, Post, Edge } from "./types.js";

const CACHE_DIR = new URL("../cache", import.meta.url).pathname;

async function gather(clusterDir: string) {
  const config = await loadClusterConfig(join(clusterDir, "cluster.yaml"));
  const curation = await loadCuration(join(clusterDir, "curation.yaml"));
  const fetcher = createFetcher({ cacheDir: CACHE_DIR });

  // Known blogs = core (curated) ∪ seeds.
  const core = coreBlogIds(curation);
  for (const s of config.seeds) core.add(blogIdFromUrl(s));

  const blogs: Blog[] = [];
  const posts: Post[] = [];
  const bodies = new Map<string, string>();
  const recEdges: Edge[] = [];

  for (const blogId of core) {
    const homepage = `https://${blogId}`;
    const { blog, posts: blogPosts } = await crawlBlog(homepage, fetcher);
    blogs.push(blog);
    posts.push(...blogPosts);
    for (const [id, html] of await crawlBlogBodies(blogPosts, fetcher)) bodies.set(id, html);
    try {
      const recs = parseRecommendations(await fetcher.get(recommendationsPageUrl(homepage)));
      for (const rec of recs) recEdges.push({ src: blogId, dst: blogIdFromUrl(rec), type: "recommendation" });
    } catch {
      // no recommendations page; skip
    }
  }

  const knownBlogIds = new Set(blogs.map((b) => b.id));
  const postEdges: Edge[] = [];
  for (const p of posts) {
    const html = bodies.get(p.postId);
    if (html) postEdges.push(...resolvePostEdges(p.postId, extractLinks(html), knownBlogIds));
  }
  const edges = [...postEdges, ...recEdges];
  return { config, curation, core, blogs, posts, edges, clusterDir };
}

async function main() {
  const [cmd, clusterDir] = process.argv.slice(2);
  if (!cmd || !clusterDir) {
    console.error("usage: pipeline <expand|crawl|rank|run> <clusterDir>");
    process.exit(1);
  }
  const { config, curation, core, blogs, posts, edges } = await gather(clusterDir);
  const blogOfPost = new Map(posts.map((p) => [p.postId, p.blogId]));

  // expand: score candidates, merge as pending into curation.yaml.
  const blogEdges = edges.map((e) =>
    e.type === "recommendation"
      ? { srcBlog: e.src, dstBlog: e.dst }
      : { srcBlog: blogOfPost.get(e.src) ?? "", dstBlog: blogOfPost.get(e.dst) ?? "" },
  ).filter((e) => e.srcBlog && e.dstBlog);
  const candidates = scoreCandidates(core, blogEdges);

  if (cmd === "expand") {
    const merged = mergeCandidates(curation, candidates.map((c) => c.blogId));
    await saveCuration(join(clusterDir, "curation.yaml"), merged);
    console.log(`expand: ${candidates.length} candidates written as pending`);
    return;
  }

  // rank / run: compute scores and emit bundle.
  const weightedBlogEdges = buildBlogEdges(edges, blogOfPost, config.weights);
  const blogScores = rankBlogs(blogs.map((b) => b.id), weightedBlogEdges, core, config.innerThreshold);
  const blogPagerank = new Map(blogScores.map((s) => [s.blogId, s.pagerank]));
  const postScores = rankPosts(posts, edges, blogPagerank);

  const derivedDir = join(clusterDir, "derived");
  await mkdir(derivedDir, { recursive: true });
  await writeFile(join(derivedDir, "scores.json"), JSON.stringify({ blogScores, postScores }, null, 2));

  const bundle = buildBundle({
    cluster: config.name,
    generatedAt: new Date().toISOString(),
    blogs, posts, blogScores, postScores, curation,
  });
  await writeBundle(join(process.cwd(), "..", "web", "public", "data", config.name), bundle);
  console.log(`${cmd}: ranked ${blogs.length} blogs, ${posts.length} posts; bundle written`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
