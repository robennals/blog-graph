# blog-graph Pipeline Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the local TypeScript pipeline that crawls a Substack community, builds a link graph, ranks blogs and "classic" posts, merges a durable human-curation layer, and emits a static JSON bundle for the web app.

**Architecture:** A chain of idempotent, independently-runnable modules driven by a small CLI. Pure parsing/ranking functions are unit-tested with fixtures; I/O (fetching, file writing) is thin and injectable. Recomputed "derived" data is kept separate from hand-edited `curation.yaml`; the published bundle is the merge of the two. Raw fetches are cached in a local folder so re-runs are cheap and resumable.

**Tech Stack:** Node.js (≥20, ESM), TypeScript, vitest (tests), cheerio (HTML parsing), yaml (config/curation), tsx (run TS directly). Global `fetch`. PageRank is hand-rolled (small, easy to test).

## Global Constraints

- **Runtime:** Node.js ≥ 20, ES Modules only (`"type": "module"`), TypeScript strict mode.
- **Platform scope:** Substack only in v1. All data types stay platform-neutral (`Blog.platform` field exists), but only Substack fetch/parse code is written.
- **Storage:** Raw crawl cache is a plain local folder (`pipeline/cache/`, git-ignored). No database, no network storage.
- **Curation is durable:** any re-run recomputes derived data but MUST preserve existing human verdicts in `curation.yaml`; it may only *add* new `pending` entries.
- **"Classic" is all-time:** post ranking is never recency-weighted.
- **Politeness:** every outbound HTTP request goes through the shared fetcher (per-host delay, custom User-Agent, on-disk cache). No module calls `fetch` directly.
- **All paths below are relative to `pipeline/`** unless stated otherwise.

---

## File Structure

```
pipeline/
  package.json
  tsconfig.json
  vitest.config.ts
  .gitignore
  src/
    types.ts            # shared data types (no logic)
    url.ts              # URL normalization + stable id derivation
    fetcher.ts          # polite, cached HTTP fetch (injectable)
    substack.ts         # Substack parsers (archive JSON, recommendations, post meta)
    extract.ts          # post HTML -> outbound links -> in-cluster edges
    pagerank.ts         # generic weighted PageRank
    frontier.ts         # candidate scoring for the curation loop
    rank.ts             # blog centrality + classic-post scoring
    curation.ts         # load / merge / save curation.yaml; apply verdicts
    config.ts           # load cluster.yaml
    emit.ts             # build + write the published JSON bundle
    cli.ts              # command dispatch (expand / crawl / rank / emit / run)
  clusters/
    <name>/cluster.yaml     # seeds + tuning (hand-written)
    <name>/curation.yaml    # human verdicts (generated, then hand-edited)
  cache/                    # raw fetch cache (git-ignored)
  tests/fixtures/           # saved HTML/JSON for parser tests
```

**Type authority:** `src/types.ts` is the single source of truth for shared types. Each task's **Interfaces** block restates the exact signatures it exposes so tasks can be implemented out of order.

Here is the complete `src/types.ts` content. **Task 1 creates this file verbatim**; later tasks reference it.

```typescript
// src/types.ts
export type Platform = "substack" | "other";

export interface Blog {
  id: string;            // normalized host, e.g. "astralcodexten.substack.com"
  url: string;           // homepage URL (normalized, no trailing slash)
  title: string;
  description: string;
  platform: Platform;
  subscribeUrl: string;
  postCount: number;
}

export interface Post {
  id: string;            // stable id derived from canonical URL
  blogId: string;
  url: string;
  title: string;
  publishedAt: string;   // ISO 8601 date string
  excerpt: string;
}

export type EdgeType = "post-link" | "recommendation";

export interface Edge {
  src: string;           // postId (post-link) OR blogId (recommendation)
  dst: string;           // postId (post-link) OR blogId (recommendation)
  type: EdgeType;
}

export interface BlogScore {
  blogId: string;
  pagerank: number;
  coreEndorsements: number;            // # distinct core blogs pointing in
  tier: "core" | "inner" | "periphery";
}

export interface PostScore {
  postId: string;
  score: number;
  inboundBlogs: string[];              // distinct blogIds linking to this post (evidence)
}

export interface BlogDecision {
  status: "core" | "rejected" | "pending";
  note?: string;
}

export interface PostDecision {
  pin?: boolean;
  hide?: boolean;
  note?: string;
}

export interface Curation {
  blogs: Record<string, BlogDecision>; // keyed by blogId
  posts: Record<string, PostDecision>; // keyed by postId
}

export interface ClusterConfig {
  name: string;
  seeds: string[];                     // seed blog homepage URLs
  innerThreshold: number;              // >= this many core endorsements -> "inner" tier
  weights: { postLink: number; recommendation: number };
}
```

---

### Task 1: Project scaffold & toolchain

**Files:**
- Create: `pipeline/package.json`
- Create: `pipeline/tsconfig.json`
- Create: `pipeline/vitest.config.ts`
- Create: `pipeline/.gitignore`
- Create: `pipeline/src/types.ts`
- Test: `pipeline/tests/smoke.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: working `npm test` / `npm run pipeline`; all shared types from `src/types.ts` (see File Structure).

- [ ] **Step 1: Write the failing test**

```typescript
// pipeline/tests/smoke.test.ts
import { describe, it, expect } from "vitest";
import type { Blog } from "../src/types.js";

