export function pagerank(
  nodes: string[],
  edges: Array<{ src: string; dst: string; weight: number }>,
  opts?: { damping?: number; iterations?: number },
): Map<string, number> {
  const damping = opts?.damping ?? 0.85;
  const iterations = opts?.iterations ?? 50;
  const n = nodes.length;
  const scores = new Map<string, number>();
  if (n === 0) return scores;

  const index = new Map(nodes.map((id, i) => [id, i]));
  const outWeight = new Array(n).fill(0);
  const incoming: Array<Array<{ from: number; weight: number }>> = nodes.map(() => []);

  for (const e of edges) {
    const s = index.get(e.src);
    const d = index.get(e.dst);
    if (s === undefined || d === undefined) continue;
    outWeight[s] += e.weight;
    incoming[d].push({ from: s, weight: e.weight });
  }

  let rank = new Array(n).fill(1 / n);
  for (let iter = 0; iter < iterations; iter++) {
    const next = new Array(n).fill((1 - damping) / n);
    // dangling mass: nodes with no out-weight distribute uniformly
    let dangling = 0;
    for (let i = 0; i < n; i++) if (outWeight[i] === 0) dangling += rank[i];
    const danglingShare = (damping * dangling) / n;
    for (let i = 0; i < n; i++) {
      let sum = 0;
      for (const { from, weight } of incoming[i]) {
        sum += (rank[from] * weight) / outWeight[from];
      }
      next[i] += damping * sum + danglingShare;
    }
    rank = next;
  }

  nodes.forEach((id, i) => scores.set(id, rank[i]));
  return scores;
}
