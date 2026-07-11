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
