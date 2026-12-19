/**
 * The one-page sample report, in Markdown and self-contained HTML.
 *
 * Output is deterministic for a given scenario, seed and version: no wall
 * clock, no locale-dependent formatting. That lets a test pin the committed
 * sample against the generator.
 */

import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

import type { DemoOutcome } from "../demo.ts";
import { detail, formatDuration, VERDICT_MEANING, VERDICT_ORDER, type Comparison } from "../explain.ts";
import { idsByVerdict, type ReconcileResult, type Verdict } from "../reconcile.ts";
import { summarySentence } from "./terminal.ts";

/** Fixed seed for the committed sample, so regenerating it changes nothing. */
export const REPORT_SEED = 163;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function formatReportTime(ms: number): string {
  const d = new Date(ms);
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${hh}:${mm} UTC`;
}

interface ReportModel {
  readonly title: string;
  readonly scenarioName: string;
  readonly asOf: string;
  readonly window: string;
  readonly sourceCount: number;
  readonly destinationCount: number;
  readonly version: string;
  readonly pass: boolean;
  readonly headline: string;
  readonly summary: string;
  readonly verdictRows: readonly { verdict: Verdict; ids: readonly string[] }[];
  readonly comparison: Comparison;
  readonly runLines: readonly string[];
  readonly orderLine: string;
  readonly first: ReconcileResult;
}

function model(outcome: DemoOutcome, version: string): ReportModel {
  const [first, second] = outcome.runs;
  if (!first.comparison || !second.comparison) {
    throw new Error("the sample report needs a scenario with expected verdicts");
  }
  const grouped = idsByVerdict(first.result);
  return {
    title: "Lead handoff check: sample report",
    scenarioName: outcome.scenario.name,
    asOf: formatReportTime(outcome.scenario.asOfMs),
    window: formatDuration(outcome.scenario.allowedDelayMs),
    sourceCount: outcome.scenario.source.length,
    destinationCount: outcome.scenario.destination.length,
    version,
    pass: outcome.pass,
    headline: outcome.pass
      ? "PASS. The check found every planted failure, and shuffling changed nothing."
      : "FAIL. The observed verdicts did not match the expected ones.",
    summary: summarySentence(first.result),
    verdictRows: VERDICT_ORDER.map((verdict) => ({ verdict, ids: grouped[verdict] })),
    comparison: first.comparison,
    runLines: [
      `Run 1, inputs as exported: ${first.comparison.matched} of ${first.comparison.total} leads match.`,
      `Run 2, both inputs shuffled with seed ${outcome.seed}: ${second.comparison.matched} of ${second.comparison.total} leads match.`,
    ],
    orderLine: outcome.orderIndependent
      ? "Order independence: every lead got the same verdict in both runs."
      : "Order independence: FAILED. Shuffling changed at least one verdict.",
    first: first.result,
  };
}

const HOW_IT_WORKS = [
  "Take a read-only export of form submissions and of CRM records for the same period.",
  "Count CRM records for each lead ID. Two or more is a duplicate, one is clean. None is pending while the lead is inside the allowed delay, and missing after it. A CRM record with no submission is unexpected.",
  "Shuffle both exports and check again. A correct check gives every lead the same verdict.",
];

const LIMITS = [
  "Leads are matched on exact IDs. If the ID changes between systems, map it first.",
  "This is one snapshot. Pending leads need a second look after the window closes.",
  "This sample uses made-up data. A real review uses your own exports, with read-only access you approve.",
];

const EMPTY = "none";

export function renderMarkdown(outcome: DemoOutcome, version: string): string {
  const m = model(outcome, version);
  const out: string[] = [
    `# ${m.title}`,
    "",
    "> **Synthetic demonstration data.** No real lead, client or patient data is used.",
    "",
    "| | |",
    "| :--- | :--- |",
    "| Question | Did every lead from the web form reach the CRM exactly once? |",
    `| Scenario | ${m.scenarioName} |`,
    `| Data as of | ${m.asOf} |`,
    `| Allowed delay | ${m.window} |`,
    `| Inputs | ${m.sourceCount} form submissions, ${m.destinationCount} CRM records |`,
    `| Tool | silent-handoff ${m.version} |`,
    "",
    `## Result: ${m.headline}`,
    "",
    m.summary,
    "",
    "| Verdict | Leads | Count |",
    "| :--- | :--- | ---: |",
    ...m.verdictRows.map(({ verdict, ids }) => `| ${VERDICT_MEANING[verdict].label} | ${ids.length > 0 ? ids.join(", ") : EMPTY} | ${ids.length} |`),
    "",
    "## Expected vs observed",
    "",
    "| Lead | Expected | Observed | Match | Evidence |",
    "| :--- | :--- | :--- | :--- | :--- |",
    ...m.comparison.rows.map(
      (r) =>
        `| ${r.id} | ${r.expected ?? EMPTY} | ${r.observed ?? EMPTY} | ${r.match ? "yes" : "**NO**"} | ${r.classification ? detail(r.classification, m.first.allowedDelayMs) : "not seen"} |`,
    ),
    "",
    ...m.runLines.map((l) => `- ${l}`),
    `- ${m.orderLine}`,
    "",
    "## What each verdict means for your business",
    "",
    ...m.verdictRows
      .filter(({ ids }) => ids.length > 0)
      .map(({ verdict, ids }) => `- **${VERDICT_MEANING[verdict].label} (${ids.join(", ")}).** ${VERDICT_MEANING[verdict].business}`),
    "",
    "## How the check works",
    "",
    ...HOW_IT_WORKS.map((l, i) => `${i + 1}. ${l}`),
    "",
    "## Limits",
    "",
    ...LIMITS.map((l) => `- ${l}`),
    "",
  ];
  return out.join("\n");
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function badge(v: Verdict | undefined): string {
  if (v === undefined) return `<span class="badge none">${EMPTY}</span>`;
  return `<span class="badge ${v}">${escapeHtml(VERDICT_MEANING[v].label)}</span>`;
}

