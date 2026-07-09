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
  // Rate limiting assumes requests are issued sequentially per host (the v1
  // crawler awaits each fetch before the next). Concurrent same-host requests
  // could race past the delay; a per-host queue would be needed if that changes.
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