describe("toolchain", () => {
  it("compiles types and runs vitest", () => {
    const b: Blog = {
      id: "x.substack.com", url: "https://x.substack.com", title: "X",
      description: "", platform: "substack", subscribeUrl: "", postCount: 0,
    };
    expect(b.platform).toBe("substack");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd pipeline && npm install && npm test`
Expected: FAIL — `../src/types.js` cannot be resolved (file does not exist yet) or `vitest`/deps missing.

- [ ] **Step 3: Write minimal implementation**

`pipeline/package.json`:
```json
{
  "name": "blog-graph-pipeline",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "scripts": {
    "test": "vitest run",
    "test:watch": "vitest",
    "pipeline": "tsx src/cli.ts"
  },
  "dependencies": {
    "cheerio": "^1.0.0",
    "yaml": "^2.5.0"
  },
  "devDependencies": {
    "@types/node": "^20.14.0",
    "tsx": "^4.16.0",
    "typescript": "^5.5.0",
    "vitest": "^2.0.0"
  }
}
```

`pipeline/tsconfig.json`:
```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "noEmit": true,
    "types": ["node"]
  },
  "include": ["src", "tests"]
}
```

`pipeline/vitest.config.ts`:
```typescript
import { defineConfig } from "vitest/config";
export default defineConfig({ test: { environment: "node" } });
```

`pipeline/.gitignore`:
```
node_modules/
cache/
```

Create `pipeline/src/types.ts` with the exact content from the **File Structure** section above.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd pipeline && npm test`
Expected: PASS (1 test).

- [ ] **Step 5: Commit**

```bash
git add pipeline/package.json pipeline/tsconfig.json pipeline/vitest.config.ts pipeline/.gitignore pipeline/src/types.ts pipeline/tests/smoke.test.ts
git commit -m "feat(pipeline): scaffold toolchain and shared types"
```

---

### Task 2: URL normalization & stable IDs

**Files:**
- Create: `pipeline/src/url.ts`
- Test: `pipeline/tests/url.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `normalizeUrl(raw: string): string` — lowercase host, strip `www.`, strip tracking params (`utm_*`, `ref`, `r`, `s`), drop fragment, remove trailing slash.
  - `blogIdFromUrl(raw: string): string` — the normalized host (e.g. `astralcodexten.substack.com`).
  - `postIdFromUrl(raw: string): string` — `host + pathname` of the normalized URL.
  - `homepageUrl(raw: string): string` — `https://<host>`.

- [ ] **Step 1: Write the failing test**

```typescript
// pipeline/tests/url.test.ts
import { describe, it, expect } from "vitest";
import { normalizeUrl, blogIdFromUrl, postIdFromUrl, homepageUrl } from "../src/url.js";

describe("url", () => {
  it("normalizes host and strips tracking params + trailing slash", () => {
    expect(normalizeUrl("https://WWW.Astralcodexten.substack.com/p/foo/?utm_source=x#top"))
      .toBe("https://astralcodexten.substack.com/p/foo");
  });
  it("derives blog id from host", () => {
    expect(blogIdFromUrl("https://astralcodexten.substack.com/p/foo")).toBe("astralcodexten.substack.com");
  });
  it("derives post id from host + path", () => {
    expect(postIdFromUrl("https://astralcodexten.substack.com/p/foo?ref=y")).toBe("astralcodexten.substack.com/p/foo");
  });
  it("builds homepage url", () => {
    expect(homepageUrl("https://astralcodexten.substack.com/p/foo")).toBe("https://astralcodexten.substack.com");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd pipeline && npx vitest run tests/url.test.ts`
Expected: FAIL — cannot resolve `../src/url.js`.

- [ ] **Step 3: Write minimal implementation**

```typescript
// pipeline/src/url.ts
const TRACKING_PARAMS = new Set(["ref", "r", "s"]);

export function normalizeUrl(raw: string): string {
  const u = new URL(raw);
  u.hostname = u.hostname.toLowerCase().replace(/^www\./, "");
  u.protocol = "https:";
  u.hash = "";
  for (const key of [...u.searchParams.keys()]) {
    if (key.toLowerCase().startsWith("utm_") || TRACKING_PARAMS.has(key.toLowerCase())) {
      u.searchParams.delete(key);
    }
  }
  let out = u.toString();
  out = out.replace(/\/$/, "");
  return out;
}

export function blogIdFromUrl(raw: string): string {
  return new URL(normalizeUrl(raw)).hostname;
}

export function postIdFromUrl(raw: string): string {
  const u = new URL(normalizeUrl(raw));
  return (u.hostname + u.pathname).replace(/\/$/, "");
}

export function homepageUrl(raw: string): string {
  return `https://${blogIdFromUrl(raw)}`;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd pipeline && npx vitest run tests/url.test.ts`
Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add pipeline/src/url.ts pipeline/tests/url.test.ts
git commit -m "feat(pipeline): url normalization and stable ids"
```

---

### Task 3: Polite, cached fetcher

**Files:**
- Create: `pipeline/src/fetcher.ts`
- Test: `pipeline/tests/fetcher.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `interface Fetcher { get(url: string): Promise<string> }`
  - `createFetcher(opts: { cacheDir: string; userAgent?: string; minDelayMs?: number; doFetch?: typeof fetch }): Fetcher`
  - Behavior: returns cached body if present on disk (key = sha256 of normalized-ish url); otherwise fetches, enforces `minDelayMs` between live fetches to the same host, writes cache, returns body. `doFetch` is injectable for tests.

- [ ] **Step 1: Write the failing test**

```typescript
// pipeline/tests/fetcher.test.ts
import { describe, it, expect, beforeEach } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createFetcher } from "../src/fetcher.js";

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "bg-fetch-"));
  return () => rm(dir, { recursive: true, force: true });
});

describe("fetcher", () => {
  it("fetches once and serves the second call from cache", async () => {
    let calls = 0;
    const doFetch = (async () => {
      calls++;
      return new Response("BODY", { status: 200 });
    }) as unknown as typeof fetch;
    const f = createFetcher({ cacheDir: dir, minDelayMs: 0, doFetch });
    expect(await f.get("https://x.substack.com/p/a")).toBe("BODY");
    expect(await f.get("https://x.substack.com/p/a")).toBe("BODY");
    expect(calls).toBe(1);
  });

  it("throws on non-ok responses", async () => {
    const doFetch = (async () => new Response("nope", { status: 404 })) as unknown as typeof fetch;
    const f = createFetcher({ cacheDir: dir, minDelayMs: 0, doFetch });
    await expect(f.get("https://x.substack.com/p/missing")).rejects.toThrow(/404/);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd pipeline && npx vitest run tests/fetcher.test.ts`
Expected: FAIL — cannot resolve `../src/fetcher.js`.

- [ ] **Step 3: Write minimal implementation**

```typescript
// pipeline/src/fetcher.ts
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

export interface Fetcher {
  get(url: string): Promise<string>;
}

interface FetcherOptions {
  cacheDir: string;
  userAgent?: string;
  minDelayMs?: number;
  doFetch?: typeof fetch;
}

const DEFAULT_UA =
  "blog-graph/0.1 (+https://github.com/robennals/blog-graph; polite crawler)";

function cachePath(cacheDir: string, url: string): string {
  const hash = createHash("sha256").update(url).digest("hex");
  return join(cacheDir, `${hash}.txt`);
}

export function createFetcher(opts: FetcherOptions): Fetcher {
  const doFetch = opts.doFetch ?? fetch;
  const userAgent = opts.userAgent ?? DEFAULT_UA;
  const minDelayMs = opts.minDelayMs ?? 1000;
  const lastFetchByHost = new Map<string, number>();

  async function get(url: string): Promise<string> {
    const path = cachePath(opts.cacheDir, url);
    try {
      return await readFile(path, "utf8");
    } catch {
      // cache miss — fall through to live fetch
    }

    const host = new URL(url).hostname;
    const last = lastFetchByHost.get(host) ?? 0;
    const wait = last + minDelayMs - performance.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));

    const res = await doFetch(url, { headers: { "user-agent": userAgent } });
    lastFetchByHost.set(host, performance.now());
    if (!res.ok) throw new Error(`fetch failed ${res.status} for ${url}`);
    const body = await res.text();

    await mkdir(opts.cacheDir, { recursive: true });
    await writeFile(path, body, "utf8");
    return body;
  }

  return { get };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd pipeline && npx vitest run tests/fetcher.test.ts`
Expected: PASS (2 tests).

- [ ] **Step 5: Commit**

```bash
git add pipeline/src/fetcher.ts pipeline/tests/fetcher.test.ts
git commit -m "feat(pipeline): polite cached fetcher with injectable fetch"
```

---

### Task 4: Substack parsers (archive, recommendations, post meta)

**Files:**
- Create: `pipeline/src/substack.ts`
- Create: `pipeline/tests/fixtures/archive.json`
- Create: `pipeline/tests/fixtures/recommendations.html`
- Test: `pipeline/tests/substack.test.ts`

**Interfaces:**
- Consumes: `normalizeUrl` (Task 2).
- Produces:
  - `interface ArchiveEntry { url: string; title: string; publishedAt: string; excerpt: string }`
  - `parseArchive(json: string): ArchiveEntry[]` — parses Substack `/api/v1/archive` JSON.
  - `parseRecommendations(html: string): string[]` — returns normalized homepage URLs of recommended publications.
  - `archiveApiUrl(blogHomepage: string, offset: number, limit?: number): string`
  - `recommendationsPageUrl(blogHomepage: string): string`

- [ ] **Step 1: Write the failing test**

Create `pipeline/tests/fixtures/archive.json`:
```json
[
  { "canonical_url": "https://a.substack.com/p/one/?utm_source=z", "title": "Post One", "post_date": "2021-03-04T12:00:00Z", "description": "First excerpt" },
  { "canonical_url": "https://a.substack.com/p/two", "title": "Post Two", "post_date": "2022-06-01T09:30:00Z", "description": "Second excerpt" }
]
```

Create `pipeline/tests/fixtures/recommendations.html`:
```html
<html><body>
  <div class="recommendations">
    <a class="publication" href="https://b.substack.com/">B Blog</a>
    <a class="publication" href="https://www.c.substack.com?utm_source=rec">C Blog</a>
    <a href="/about">not a recommendation</a>
  </div>
</body></html>
```

```typescript
// pipeline/tests/substack.test.ts
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArchive, parseRecommendations, archiveApiUrl, recommendationsPageUrl } from "../src/substack.js";

const fx = (n: string) => readFileSync(join(__dirname, "fixtures", n), "utf8");

describe("substack parsers", () => {
  it("parses archive json into normalized entries", () => {
    const entries = parseArchive(fx("archive.json"));
    expect(entries).toHaveLength(2);
    expect(entries[0]).toEqual({
      url: "https://a.substack.com/p/one",
      title: "Post One",
      publishedAt: "2021-03-04T12:00:00Z",
      excerpt: "First excerpt",
    });
  });

  it("parses recommendation links to normalized homepages", () => {
    const recs = parseRecommendations(fx("recommendations.html"));
    expect(recs).toContain("https://b.substack.com");
    expect(recs).toContain("https://c.substack.com");
    expect(recs).toHaveLength(2);
  });

  it("builds archive api and recommendations urls", () => {
    expect(archiveApiUrl("https://a.substack.com", 0)).toBe(
      "https://a.substack.com/api/v1/archive?sort=new&offset=0&limit=50");
    expect(recommendationsPageUrl("https://a.substack.com")).toBe(
      "https://a.substack.com/recommendations");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd pipeline && npx vitest run tests/substack.test.ts`
Expected: FAIL — cannot resolve `../src/substack.js`.

- [ ] **Step 3: Write minimal implementation**

```typescript
// pipeline/src/substack.ts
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
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd pipeline && npx vitest run tests/substack.test.ts`
Expected: PASS (3 tests).

- [ ] **Step 5: Commit**

```bash
git add pipeline/src/substack.ts pipeline/tests/substack.test.ts pipeline/tests/fixtures/archive.json pipeline/tests/fixtures/recommendations.html
git commit -m "feat(pipeline): substack archive and recommendation parsers"
```

---

### Task 5: Link extraction from post HTML

**Files:**
- Create: `pipeline/src/extract.ts`
- Create: `pipeline/tests/fixtures/post.html`
- Test: `pipeline/tests/extract.test.ts`

**Interfaces:**
- Consumes: `normalizeUrl`, `blogIdFromUrl`, `postIdFromUrl` (Task 2).
- Produces:
  - `extractLinks(bodyHtml: string): string[]` — normalized absolute `http(s)` URLs found in the post body (deduped).
  - `resolvePostEdges(sourcePostId: string, links: string[], knownBlogIds: Set<string>): Edge[]` — for each link whose blog is in `knownBlogIds` and is a different blog than the source, emit a `post-link` edge `sourcePostId -> postIdFromUrl(link)`. Skips same-blog and off-cluster links.

- [ ] **Step 1: Write the failing test**

Create `pipeline/tests/fixtures/post.html`:
```html
<div class="body markup">
  <p>See <a href="https://b.substack.com/p/great-post?utm_source=x">this</a>
     and <a href="https://c.substack.com/p/other">that</a>.</p>
  <p>Also <a href="https://a.substack.com/p/self">my own post</a>
     and <a href="https://random.example.com/x">off cluster</a>.</p>
  <p><a href="mailto:hi@x.com">email</a></p>
</div>
```

```typescript
// pipeline/tests/extract.test.ts
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { extractLinks, resolvePostEdges } from "../src/extract.js";

const html = readFileSync(join(__dirname, "fixtures", "post.html"), "utf8");

describe("extract", () => {
  it("extracts normalized http links only, deduped", () => {
    const links = extractLinks(html);
    expect(links).toContain("https://b.substack.com/p/great-post");
    expect(links).toContain("https://c.substack.com/p/other");
    expect(links).not.toContain("mailto:hi@x.com");
  });

  it("resolves in-cluster cross-blog edges only", () => {
    const known = new Set(["a.substack.com", "b.substack.com", "c.substack.com"]);
    const edges = resolvePostEdges("a.substack.com/p/mine", extractLinks(html), known);
    const dsts = edges.map((e) => e.dst).sort();
    expect(dsts).toEqual(["b.substack.com/p/great-post", "c.substack.com/p/other"]);
    expect(edges.every((e) => e.type === "post-link")).toBe(true);
    // same-blog (a.substack.com/p/self) and off-cluster (random.example.com) excluded
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd pipeline && npx vitest run tests/extract.test.ts`
Expected: FAIL — cannot resolve `../src/extract.js`.

- [ ] **Step 3: Write minimal implementation**

```typescript
// pipeline/src/extract.ts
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
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd pipeline && npx vitest run tests/extract.test.ts`
Expected: PASS (2 tests).

- [ ] **Step 5: Commit**

```bash
git add pipeline/src/extract.ts pipeline/tests/extract.test.ts pipeline/tests/fixtures/post.html
git commit -m "feat(pipeline): post link extraction and in-cluster edge resolution"
```

---

### Task 6: Generic weighted PageRank

**Files:**
- Create: `pipeline/src/pagerank.ts`
- Test: `pipeline/tests/pagerank.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `pagerank(nodes: string[], edges: Array<{ src: string; dst: string; weight: number }>, opts?: { damping?: number; iterations?: number }): Map<string, number>` — returns scores summing to ~1; damping default 0.85, iterations default 50. Dangling nodes (no out-edges) redistribute their mass uniformly.

- [ ] **Step 1: Write the failing test**

```typescript
// pipeline/tests/pagerank.test.ts
import { describe, it, expect } from "vitest";
import { pagerank } from "../src/pagerank.js";

describe("pagerank", () => {
  it("ranks a hub above its spokes", () => {
    // a->c, b->c : c is the hub
    const scores = pagerank(["a", "b", "c"], [
      { src: "a", dst: "c", weight: 1 },
      { src: "b", dst: "c", weight: 1 },
    ]);
    expect(scores.get("c")!).toBeGreaterThan(scores.get("a")!);
    expect(scores.get("c")!).toBeGreaterThan(scores.get("b")!);
  });

  it("produces scores that sum to about 1", () => {
    const scores = pagerank(["a", "b", "c"], [
      { src: "a", dst: "b", weight: 1 },
      { src: "b", dst: "c", weight: 1 },
      { src: "c", dst: "a", weight: 1 },
    ]);
    const sum = [...scores.values()].reduce((s, v) => s + v, 0);
    expect(sum).toBeCloseTo(1, 5);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd pipeline && npx vitest run tests/pagerank.test.ts`
Expected: FAIL — cannot resolve `../src/pagerank.js`.

- [ ] **Step 3: Write minimal implementation**

```typescript
// pipeline/src/pagerank.ts
export function pagerank(
  nodes: string[],
  edges: Array<{ src: string; dst: string; weight: number }>,
  opts?: { damping?: number; iterations?: number },
): Map<string, number> {
  const damping = opts?.damping ?? 0.85;
  const iterations = opts?.iterations ?? 50;
  const n = nodes.length;
  const scores = new Map<string, number>();
  if (n === 0) return scores;

  const index = new Map(nodes.map((id, i) => [id, i]));
  const outWeight = new Array(n).fill(0);
  const incoming: Array<Array<{ from: number; weight: number }>> = nodes.map(() => []);

  for (const e of edges) {
    const s = index.get(e.src);
    const d = index.get(e.dst);
    if (s === undefined || d === undefined) continue;
    outWeight[s] += e.weight;
    incoming[d].push({ from: s, weight: e.weight });
  }

  let rank = new Array(n).fill(1 / n);
  for (let iter = 0; iter < iterations; iter++) {
    const next = new Array(n).fill((1 - damping) / n);
    // dangling mass: nodes with no out-weight distribute uniformly
    let dangling = 0;
    for (let i = 0; i < n; i++) if (outWeight[i] === 0) dangling += rank[i];
    const danglingShare = (damping * dangling) / n;
    for (let i = 0; i < n; i++) {
      let sum = 0;
      for (const { from, weight } of incoming[i]) {
        sum += (rank[from] * weight) / outWeight[from];
      }
      next[i] += damping * sum + danglingShare;
    }
    rank = next;
  }

  nodes.forEach((id, i) => scores.set(id, rank[i]));
  return scores;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd pipeline && npx vitest run tests/pagerank.test.ts`
Expected: PASS (2 tests).

- [ ] **Step 5: Commit**

```bash
git add pipeline/src/pagerank.ts pipeline/tests/pagerank.test.ts
git commit -m "feat(pipeline): generic weighted pagerank"
```

---

### Task 7: Frontier candidate scoring

**Files:**
- Create: `pipeline/src/frontier.ts`
- Test: `pipeline/tests/frontier.test.ts`

**Interfaces:**
- Consumes: `Edge` (Task 1).
- Produces:
  - `interface Candidate { blogId: string; coreEndorsements: number; endorsedBy: string[] }`
  - `scoreCandidates(coreBlogIds: Set<string>, blogEdges: Array<{ srcBlog: string; dstBlog: string }>): Candidate[]` — for every blog NOT in core, count distinct core blogs with an edge pointing to it. Returns candidates sorted by `coreEndorsements` desc, then `blogId` asc. Blogs with zero core endorsements are omitted.

Note: `blogEdges` is the *blog-level* edge list (post-link edges already lifted to blog level, plus recommendation edges). Lifting is done by the caller (Task 11) via `blogOfPost`; this module is pure counting.

- [ ] **Step 1: Write the failing test**

```typescript
// pipeline/tests/frontier.test.ts
import { describe, it, expect } from "vitest";
import { scoreCandidates } from "../src/frontier.js";

describe("frontier", () => {
  it("scores candidates by distinct core endorsements, sorted", () => {
    const core = new Set(["a", "b"]);
    const edges = [
      { srcBlog: "a", dstBlog: "x" },
      { srcBlog: "b", dstBlog: "x" }, // x endorsed by 2 core
      { srcBlog: "a", dstBlog: "y" }, // y endorsed by 1 core
      { srcBlog: "a", dstBlog: "x" }, // duplicate, still 2 distinct
      { srcBlog: "x", dstBlog: "z" }, // non-core source ignored
      { srcBlog: "a", dstBlog: "b" }, // dst is core, excluded from candidates
    ];
    const cands = scoreCandidates(core, edges);
    expect(cands.map((c) => c.blogId)).toEqual(["x", "y"]);
    expect(cands[0]).toEqual({ blogId: "x", coreEndorsements: 2, endorsedBy: ["a", "b"] });
    expect(cands[1]).toEqual({ blogId: "y", coreEndorsements: 1, endorsedBy: ["a"] });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd pipeline && npx vitest run tests/frontier.test.ts`
Expected: FAIL — cannot resolve `../src/frontier.js`.

- [ ] **Step 3: Write minimal implementation**

```typescript
// pipeline/src/frontier.ts
export interface Candidate {
  blogId: string;
  coreEndorsements: number;
  endorsedBy: string[];
}

export function scoreCandidates(
  coreBlogIds: Set<string>,
  blogEdges: Array<{ srcBlog: string; dstBlog: string }>,
): Candidate[] {
  const endorsers = new Map<string, Set<string>>();
  for (const { srcBlog, dstBlog } of blogEdges) {
    if (!coreBlogIds.has(srcBlog)) continue;
    if (coreBlogIds.has(dstBlog)) continue;
    if (!endorsers.has(dstBlog)) endorsers.set(dstBlog, new Set());
    endorsers.get(dstBlog)!.add(srcBlog);
  }
  return [...endorsers.entries()]
    .map(([blogId, set]) => ({
      blogId,
      coreEndorsements: set.size,
      endorsedBy: [...set].sort(),
    }))
    .sort((a, b) => b.coreEndorsements - a.coreEndorsements || a.blogId.localeCompare(b.blogId));
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd pipeline && npx vitest run tests/frontier.test.ts`
Expected: PASS (1 test).

- [ ] **Step 5: Commit**

```bash
git add pipeline/src/frontier.ts pipeline/tests/frontier.test.ts
git commit -m "feat(pipeline): frontier candidate scoring"
```

---

### Task 8: Ranking — blog centrality & classic posts

**Files:**
- Create: `pipeline/src/rank.ts`
- Test: `pipeline/tests/rank.test.ts`

**Interfaces:**
- Consumes: `pagerank` (Task 6); `Edge`, `Post`, `BlogScore`, `PostScore` (Task 1).
- Produces:
  - `buildBlogEdges(edges: Edge[], blogOfPost: Map<string, string>, weights: { postLink: number; recommendation: number }): Array<{ src: string; dst: string; weight: number }>` — lifts `post-link` edges to blog level (skipping same-blog), keeps `recommendation` edges at blog level, applies weights, aggregates duplicates by summing weight.
  - `rankBlogs(blogIds: string[], blogEdges: Array<{ src: string; dst: string; weight: number }>, core: Set<string>, innerThreshold: number): BlogScore[]` — pagerank + core-endorsement counts; tier = `core` if in core, else `inner` if `coreEndorsements >= innerThreshold`, else `periphery`. Sorted by pagerank desc.
  - `rankPosts(posts: Post[], edges: Edge[], blogPagerank: Map<string, number>): PostScore[]` — for each post, sum over inbound `post-link` edges from *other* blogs of the source blog's pagerank; `inboundBlogs` = distinct source blogIds. Sorted by score desc. All-time (no recency term).

- [ ] **Step 1: Write the failing test**

```typescript
// pipeline/tests/rank.test.ts
import { describe, it, expect } from "vitest";
import { buildBlogEdges, rankBlogs, rankPosts } from "../src/rank.js";
import type { Edge, Post } from "../src/types.js";

const blogOfPost = new Map([
  ["a.com/p/1", "a.com"], ["b.com/p/1", "b.com"], ["c.com/p/1", "c.com"],
]);

describe("rank", () => {
  it("lifts post-link edges to weighted blog edges and aggregates", () => {
    const edges: Edge[] = [
      { src: "a.com/p/1", dst: "c.com/p/1", type: "post-link" },
      { src: "b.com/p/1", dst: "c.com/p/1", type: "post-link" },
      { src: "a.com", dst: "b.com", type: "recommendation" },
    ];
    const be = buildBlogEdges(edges, blogOfPost, { postLink: 1, recommendation: 3 });
    expect(be).toContainEqual({ src: "a.com", dst: "c.com", weight: 1 });
    expect(be).toContainEqual({ src: "b.com", dst: "c.com", weight: 1 });
    expect(be).toContainEqual({ src: "a.com", dst: "b.com", weight: 3 });
  });

  it("assigns tiers from core membership and endorsement threshold", () => {
    const be = [
      { src: "a.com", dst: "c.com", weight: 1 },
      { src: "b.com", dst: "c.com", weight: 1 },
      { src: "a.com", dst: "d.com", weight: 1 },
    ];
    const scores = rankBlogs(["a.com", "b.com", "c.com", "d.com"], be, new Set(["a.com", "b.com"]), 2);
    const byId = new Map(scores.map((s) => [s.blogId, s]));
    expect(byId.get("a.com")!.tier).toBe("core");
    expect(byId.get("c.com")!.tier).toBe("inner");      // 2 core endorsements >= 2
    expect(byId.get("d.com")!.tier).toBe("periphery");  // 1 core endorsement < 2
  });

  it("ranks classic posts by inbound cross-blog links weighted by blog pagerank", () => {
    const posts: Post[] = [
      { id: "c.com/p/1", blogId: "c.com", url: "", title: "Classic", publishedAt: "2020-01-01", excerpt: "" },
      { id: "a.com/p/1", blogId: "a.com", url: "", title: "Other", publishedAt: "2020-01-01", excerpt: "" },
    ];
    const edges: Edge[] = [
      { src: "a.com/p/1", dst: "c.com/p/1", type: "post-link" },
      { src: "b.com/p/1", dst: "c.com/p/1", type: "post-link" },
    ];
    const pr = new Map([["a.com", 0.5], ["b.com", 0.5]]);
    const scores = rankPosts(posts, edges, pr);
    expect(scores[0].postId).toBe("c.com/p/1");
    expect(scores[0].score).toBeCloseTo(1.0, 5);
    expect(scores[0].inboundBlogs.sort()).toEqual(["a.com", "b.com"]);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd pipeline && npx vitest run tests/rank.test.ts`
Expected: FAIL — cannot resolve `../src/rank.js`.

- [ ] **Step 3: Write minimal implementation**

```typescript
// pipeline/src/rank.ts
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
    const key = `${src} ${dst}`;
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
  const blogOfPost = new Map(posts.map((p) => [p.id, p.blogId]));
  const acc = new Map<string, { score: number; blogs: Set<string> }>();
  for (const e of edges) {
    if (e.type !== "post-link") continue;
    const srcBlog = blogOfPost.get(e.src);
    const dstBlog = blogOfPost.get(e.dst);
    if (!srcBlog || !dstBlog || srcBlog === dstBlog) continue;
    if (!acc.has(e.dst)) acc.set(e.dst, { score: 0, blogs: new Set() });
    const entry = acc.get(e.dst)!;
    entry.score += blogPagerank.get(srcBlog) ?? 0;
    entry.blogs.add(srcBlog);
  }
  return posts
    .map((p): PostScore => {
      const entry = acc.get(p.id);
      return {
        postId: p.id,
        score: entry?.score ?? 0,
        inboundBlogs: entry ? [...entry.blogs] : [],
      };
    })
    .sort((a, b) => b.score - a.score || a.postId.localeCompare(b.postId));
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd pipeline && npx vitest run tests/rank.test.ts`
Expected: PASS (3 tests).

- [ ] **Step 5: Commit**

```bash
git add pipeline/src/rank.ts pipeline/tests/rank.test.ts
git commit -m "feat(pipeline): blog centrality and classic-post ranking"
```

---

### Task 9: Curation load / merge / save

**Files:**
- Create: `pipeline/src/curation.ts`
- Test: `pipeline/tests/curation.test.ts`

**Interfaces:**
- Consumes: `Curation`, `BlogDecision` (Task 1); `yaml` package.
- Produces:
  - `emptyCuration(): Curation`
  - `parseCuration(yamlText: string): Curation` — tolerant of missing sections.
  - `serializeCuration(c: Curation): string`
  - `loadCuration(path: string): Promise<Curation>` — returns `emptyCuration()` if file absent.
  - `saveCuration(path: string, c: Curation): Promise<void>`
  - `mergeCandidates(existing: Curation, candidateBlogIds: string[]): Curation` — adds `{ status: "pending" }` for any candidate blogId not already present in `existing.blogs`; leaves all existing verdicts untouched. Returns a new object.
  - `coreBlogIds(c: Curation): Set<string>` — blogIds with `status === "core"`.

- [ ] **Step 1: Write the failing test**

```typescript
// pipeline/tests/curation.test.ts
import { describe, it, expect } from "vitest";
import { parseCuration, serializeCuration, mergeCandidates, coreBlogIds, emptyCuration } from "../src/curation.js";

describe("curation", () => {
  it("round-trips through yaml", () => {
    const c = { blogs: { "a.com": { status: "core" as const } }, posts: { "a.com/p/1": { pin: true } } };
    expect(parseCuration(serializeCuration(c))).toEqual(c);
  });

  it("merge adds pending candidates without touching existing verdicts", () => {
    const existing = parseCuration(serializeCuration({
      blogs: { "a.com": { status: "core" }, "z.com": { status: "rejected" } },
      posts: {},
    }));
    const merged = mergeCandidates(existing, ["a.com", "z.com", "new.com"]);
    expect(merged.blogs["a.com"].status).toBe("core");      // untouched
    expect(merged.blogs["z.com"].status).toBe("rejected");  // untouched (not re-suggested)
    expect(merged.blogs["new.com"].status).toBe("pending"); // added
  });

  it("extracts core blog ids", () => {
    const c = parseCuration(serializeCuration({
      blogs: { "a.com": { status: "core" }, "b.com": { status: "pending" } }, posts: {},
    }));
    expect(coreBlogIds(c)).toEqual(new Set(["a.com"]));
  });

  it("empty curation has empty sections", () => {
    expect(emptyCuration()).toEqual({ blogs: {}, posts: {} });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd pipeline && npx vitest run tests/curation.test.ts`
Expected: FAIL — cannot resolve `../src/curation.js`.

- [ ] **Step 3: Write minimal implementation**

```typescript
// pipeline/src/curation.ts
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

export function mergeCandidates(existing: Curation, candidateBlogIds: string[]): Curation {
  const blogs = { ...existing.blogs };
  for (const id of candidateBlogIds) {
    if (!(id in blogs)) blogs[id] = { status: "pending" };
  }
  return { blogs, posts: { ...existing.posts } };
}

export function coreBlogIds(c: Curation): Set<string> {
  return new Set(Object.entries(c.blogs).filter(([, d]) => d.status === "core").map(([id]) => id));
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd pipeline && npx vitest run tests/curation.test.ts`
Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add pipeline/src/curation.ts pipeline/tests/curation.test.ts
git commit -m "feat(pipeline): durable curation load/merge/save"
```

---

### Task 10: Cluster config & published bundle builder

**Files:**
- Create: `pipeline/src/config.ts`
- Create: `pipeline/src/emit.ts`
- Test: `pipeline/tests/emit.test.ts`

**Interfaces:**
- Consumes: `ClusterConfig`, `Blog`, `Post`, `BlogScore`, `PostScore`, `Curation`, `PostDecision` (Task 1); `yaml`.
- Produces:
  - `config.ts`: `parseClusterConfig(yamlText: string): ClusterConfig` (defaults: `innerThreshold: 2`, `weights: { postLink: 1, recommendation: 3 }`); `loadClusterConfig(path: string): Promise<ClusterConfig>`.
  - `emit.ts`:
    - `interface PublishedBlog extends Blog { tier: BlogScore["tier"]; pagerank: number; coreEndorsements: number; topClassicPostId: string | null }`
    - `interface PublishedPost extends Post { score: number; inboundBlogs: string[]; pinned: boolean }`
    - `interface Bundle { cluster: string; generatedAt: string; blogs: PublishedBlog[]; postsByBlog: Record<string, PublishedPost[]>; classics: PublishedPost[] }`
    - `buildBundle(args: { cluster: string; generatedAt: string; blogs: Blog[]; posts: Post[]; blogScores: BlogScore[]; postScores: PostScore[]; curation: Curation }): Bundle` — applies curation: drops `hide` posts from classics, forces `pin` posts into classics, orders classics by (pinned first, then score desc). `postsByBlog` is each blog's posts ordered by classic score desc. `topClassicPostId` is the blog's highest-scoring non-hidden post or null. `blogs` are ordered by pagerank desc.
    - `writeBundle(dir: string, bundle: Bundle): Promise<void>` — writes `bundle.json` (pretty-printed) into `dir`, creating it.

- [ ] **Step 1: Write the failing test**

```typescript
// pipeline/tests/emit.test.ts
import { describe, it, expect } from "vitest";
import { parseClusterConfig } from "../src/config.js";
import { buildBundle } from "../src/emit.js";
import type { Blog, Post, BlogScore, PostScore, Curation } from "../src/types.js";

describe("config", () => {
  it("applies defaults for missing fields", () => {
    const cfg = parseClusterConfig("name: test\nseeds:\n  - https://a.com\n");
    expect(cfg.innerThreshold).toBe(2);
    expect(cfg.weights).toEqual({ postLink: 1, recommendation: 3 });
    expect(cfg.seeds).toEqual(["https://a.com"]);
  });
});

describe("buildBundle", () => {
  const blogs: Blog[] = [
    { id: "a.com", url: "https://a.com", title: "A", description: "", platform: "substack", subscribeUrl: "", postCount: 1 },
  ];
  const posts: Post[] = [
    { id: "a.com/p/1", blogId: "a.com", url: "", title: "Hit", publishedAt: "2020-01-01", excerpt: "" },
    { id: "a.com/p/2", blogId: "a.com", url: "", title: "Pinned", publishedAt: "2021-01-01", excerpt: "" },
    { id: "a.com/p/3", blogId: "a.com", url: "", title: "Hidden", publishedAt: "2022-01-01", excerpt: "" },
  ];
  const blogScores: BlogScore[] = [{ blogId: "a.com", pagerank: 0.9, coreEndorsements: 0, tier: "core" }];
  const postScores: PostScore[] = [
    { postId: "a.com/p/1", score: 5, inboundBlogs: ["b.com"] },
    { postId: "a.com/p/2", score: 1, inboundBlogs: ["c.com"] },
    { postId: "a.com/p/3", score: 9, inboundBlogs: ["d.com"] },
  ];
  const curation: Curation = { blogs: {}, posts: { "a.com/p/2": { pin: true }, "a.com/p/3": { hide: true } } };

  it("honors pin and hide and orders classics", () => {
    const b = buildBundle({ cluster: "test", generatedAt: "2026-07-08T00:00:00Z", blogs, posts, blogScores, postScores, curation });
    const ids = b.classics.map((p) => p.postId);
    expect(ids[0]).toBe("a.com/p/2");        // pinned first
    expect(ids).toContain("a.com/p/1");
    expect(ids).not.toContain("a.com/p/3");  // hidden
    expect(b.blogs[0].topClassicPostId).toBe("a.com/p/2"); // pinned beats score for top slot
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd pipeline && npx vitest run tests/emit.test.ts`
Expected: FAIL — cannot resolve `../src/config.js` / `../src/emit.js`.

- [ ] **Step 3: Write minimal implementation**

```typescript
// pipeline/src/config.ts
import { readFile } from "node:fs/promises";
import { parse } from "yaml";
import type { ClusterConfig } from "./types.js";

export function parseClusterConfig(yamlText: string): ClusterConfig {
  const raw = (parse(yamlText) ?? {}) as Partial<ClusterConfig>;
  if (!raw.name) throw new Error("cluster config missing 'name'");
  if (!raw.seeds || raw.seeds.length === 0) throw new Error("cluster config missing 'seeds'");
  return {
    name: raw.name,
    seeds: raw.seeds,
    innerThreshold: raw.innerThreshold ?? 2,
    weights: {
      postLink: raw.weights?.postLink ?? 1,
      recommendation: raw.weights?.recommendation ?? 3,
    },
  };
}

export async function loadClusterConfig(path: string): Promise<ClusterConfig> {
  return parseClusterConfig(await readFile(path, "utf8"));
}
```

```typescript
// pipeline/src/emit.ts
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
    const s = scoreOf.get(p.id);
    return {
      ...p,
      score: s?.score ?? 0,
      inboundBlogs: s?.inboundBlogs ?? [],
      pinned: curation.posts[p.id]?.pin === true,
    };
  });
  const visible = published.filter((p) => curation.posts[p.id]?.hide !== true);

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
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd pipeline && npx vitest run tests/emit.test.ts`
Expected: PASS (2 tests).

- [ ] **Step 5: Commit**

```bash
git add pipeline/src/config.ts pipeline/src/emit.ts pipeline/tests/emit.test.ts
git commit -m "feat(pipeline): cluster config and published bundle builder"
```

---

### Task 11: CLI orchestration (expand / crawl / rank / run)

**Files:**
- Create: `pipeline/src/crawl.ts`
- Create: `pipeline/src/cli.ts`
- Create: `pipeline/clusters/example/cluster.yaml`
- Test: `pipeline/tests/crawl.test.ts`

**Interfaces:**
- Consumes: everything above.
- Produces:
  - `crawl.ts`:
    - `async function crawlBlog(homepage: string, fetcher: Fetcher): Promise<{ blog: Blog; posts: Post[] }>` — pages the archive API until an empty page, builds `Blog` (title/description from first archive call is unavailable, so derive title from host until Task-later enrichment; set `postCount`), builds `Post[]` with ids via `postIdFromUrl`.
    - `async function crawlBlogBodies(posts: Post[], fetcher: Fetcher): Promise<Map<string, string>>` — fetches each post URL, returns `postId -> bodyHtml`.
    - `function blogFromArchive(homepage: string, entries: ArchiveEntry[]): { blog: Blog; posts: Post[] }` — **pure**, unit-tested.
  - `cli.ts`: dispatch `expand | crawl | rank | run <clusterDir>`; wires modules; writes `curation.yaml` (expand), derived JSON into `<clusterDir>/derived/`, and the bundle into `web/public/data/<name>/`. Not unit-tested (thin I/O); exercised by the manual smoke run in Step 6.

The `blogFromArchive` pure function is what we test here; the fetch-driven `crawlBlog` wraps it.

- [ ] **Step 1: Write the failing test**

```typescript
// pipeline/tests/crawl.test.ts
import { describe, it, expect } from "vitest";
import { blogFromArchive } from "../src/crawl.js";
import type { ArchiveEntry } from "../src/substack.js";

describe("blogFromArchive", () => {
  it("builds a blog and posts from archive entries", () => {
    const entries: ArchiveEntry[] = [
      { url: "https://a.substack.com/p/one", title: "One", publishedAt: "2021-01-01T00:00:00Z", excerpt: "e1" },
      { url: "https://a.substack.com/p/two", title: "Two", publishedAt: "2022-01-01T00:00:00Z", excerpt: "e2" },
    ];
    const { blog, posts } = blogFromArchive("https://a.substack.com", entries);
    expect(blog.id).toBe("a.substack.com");
    expect(blog.platform).toBe("substack");
    expect(blog.postCount).toBe(2);
    expect(posts.map((p) => p.id)).toEqual(["a.substack.com/p/one", "a.substack.com/p/two"]);
    expect(posts[0].blogId).toBe("a.substack.com");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd pipeline && npx vitest run tests/crawl.test.ts`
Expected: FAIL — cannot resolve `../src/crawl.js`.

- [ ] **Step 3: Write minimal implementation**

```typescript
// pipeline/src/crawl.ts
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
    id: postIdFromUrl(e.url),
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
      bodies.set(p.id, await fetcher.get(p.url));
    } catch {
      // skip posts that fail to fetch; continue crawling
    }
  }
  return bodies;
}
```

```typescript
// pipeline/src/cli.ts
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
    const html = bodies.get(p.id);
    if (html) postEdges.push(...resolvePostEdges(p.id, extractLinks(html), knownBlogIds));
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
  const blogOfPost = new Map(posts.map((p) => [p.id, p.blogId]));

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
```

`pipeline/clusters/example/cluster.yaml`:
```yaml
name: example
seeds:
  - https://www.astralcodexten.com
innerThreshold: 2
weights:
  postLink: 1
  recommendation: 3
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd pipeline && npx vitest run tests/crawl.test.ts`
Expected: PASS (1 test).

- [ ] **Step 5: Run the full suite and type-check**

Run: `cd pipeline && npm test && npx tsc --noEmit`
Expected: all test files PASS; `tsc` prints nothing (no type errors).

- [ ] **Step 6: Manual smoke run against a real cluster**

Run:
```bash
cd pipeline
# 1) discover candidates from the seed(s)
npm run pipeline -- expand clusters/example
# 2) open clusters/example/curation.yaml, set a few blogs' status to "core"
# 3) build the bundle
npm run pipeline -- run clusters/example
```
Expected: `curation.yaml` gains `pending` entries after `expand`; after editing to `core` and running `run`, `web/public/data/example/bundle.json` exists and contains `blogs`, `postsByBlog`, and `classics`. Inspect it to confirm the ranking looks sane. (This validates the whole chain end-to-end; it hits the live network, so it is a manual step, not an automated test.)

- [ ] **Step 7: Commit**

```bash
git add pipeline/src/crawl.ts pipeline/src/cli.ts pipeline/clusters/example/cluster.yaml pipeline/tests/crawl.test.ts
git commit -m "feat(pipeline): crawl orchestration and cli (expand/rank/run)"
```

---

## Self-Review

**Spec coverage:**
- Seed config → Task 10 (`config.ts`), Task 11 (`cluster.yaml`). ✓
- Curation-loop frontier expansion (candidate = distinct core endorsements, bias to multi-core) → Task 7 + `expand` command in Task 11. ✓
- Deep crawl of full Substack archives (JSON archive API, cached) → Task 3 (fetcher cache), Task 4 (archive parse), Task 11 (`crawlBlog` pagination). ✓
- In-post hyperlink + recommendation edges → Task 5 (post links), Task 4/11 (recommendations). ✓
- Centrality tiers (core/inner/periphery from endorsements + pagerank) → Task 8. ✓
- Classic posts (inbound cross-blog links weighted by blog centrality, all-time) → Task 8 `rankPosts`. ✓
- Three state layers (raw cache / derived / curation) → Task 3 (cache), Task 11 (`derived/`), Task 9 (`curation.yaml`). ✓
- Curation durable, re-run only adds pending, never clobbers → Task 9 `mergeCandidates` (test asserts this). ✓
- Merge derived + curation → published bundle → Task 10 `buildBundle` (pin/hide honored). ✓
- Politeness (delay, UA, robots, cache) → Task 3. **Gap:** `robots.txt` is named in the spec but not implemented. Documented as a deliberate deferral below rather than silently dropped.
- Static JSON output consumed by web → Task 10/11 write `web/public/data/<name>/bundle.json`. ✓ (Web app is the separate follow-on plan.)

**Deliberate deferrals (not silent gaps):**
- **`robots.txt` parsing** is not implemented in v1; politeness is enforced via per-host delay + custom UA + aggressive caching. Add a `robots.txt` check to the fetcher as the first hardening task if the crawl broadens. Flagged here so it is a conscious choice.
- **Blog title/description enrichment**: `crawlBlog` sets `title = host`. A later enrichment step can read the blog homepage `<title>`/meta description. Not needed to prove ranking quality.

**Placeholder scan:** No TBD/TODO/"handle edge cases" placeholders; every code step has complete code.

**Type consistency:** `Edge.src/dst`, `BlogScore`, `PostScore`, `Curation`, `ClusterConfig` are defined once in `types.ts` (Task 1) and used with matching shapes in Tasks 7–11. `buildBlogEdges`/`rankBlogs` use `{src,dst,weight}`; `scoreCandidates` uses `{srcBlog,dstBlog}` (distinct, intentional — one is weighted graph input, the other is the raw counting input); the CLI adapts between them explicitly. `Fetcher.get` signature matches across Tasks 3, 4, 11.