const CSS = `
:root { --ink: #1b1f24; --muted: #57606a; --line: #d0d7de; --bg: #ffffff; --panel: #f6f8fa;
  --clean: #1a7f37; --clean-bg: #dafbe1; --missing: #a40e26; --missing-bg: #ffebe9;
  --duplicate: #7d4e00; --duplicate-bg: #fff8c5; --pending: #0a3069; --pending-bg: #ddf4ff;
  --unexpected: #6639ba; --unexpected-bg: #fbefff; }
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--ink); font: 14px/1.5 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
main { max-width: 820px; margin: 0 auto; padding: 32px 28px; }
h1 { font-size: 24px; margin: 0 0 4px; }
h2 { font-size: 16px; margin: 22px 0 8px; padding-top: 12px; border-top: 1px solid var(--line); }
p { margin: 6px 0; }
.note { color: var(--muted); margin: 0 0 14px; }
.facts { display: grid; grid-template-columns: max-content 1fr; gap: 2px 16px; margin: 0; padding: 12px 16px; background: var(--panel); border-radius: 8px; }
.facts dt { color: var(--muted); }
.facts dd { margin: 0; }
.result { margin: 16px 0 6px; padding: 12px 16px; border-radius: 8px; font-weight: 600; }
.result.pass { background: var(--clean-bg); color: var(--clean); }
.result.fail { background: var(--missing-bg); color: var(--missing); }
table { width: 100%; border-collapse: collapse; margin: 8px 0; }
caption { text-align: left; color: var(--muted); padding-bottom: 4px; }
th, td { text-align: left; padding: 5px 8px; border-bottom: 1px solid var(--line); vertical-align: top; }
th { font-weight: 600; }
td.num, th.num { text-align: right; }
.badge { display: inline-block; padding: 0 8px; border-radius: 999px; font-size: 12px; font-weight: 600; }
.badge.clean { color: var(--clean); background: var(--clean-bg); }
.badge.missing { color: var(--missing); background: var(--missing-bg); }
.badge.duplicate { color: var(--duplicate); background: var(--duplicate-bg); }
.badge.pending { color: var(--pending); background: var(--pending-bg); }
.badge.unexpected { color: var(--unexpected); background: var(--unexpected-bg); }
.badge.none { color: var(--muted); background: var(--panel); }
.mismatch { color: var(--missing); font-weight: 700; }
ul, ol { margin: 6px 0; padding-left: 22px; }
li { margin: 3px 0; }
footer { margin-top: 18px; color: var(--muted); font-size: 12px; }
@page { size: A4; margin: 12mm; }
@media print { main { padding: 0; max-width: none; } body { font-size: 11.5px; } h2 { margin-top: 12px; } }
`;

