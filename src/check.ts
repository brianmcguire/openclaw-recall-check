import { performance } from "node:perf_hooks";
import { sourcePath, type Suite } from "./suite.js";

export type Hit = { path: string; rank: number; score?: number };
export type CaseResult = {
  id: string;
  status: "pass" | "miss" | "error";
  latencyMs: number;
  expectedSources: string[];
  matchedSources: string[];
  firstRelevantRank: number | null;
  hits: Hit[];
  error?: string;
};
export type Results = {
  cases: CaseResult[];
  passed: number;
  missed: number;
  errors: number;
  hitRate: number | null;
  meanReciprocalRank: number | null;
};

export function parseHits(value: unknown): Hit[] {
  if (!value || typeof value !== "object") throw new Error("Memory search returned an invalid response.");
  const result = value as Record<string, unknown>;
  if (result.warning || result.stale === true || result.status === "disabled" || result.status === "failed") {
    throw new Error("Memory search reported an unavailable, stale, or degraded index.");
  }
  if (!Array.isArray(result.results)) throw new Error("Memory search returned no results array.");
  return result.results.map((raw, index) => {
    if (!raw || typeof raw.path !== "string" || !raw.path) throw new Error("Memory search returned a result without a source path.");
    return {
      path: sourcePath(raw.path),
      rank: index + 1,
      ...(typeof raw.score === "number" && Number.isFinite(raw.score) ? { score: raw.score } : {}),
    };
  });
}

export async function runChecks(suite: Suite, search: (query: string) => Promise<unknown>): Promise<Results> {
  const cases: CaseResult[] = [];
  for (const testCase of suite.cases) {
    const started = performance.now();
    try {
      const hits = parseHits(await search(testCase.query));
      const matched = hits.filter(hit => testCase.expectedSources.includes(hit.path));
      cases.push({
        id: testCase.id,
        status: matched.length ? "pass" : "miss",
        latencyMs: Math.round(performance.now() - started),
        expectedSources: testCase.expectedSources,
        matchedSources: [...new Set(matched.map(hit => hit.path))],
        firstRelevantRank: matched[0]?.rank ?? null,
        hits,
      });
    } catch {
      // Raw CLI errors can contain private query text or provider details.
      cases.push({
        id: testCase.id,
        status: "error",
        latencyMs: Math.round(performance.now() - started),
        expectedSources: testCase.expectedSources,
        matchedSources: [], firstRelevantRank: null, hits: [],
        error: "Memory search failed or returned an unsupported/degraded response. Check memory status separately.",
      });
    }
  }
  const passed = cases.filter(result => result.status === "pass").length;
  const missed = cases.filter(result => result.status === "miss").length;
  const errors = cases.filter(result => result.status === "error").length;
  const scored = passed + missed;
  return {
    cases, passed, missed, errors,
    hitRate: scored ? passed / scored : null,
    meanReciprocalRank: scored
      ? cases.reduce((total, result) => total + (result.firstRelevantRank ? 1 / result.firstRelevantRank : 0), 0) / scored
      : null,
  };
}
