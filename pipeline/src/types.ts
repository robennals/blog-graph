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
  postId: string;        // stable id derived from canonical URL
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
  url?: string;                        // fetch homepage URL (preserves www), recorded on discovery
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
