import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { definePluginEntry } from "openclaw/plugin-sdk/plugin-entry";
import { resolveStateDir } from "openclaw/plugin-sdk/state-paths";
import { runChecks } from "./check.js";
import { latestReport, saveReport, type Report } from "./store.js";
import { parseSuite, safeId, suiteFingerprint } from "./suite.js";

const execute = promisify(execFile);

function printReport(report: Report, json: boolean) {
  if (json) { process.stdout.write(JSON.stringify(report, null, 2) + "\n"); return; }
  process.stdout.write(`${report.suiteName} · ${report.agentId} · ${report.createdAt}` + "\n");
  process.stdout.write(`${report.passed} passed, ${report.missed} missed, ${report.errors} errors` + "\n");
  for (const result of report.cases) {
    const rank = result.firstRelevantRank ? `rank ${result.firstRelevantRank}` : "no relevant source";
    process.stdout.write(`${result.status.toUpperCase()} ${result.id} · ${rank} · ${result.latencyMs} ms` + "\n");
  }
  process.stdout.write(`Regressions since previous matching run: ${report.regressions.join(", ") || "none"}` + "\n");
  process.stdout.write(`Report ${report.runId}` + "\n");
}

export default definePluginEntry({
  id: "recall-check",
  name: "Recall Check",
  description: "Run source-based memory retrieval regression checks for OpenClaw.",
  register(api) {
    api.registerCli(({ program }) => {
      const root = program.command("recall-check").description("Test memory retrieval against expected source documents");
      root.command("run")
        .requiredOption("--suite <path>", "JSON file containing saved retrieval checks")
        .requiredOption("--agent <id>", "Agent whose Memory Core index should be searched")
        .option("--max-results <count>", "Search result limit, 1–20", "5")
        .option("--json", "Print the report as JSON")
        .action(async (options: { suite: string; agent: string; maxResults: string; json?: boolean }) => {
          const agentId = safeId(options.agent, "Agent ID");
          const maxResults = Number(options.maxResults);
          if (!Number.isInteger(maxResults) || maxResults < 1 || maxResults > 20) throw new Error("max-results must be 1–20.");
          const text = await readFile(options.suite, "utf8");
          if (Buffer.byteLength(text) > 256 * 1024) throw new Error("The suite must be at most 256 KiB.");
          const suite = parseSuite(JSON.parse(text));
          const { stdout: versionText } = await execute(process.execPath, [process.argv[1], "--version"], { timeout: 15_000, maxBuffer: 64 * 1024 });
          const results = await runChecks(suite, async query => {
            const { stdout } = await execute(process.execPath, [
              process.argv[1], "memory", "search", "--agent", agentId,
              "--max-results", String(maxResults), "--json", "--query", query,
            ], { timeout: 30_000, maxBuffer: 2 * 1024 * 1024 });
            return JSON.parse(stdout);
          });
          const report = await saveReport(join(resolveStateDir(), "recall-check", agentId), {
            ...results, schemaVersion: 1, agentId,
            suiteName: suite.name, suiteFingerprint: suiteFingerprint(suite, maxResults, agentId),
            maxResults, openclawVersion: versionText.trim(),
          });
          printReport(report, options.json === true);
          if (report.missed || report.errors) process.exitCode = 1;
        });
      root.command("report")
        .requiredOption("--agent <id>", "Agent whose latest report should be shown")
        .option("--json", "Print the report as JSON")
        .action(async (options: { agent: string; json?: boolean }) => {
          const agentId = safeId(options.agent, "Agent ID");
          const report = await latestReport(join(resolveStateDir(), "recall-check", agentId));
          if (!report) throw new Error("No Recall Check report exists for this agent.");
          printReport(report, options.json === true);
        });
    }, { commands: ["recall-check"] });
  },
});
