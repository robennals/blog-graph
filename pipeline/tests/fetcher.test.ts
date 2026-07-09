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

  it("waits minDelayMs between live fetches to the same host", async () => {
    const doFetch = (async () => new Response("BODY", { status: 200 })) as unknown as typeof fetch;
    const f = createFetcher({ cacheDir: dir, minDelayMs: 100, doFetch });
    const start = performance.now();
    await f.get("https://x.substack.com/p/a"); // first live fetch
    await f.get("https://x.substack.com/p/b"); // second live fetch, same host -> must wait
    const elapsed = performance.now() - start;
    expect(elapsed).toBeGreaterThanOrEqual(90);
  });
});
