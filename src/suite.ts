import { createHash } from "node:crypto";

export type CheckCase = { id: string; query: string; expectedSources: string[] };
export type Suite = { name: string; cases: CheckCase[] };

export function safeId(value: unknown, label: string): string {
  if (typeof value !== "string" || !/^[a-zA-Z0-9_-]{1,80}$/.test(value)) {
    throw new Error(`${label} must contain 1–80 letters, numbers, underscores, or hyphens.`);
  }
  return value;
}

export function sourcePath(value: string): string {
  return value.replaceAll("\\", "/").replace(/^\.\//, "");
}

export function parseSuite(value: unknown): Suite {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("The suite must be an object.");
  const input = value as Record<string, unknown>;
  if (typeof input.name !== "string" || !input.name.trim() || input.name.length > 160) {
    throw new Error("The suite needs a name of 1–160 characters.");
  }
  if (!Array.isArray(input.cases) || !input.cases.length || input.cases.length > 100) {
    throw new Error("The suite needs 1–100 cases.");
  }
  const ids = new Set<string>();
  const cases = input.cases.map((raw): CheckCase => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("Each case must be an object.");
    const id = safeId(raw.id, "Case ID");
    if (ids.has(id)) throw new Error(`Duplicate case ID ${id}.`);
    ids.add(id);
    if (typeof raw.query !== "string" || !raw.query.trim() || raw.query.length > 2_000) {
      throw new Error(`Case ${id} needs a query of 1–2,000 characters.`);
    }
    if (!Array.isArray(raw.expectedSources) || !raw.expectedSources.length || raw.expectedSources.length > 20
      || raw.expectedSources.some((path: unknown) => typeof path !== "string" || !path.trim() || path.length > 1_000)) {
      throw new Error(`Case ${id} needs 1–20 expected source paths.`);
    }
    return { id, query: raw.query, expectedSources: [...new Set((raw.expectedSources as string[]).map(sourcePath))] };
  });
  return { name: input.name.trim(), cases };
}

export function suiteFingerprint(suite: Suite, maxResults: number, agentId: string): string {
  return createHash("sha256").update(JSON.stringify({ suite, maxResults, agentId })).digest("hex");
}