export function renderHtml(outcome: DemoOutcome, version: string): string {
  const m = model(outcome, version);
  const e = escapeHtml;
  const verdictRows = m.verdictRows
    .map(({ verdict, ids }) => `<tr><td>${badge(verdict)}</td><td>${ids.length > 0 ? e(ids.join(", ")) : EMPTY}</td><td class="num">${ids.length}</td></tr>`)
    .join("\n");
  const comparisonRows = m.comparison.rows
    .map(
      (r) =>
        `<tr><th scope="row">${e(r.id)}</th><td>${badge(r.expected)}</td><td>${badge(r.observed)}</td><td>${r.match ? "yes" : '<span class="mismatch">NO</span>'}</td><td>${e(r.classification ? detail(r.classification, m.first.allowedDelayMs) : "not seen")}</td></tr>`,
    )
    .join("\n");
  const meanings = m.verdictRows
    .filter(({ ids }) => ids.length > 0)
    .map(({ verdict, ids }) => `<li><strong>${e(VERDICT_MEANING[verdict].label)} (${e(ids.join(", "))}).</strong> ${e(VERDICT_MEANING[verdict].business)}</li>`)
    .join("\n");

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${e(m.title)}</title>
<style>${CSS}</style>
</head>
<body>
<main>
<h1>${e(m.title)}</h1>
<p class="note"><strong>Synthetic demonstration data.</strong> No real lead, client or patient data is used.</p>
<dl class="facts">
<dt>Question</dt><dd>Did every lead from the web form reach the CRM exactly once?</dd>
<dt>Scenario</dt><dd>${e(m.scenarioName)}</dd>
<dt>Data as of</dt><dd>${e(m.asOf)}</dd>
<dt>Allowed delay</dt><dd>${e(m.window)}</dd>
<dt>Inputs</dt><dd>${m.sourceCount} form submissions, ${m.destinationCount} CRM records</dd>
<dt>Tool</dt><dd>silent-handoff ${e(m.version)}</dd>
</dl>
<p class="result ${m.pass ? "pass" : "fail"}" role="status">${e(m.headline)}</p>
<p>${e(m.summary)}</p>
<table>
<caption>Verdicts</caption>
<thead><tr><th scope="col">Verdict</th><th scope="col">Leads</th><th scope="col" class="num">Count</th></tr></thead>
<tbody>
${verdictRows}
</tbody>
</table>
<h2>Expected vs observed</h2>
<table>
<caption>One row per lead ID, from run 1</caption>
<thead><tr><th scope="col">Lead</th><th scope="col">Expected</th><th scope="col">Observed</th><th scope="col">Match</th><th scope="col">Evidence</th></tr></thead>
<tbody>
${comparisonRows}
</tbody>
</table>
<ul>
${[...m.runLines, m.orderLine].map((l) => `<li>${e(l)}</li>`).join("\n")}
</ul>
<h2>What each verdict means for your business</h2>
<ul>
${meanings}
</ul>
<h2>How the check works</h2>
<ol>
${HOW_IT_WORKS.map((l) => `<li>${e(l)}</li>`).join("\n")}
</ol>
<h2>Limits</h2>
<ul>
${LIMITS.map((l) => `<li>${e(l)}</li>`).join("\n")}
</ul>
<footer>Generated by silent-handoff ${e(m.version)} from the bundled synthetic scenario.</footer>
</main>
</body>
</html>
`;
}

export const REPORT_FILES = { markdown: "sample-report.md", html: "sample-report.html" } as const;

export async function writeReports(outcome: DemoOutcome, outDir: string, version: string): Promise<string[]> {
  await mkdir(outDir, { recursive: true });
  const md = join(outDir, REPORT_FILES.markdown);
  const html = join(outDir, REPORT_FILES.html);
  await writeFile(md, renderMarkdown(outcome, version));
  await writeFile(html, renderHtml(outcome, version));
  return [md, html];
}
