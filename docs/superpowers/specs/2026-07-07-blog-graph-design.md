# blog-graph — Design (v1)

**Date:** 2026-07-07
**Status:** Approved design, pre-implementation

## Summary

`blog-graph` helps you get familiar with a blogging community. Given a small,
human-curated set of **seed blogs** (often Substacks), it crawls the blogs they
link to and recommend, builds a link graph, and surfaces (a) the central blogs
that define the community and (b) the "classic" posts of that community — the
posts most linked-to by other blogs in the cluster.

The system is a **suggestion engine with a human curator in the loop**: the
pipeline proposes; a human decides what is canonical. This applies at two
levels — which blogs belong to the community, and which posts are its classics.

v1 targets **one community, crawled deep**, produced by a **local pipeline** that
emits **static JSON**, browsed through a **static Next.js site on Vercel**. No
database, no backend at runtime.

## Goals

- Turn a few seed blogs into a browsable map of a community's central blogs.
- Surface each blog's, and the cluster's, all-time "classic" posts.
- Keep a human in control of the canonical blog set and classic-post list.
- Make re-crawling cheap and safe: recomputed scores never clobber human curation.
- Deliver a taste of "reader" value (what's new, follow blogs) with zero backend.

## Non-goals (v1)

- No database, accounts/auth, server, or serverless functions.
- No email digest.
- No user-created clusters (clusters are curated by the product/author).
- No non-Substack crawling. The blog/post model stays platform-neutral so this
  is not painted into a corner, but only Substack is crawled in v1.
- No persistent/shared storage. Crawled files live in a local folder on the
  author's laptop; durable storage is a later concern.
- Graph visualization is an optional stretch goal, not a commitment.

## Architecture

Two directories, no shared runtime, connected only by JSON on disk:

```
blog-graph/
  pipeline/                         # local TypeScript CLI — run by hand
  web/                              # static Next.js site — deploys to Vercel
    public/data/<cluster>/*.json    # the handoff: published bundle
```

- The **pipeline** runs on the author's laptop. It crawls, extracts links,
  ranks, merges human curation, and emits a compact per-cluster JSON bundle.
- The **web** app is a static Next.js export that reads that bundle. It has no
  backend; the "reader" features are client-side via `localStorage`.

This separation keeps the batch/long-running work off the serverless host and
lets the ranking be tuned by re-running only the affected stages.

## The pipeline

A chain of **idempotent stages**. Each stage reads the prior stage's artifacts
and writes its own, so any stage can be re-run without repeating earlier work
(e.g. re-rank after tweaking weights without re-crawling).

1. **Seed** — cluster config: name + seed blog URLs. Seeds may be a single blog.
2. **Expand frontier (curation loop)** — for each blog in the current core,
   gather its Substack *recommendations* and its *in-post hyperlinks* to other
   blogs. For every candidate blog, compute a **candidate score = number of
   distinct core blogs pointing at it** (recommendations and post-links both
   count; multiple core endorsements rank a candidate higher). Emit a **ranked
   candidate review list**. The human promotes worthy candidates into the core
   (v1: edit the curation file the pipeline reads; an interactive `pipeline
   review` CLI is an easy later nicety). Re-run; the core grows and new
   candidates surface. The loop stabilizes when nothing new is worth promoting.
3. **Crawl** — for each in-cluster blog, enumerate its **full archive** and fetch
   every post. Substack exposes a JSON archive API
   (`/api/v1/archive?sort=new&offset=…`) that paginates every post, plus `/feed`
   (recent RSS) and `/sitemap.xml`; lean on the JSON where possible, fall back to
   HTML. Raw responses are cached on disk keyed by URL, making re-runs cheap and
   resumable.
4. **Extract links** — parse each post body, pull outbound links, resolve which
   point to *in-cluster* posts/blogs. Produce an edge list: `post-link`
   (post→post) and `recommendation` (blog→blog) edges.
5. **Rank** — compute blog centrality and classic-post scores (see Ranking).
6. **Emit** — write the merged published bundle to `web/public/data/<cluster>/`.

**Politeness** is built into the crawler: concurrency cap + delay, a real
User-Agent, `robots.txt` respected, conditional/cached requests. We crawl gently
— this is other people's content and Substack's servers.

## Centrality tiers

Every known blog is classified:

- **Core** — human-approved canonical members.
- **Inner / strongly-linked** — not (yet) promoted, but pointed to by many core
  blogs and/or high PageRank. Prime promotion candidates.
- **Periphery** — linked by only one or a few core blogs; extended ecosystem,
  not central.

Tiers derive from *core-endorsement count* (distinct core blogs pointing in,
which drives the promotion review list) and *PageRank over the whole known
graph* (which drives display ordering).

## Data model — three layers of state

1. **Raw cache** (`pipeline/cache/`) — verbatim fetched archive pages + post
   HTML/JSON, keyed by URL. Disposable; avoids re-fetching. For v1 this is just
   a **plain folder on the author's laptop**; more persistent or shared storage
   (object store, database) is deferred.

2. **Derived / algorithmic** — recomputed every run, never hand-edited:
   - `blogs.json` — id, url, title, description, platform, subscribeUrl, postCount
   - `posts.json` — id, blogId, url, title, publishedAt, excerpt
   - `edges.json` — src → dst, type (`post-link` | `recommendation`)
   - `scores.json` — per-blog PageRank + core-endorsement count; per-post
     "classic" score **with evidence** (which blogs link to it, and how many)

3. **Curation** (`cluster/curation.yaml`) — durable human state, hand-edited,
   git-tracked, *merged* over the derived layer:
   - **Blog decisions**: `core` / `rejected` / `pending`, per blog, optional note.
   - **Post decisions**: `pin` (force into classics), `hide` (suppress), optional
     note or hand-ordering.
   - The pipeline reads this in, applies it, and re-emits it enriched with fresh
     candidates marked `pending` — so a re-run **surfaces new suggestions without
     touching existing verdicts**.

**Critical property:** re-crawling recomputes the derived layer but must never
clobber the curation layer. The published bundle is the *merge* of the two.

## Ranking

- **Blog centrality** — PageRank over the blog→blog graph, with edge weights
  allowing recommendations and post-links to count differently (tunable). Plus
  the simpler *core-endorsement count* that drives the promotion review list.
- **Classic posts** — a post's score is inbound links from *other blogs'* posts,
  each weighted by the linking blog's centrality (a link from a central blog
  counts more). Deliberately **all-time**, not recency-weighted — "classic" means
  classic. Produces a ranked candidate list per blog and cluster-wide; human
  `pin`/`hide` then yields the published classics.

