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
