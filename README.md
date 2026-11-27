# Recall Check for OpenClaw

Recall Check turns the things your agent should remember into a repeatable retrieval test. Save a question and its expected source document, run the suite, and see whether Memory Core finds that source within the first few results.

Use it before and after an OpenClaw update, memory reindex, embedding change, or search configuration change. A saved report gives you a concrete comparison of passing cases, missing sources, result ranks, and search duration. This helps you investigate retrieval changes using the same questions each time.

Recall Check v0.1.0 evaluates source retrieval through OpenClaw's bundled Memory Core. It records a regression when a previously passing case becomes a miss or an error. It also records improvements when a previously unsuccessful case passes.

## Install

Use OpenClaw 2026.11.10 or later with Node 24.16+ below 25, or Node 26.1+.

```sh
openclaw plugins install clawhub:@brianmcguire/openclaw-recall-check --accept-capabilities
```

The installer requests capability consent because Recall Check starts bounded child OpenClaw processes and writes local test reports. Follow the installer's message about applying the plugin or restarting your Gateway.

Check that the command is available.

```sh
openclaw recall-check --help
```

The agent you select needs an existing, searchable Memory Core index. If your installation uses a plugin allowlist, both `recall-check` and `memory-core` need to be enabled and allowed.

## Create your first check

First, search for a fact your agent should be able to retrieve. Replace `main` with your agent ID and use a question relevant to your own memory files.

```sh
openclaw memory search --agent main --query "production deployment" --max-results 5 --json
```

Inspect the returned `results` and find the document that supports the answer. Copy its exact `path` value, such as `memory/deployment.md`. The source path is the test's expected evidence. Choose it from a document you have reviewed.

Save the following as `recall-suite.json`, replacing the example question and path with your own.

```json
{
  "name": "Production knowledge",
  "cases": [
    {
      "id": "deploy",
      "query": "production deployment",
      "expectedSources": ["memory/deployment.md"]
    }
  ]
}
```

Run the suite against the same agent.

```sh
openclaw recall-check run --suite ./recall-suite.json --agent main --max-results 5
```

When the expected source appears first, the output has this form. Times and report IDs vary by run.

```text
Production knowledge · main · 2026-11-27T12:42:52.182Z
1 passed, 0 missed, 0 errors
PASS deploy · rank 1 · 4594 ms
Regressions since previous matching run: none
Report 1795783372182-4a278ad7-7070-4040-876a-cd39f125c4de
```

The first run starts a comparison series. Repeat the same command after a relevant update or configuration change. A case that previously passed will appear in `regressions` if it now misses its source or returns an error.

## Read and export reports

Show the latest report saved for an agent.

```sh
openclaw recall-check report --agent main
openclaw recall-check report --agent main --json
```

The `report` command shows the latest report across all suites for that agent. To save the complete report from a particular run, redirect its JSON output.

```sh
openclaw recall-check run --suite ./recall-suite.json --agent main --max-results 5 --json > recall-report.json
```

A completed run writes its report even when a case misses or errors. The run command exits with status 1 when either count is nonzero, so it can be used as a check in a script or CI job. A successful suite exits with status 0. Invalid suite input or an inability to save a report can stop the command before a complete report exists.

## Interpret the outcome

| Case status | Meaning | What to inspect |
| --- | --- | --- |
| `pass` | At least one expected source appears within the selected result limit. | `firstRelevantRank` and `matchedSources` show where it appeared. |
| `miss` | Search returned usable results and none matched the expected paths. | `hits` shows the actual source paths and ranks. Check for a moved source, changed wording, or different retrieval behavior. |
| `error` | Search failed, exceeded its limit, returned an unsupported format, or reported an unavailable or degraded index. | Run the same question through `openclaw memory search` and inspect memory status separately. |

A miss produces a line such as `MISS deploy · no relevant source · 4564 ms`. An error produces `ERROR deploy · no relevant source · 30000 ms`, with the actual measured duration. The JSON report includes a general error message. Raw provider errors are omitted from the saved report because they can contain private query text or connection details.

The JSON metrics describe the completed retrieval checks.

| Field | Interpretation |
| --- | --- |
| `passed`, `missed`, `errors` | Counts of the three case outcomes. Always inspect the error count along with the other metrics. |
| `hitRate` | Passing cases divided by passing plus missed cases. Errors are excluded. It is `null` when there are no scored cases. |
| `meanReciprocalRank` | Mean of `1 / firstRelevantRank` over passing and missed cases. A miss contributes zero. A value of 1 means every scored case found an expected source at rank 1. |
| `latencyMs` | Per-case elapsed search process time, including OpenClaw startup, any Gateway routing, and search execution. |
| `regressions` | Case IDs that passed in the previous matching report and now miss or error. |
| `improvements` | Case IDs that missed or errored in the previous matching report and now pass. |
| `previousRunId` | The saved report used for comparison, when one exists. |