## Web UX

Static Next.js export on Vercel, reading the published JSON bundle:

- **Cluster overview** — the ranked ecosystem: core blogs first, then inner,
  periphery on demand. Each blog card: title, one-line description, tier, post
  count, and its single top classic post as a teaser.
- **Blog page** — blog info + subscribe link, its curated classic posts (ranked,
  pins honored), a "recent posts" strip.
- **Classics view** — cluster-wide "best ever" posts: the canonical reading list.
- **Reader touch (client-side only)** — `localStorage` holds last-visit time and
  a set of followed blogs. New-since-last-visit posts get a badge; filter to
  followed blogs only. A taste of the reader promise with zero backend.
- **Graph visualization** — optional stretch goal; edge data exists, so a
  force-directed cluster map is possible but not committed for v1.

## Error handling & robustness

- Crawl cache makes partial failures resumable; per-URL error log; skip and
  continue on individual failures.
- Idempotent stages: re-run ranking after tuning without re-crawling.
- Politeness limits prevent hammering sources.

## Tech choices

- **Pipeline**: TypeScript / Node. Polite HTTP fetching (e.g. undici/got), HTML
  parsing (cheerio). Graph/PageRank via a small implementation or
  graphology + graphology-pagerank. Substack archive via its JSON API, RSS,
  sitemap; HTML fallback.
- **Web**: Next.js static export, Tailwind, deployed to Vercel; reads static
  JSON from `public/data`.

## Testing

Focused where correctness is non-obvious:

- **Link extraction** — fixture HTML → expected edges (Substack markup, relative
  URLs, tracking-param normalization).
- **Frontier/candidate scoring** — known small input → expected candidate ranking.
- **PageRank + classic-post scoring** — a tiny hand-computed graph with a known
  answer.
- **Curation merge** — derived + `curation.yaml` → correct published output; a
  re-run preserves human verdicts while adding new `pending` candidates.

## v1 scope

One community, crawled deep, to prove the ranking "feels right." Signals used:
**in-post hyperlinks** and **Substack recommendations**. Everything else
(database, digest, accounts, multi-cluster, non-Substack) is deferred.
