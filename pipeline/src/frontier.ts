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
