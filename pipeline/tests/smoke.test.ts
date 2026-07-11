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
