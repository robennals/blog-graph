/**
 * Shared type definitions for the blog-graph pipeline.
 * Single source of truth for all data structures.
 */

/**
 * A blog in the ecosystem.
 */
export interface Blog {
  id: string;
  url: string;
  title: string;
  description: string;
  platform: "substack";
  subscribeUrl: string;
  postCount: number;
}

/**
 * A blog post.
 */
export interface Post {
  id: string;
  blogId: string;
  url: string;
  title: string;
  publishedAt: string;
  excerpt: string;
}

/**
 * Types of edges in the graph.
 */
export type EdgeType = "post-link" | "recommendation";

/**
 * An edge in the blog/post graph.
 */
export interface Edge {
  src: string;
  dst: string;
  type: EdgeType;
}

/**
 * Centrality score for a blog.
 */
export interface BlogScore {
  blogId: string;
  pageRank: number;
  coreEndorsementCount: number;
}

/**
 * Ranking score for a post.
 */
export interface PostScore {
  postId: string;
  score: number;
  evidence: {
    blogId: string;
    weight: number;
  }[];
}

/**
 * Blog tier classification based on centrality.
 */
export type BlogTier = "core" | "inner" | "periphery";

/**
 * Classification for a blog during curation.
 */
export type BlogCurationStatus = "core" | "rejected" | "pending";

/**
 * Curation decision for a blog.
 */
export interface BlogCuration {
  blogId: string;
  status: BlogCurationStatus;
  note?: string;
}

/**
 * Curation decision for a post.
 */
export interface PostCuration {
  postId: string;
  action: "pin" | "hide";
  note?: string;
}

/**
 * Configuration for a cluster.
 */
export interface ClusterConfig {
  name: string;
  seedBlogs: string[];
}
