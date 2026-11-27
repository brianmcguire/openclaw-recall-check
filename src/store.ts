import { randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, rename, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import type { Results } from "./check.js";

export type Report = Results & {
  schemaVersion: 1;
  runId: string;
  createdAt: string;
  agentId: string;
  suiteName: string;
  suiteFingerprint: string;
  maxResults: number;
  openclawVersion: string;
  previousRunId?: string;
  regressions: string[];
  improvements: string[];
};

export async function latestReport(directory: string, fingerprint?: string): Promise<Report | undefined> {
  let names: string[];
  try { names = await readdir(directory); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return; throw error; }
  for (const name of names.filter(name => /^\d{13}-[a-f0-9-]{36}\.json$/.test(name)).sort().reverse()) {
    const report = JSON.parse(await readFile(join(directory, name), "utf8")) as Report;
    if (report.schemaVersion !== 1 || !Array.isArray(report.cases)) throw new Error("Stored recall report is invalid.");
    if (!fingerprint || report.suiteFingerprint === fingerprint) return report;
  }
}

export async function saveReport(directory: string, input: Omit<Report, "runId" | "createdAt" | "previousRunId" | "regressions" | "improvements">): Promise<Report> {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const previous = await latestReport(directory, input.suiteFingerprint);
  const previousStatuses = new Map(previous?.cases.map(result => [result.id, result.status]));
  const report: Report = {
    ...input,
    runId: `${Date.now()}-${randomUUID()}`,
    createdAt: new Date().toISOString(),
    ...(previous ? { previousRunId: previous.runId } : {}),
    regressions: input.cases.filter(result => previousStatuses.get(result.id) === "pass" && result.status !== "pass").map(result => result.id),
    improvements: input.cases.filter(result => previousStatuses.has(result.id) && previousStatuses.get(result.id) !== "pass" && result.status === "pass").map(result => result.id),
  };
  const destination = join(directory, report.runId + ".json");
  const temporary = destination + ".tmp";
  try {
    await writeFile(temporary, JSON.stringify(report, null, 2) + "\n", { mode: 0o600, flag: "wx" });
    await rename(temporary, destination);
  } finally { await rm(temporary, { force: true }); }
  return report;
}
