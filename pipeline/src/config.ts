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