A rank change from 1 to 5 remains a passing case when the result limit is 5. Inspect the stored ranks and durations to assess those changes. The automatic regression list tracks changes in pass status.

## Keep comparisons meaningful

A comparison series uses the normalized suite, agent ID, and result limit. Changes to the suite name, case order, questions, expected sources, or result limit start a new series. Repeating the unchanged suite compares against the latest matching saved report.

OpenClaw version is recorded in each report and can change within a series. Search configuration, model settings, and the content of the memory index are not captured as a configuration snapshot. Record those changes alongside your reports when investigating a difference.

Use exact source paths. Leading `./` and Windows path separators are normalized, but suffix matches are not accepted. For example, `archive/memory/deployment.md` is a different source from `memory/deployment.md`.

Multiple `expectedSources` are alternatives. A case passes when any one appears. Use separate cases when you need to check several documents independently.

## Examples

[examples/suite.json](examples/suite.json) contains a synthetic Northstar deployment check. [examples/report.json](examples/report.json) is a real report from isolated synthetic testing. Its previous run found `memory/deployment.md` at rank 1. After that file was renamed and the memory index rebuilt, search found `memory/renamed.md`. The report records a miss and lists `deployment` as a regression because the expected path had changed.

Replace the example question and paths with your own sources before using the suite. The example report's score and duration describe that test environment.

## Troubleshooting

| Symptom | Next step |
| --- | --- |
| `recall-check` is unknown | Confirm the plugin is enabled with `openclaw plugins inspect recall-check --json`, follow the installer's activation instructions, and check your plugin allowlist. |
| Memory search is disabled or unavailable | Run `openclaw memory status --json` for the selected setup. Ensure bundled Memory Core owns the memory slot and is enabled. Follow any Gateway ownership instructions printed by OpenClaw before indexing or repair commands. |
| Every case is an error | Run one query directly with `openclaw memory search --agent main --query "your question" --json`. Resolve its provider, authorization, index, or output-format error first. |
| A case misses after moving a file | Inspect the report's `hits`. Decide whether the old source should still be required. Updating the expected path begins a new comparison series. |
| The first run has no `previousRunId` | It is the first saved report with that exact suite, agent, and result limit. Repeat the unchanged suite to compare. |
| The latest report belongs to another suite | `report` selects the latest report for the agent. Save the JSON output of `run` when you need a particular suite's result. |
| A suite is rejected | Use unique case IDs, nonempty questions, and at least one expected source per case. The limits below apply. |

## Limits and data handling

Suites may contain 1–100 cases in a file of at most 256 KiB. Case IDs and agent IDs accept 1–80 letters, numbers, underscores, or hyphens. Questions accept up to 2,000 characters. A case may list 1–20 expected sources, each up to 1,000 characters. The search result limit is 1–20, with a default of 5.

Queries run sequentially. Each child search has a 30-second timeout and a 2 MiB output limit. A separate bounded CLI invocation records the OpenClaw version before the searches start.

Recall Check evaluates whether a source is retrieved. Answer correctness, source accuracy, and whether a recalled fact remains current require separate checks. The plugin records source ranks and durations, with no token or cost estimate.

Searches use the existing `openclaw memory search` command with an explicit agent ID. They run under the invoking CLI's authority and inherit its effective state directory, profile environment, and credentials. Invoke the plugin through OpenClaw's normal Node CLI entry point. The supported result format is bundled Memory Core's `results` array with source paths. Another provider may return an error or unsupported response.

Queries follow the configured memory backend's normal network and authentication behavior. Searches can record recalls and perform required indexing work. Check the configuration of your memory provider before running questions that contain private information.

Saved reports contain the suite name, case IDs, expected and returned source paths, scores when supplied, timings, counts, comparison IDs, and OpenClaw version. They omit question text and retrieved snippets. Keep suite files and exported reports private when their names or paths reveal sensitive information.

Reports are saved under the effective OpenClaw state directory at `recall-check/<agent-id>/`. New report files use mode 0600 and new directories use mode 0700. Each report is written atomically to a unique file. Concurrent runs save independent reports and compare against a matching report that was complete when they saved. Saved reports accumulate until you remove them.

## Build from source

```sh
git clone https://github.com/brianmcguire/openclaw-recall-check.git
cd openclaw-recall-check
npm ci
npm run build
npm test
npm pack
```

Install the resulting local archive for development.

```sh
openclaw plugins install ./brianmcguire-openclaw-recall-check-0.1.0.tgz --force --accept-capabilities
```

The source is licensed under MIT. Report bugs with your OpenClaw version, memory provider, reproduction steps and a redacted report through [GitHub Issues](https://github.com/brianmcguire/openclaw-recall-check/issues).
