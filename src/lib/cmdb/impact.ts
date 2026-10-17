// Impact analysis over CI relationships. Pure, so it is unit tested directly.
//
// A relationship is stored once, from -> to. When its type has `impactsSource` set (the usual
// "depends on" / "runs on" direction), trouble with the target affects the source; otherwise
// trouble with the source affects the target.

export type Edge = { fromId: string; toId: string; impactsSource: boolean };
export type Impacted = { id: string; depth: number; via: string };

/** Which CI a problem with `node` spreads to across one edge, or null if it does not. */
export function affectedBy(edge: Edge, node: string): string | null {
  if (edge.impactsSource) return edge.toId === node ? edge.fromId : null;
  return edge.fromId === node ? edge.toId : null;
}

/**
 * Everything affected when `start` fails, nearest first. Cycles are cut by a visited set;
 * `maxDepth` and `maxNodes` keep large graphs bounded.
 */
export function impactOf(start: string, edges: Edge[], maxDepth = 6, maxNodes = 500): { impacted: Impacted[]; truncated: boolean } {
  const visited = new Set([start]);
  const impacted: Impacted[] = [];
  let frontier = [start];
  let truncated = false;
  for (let depth = 1; depth <= maxDepth && frontier.length; depth++) {
    const next: string[] = [];
    for (const node of frontier) {
      for (const e of edges) {
        const hit = affectedBy(e, node);
        if (!hit || visited.has(hit)) continue;
        if (impacted.length >= maxNodes) {
          truncated = true;
          return { impacted, truncated };
        }
        visited.add(hit);
        impacted.push({ id: hit, depth, via: node });
        next.push(hit);
      }
    }
    frontier = next;
    if (depth === maxDepth && frontier.length) {
      // There may be more beyond the depth limit.
      truncated = edges.some((e) => frontier.some((n) => { const h = affectedBy(e, n); return h !== null && !visited.has(h); }));
    }
  }
  return { impacted, truncated };
}
