/**
 * Terminal output built for reading on screen and recording on video.
 * Every state is spelled out in words and symbols, so nothing depends on
 * color alone, and colors switch off for pipes, NO_COLOR and --no-color.
 */

import type { DemoOutcome, DemoRun } from "../demo.ts";
import { detail, formatDuration, VERDICT_MEANING, VERDICT_ORDER } from "../explain.ts";
import { idsByVerdict, VERDICTS, type ReconcileResult, type Verdict } from "../reconcile.ts";

const CODES = {
  bold: [1, 22],
  dim: [2, 22],
  red: [31, 39],
  green: [32, 39],
  yellow: [33, 39],
  blue: [34, 39],
  magenta: [35, 39],
  cyan: [36, 39],
  inverse: [7, 27],
} as const;
type Style = keyof typeof CODES;

export interface Painter {
  readonly enabled: boolean;
  paint(text: string, ...styles: Style[]): string;
}

export function painter(enabled: boolean): Painter {
  return {
    enabled,
    paint(text, ...styles) {
      if (!enabled || styles.length === 0) return text;
      return styles.reduce((t, s) => `\u001b[${CODES[s][0]}m${t}\u001b[${CODES[s][1]}m`, text);
    },
  };
}

/** Decide on color: explicit flag, then NO_COLOR / FORCE_COLOR, then whether stdout is a terminal. */
export function shouldColor(flag: boolean | undefined, env: NodeJS.ProcessEnv, isTty: boolean): boolean {
  if (flag !== undefined) return flag;
  if (env["NO_COLOR"] !== undefined && env["NO_COLOR"] !== "") return false;
  const force = env["FORCE_COLOR"];
  if (force === "0" || force === "false") return false;
  if (force !== undefined) return true;
  return isTty;
}

const VERDICT_STYLE: Record<Verdict, Style> = {
  clean: "green",
  missing: "red",
  duplicate: "yellow",
  pending: "cyan",
  unexpected: "magenta",
};

const VERDICT_MARK: Record<Verdict, string> = {
  clean: "✔",
  missing: "✖",
  duplicate: "⧉",
  pending: "◷",
  unexpected: "?",
};

const WIDTH = 78;
// Visible width, ignoring ANSI codes. Every symbol used here is single-width.
const visible = (s: string) => s.replace(/\u001b\[\d+m/g, "").length;
const pad = (s: string, n: number) => s + " ".repeat(Math.max(0, n - visible(s)));

function wrap(text: string, width: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    if (line !== "" && line.length + 1 + word.length > width) {
      lines.push(line);
      line = word;
    } else {
      line = line === "" ? word : `${line} ${word}`;
    }
  }
  if (line !== "") lines.push(line);
  return lines;
}

function rule(p: Painter, title: string): string {
  const head = `━━ ${title} `;
  return p.paint(head + "━".repeat(Math.max(3, WIDTH - head.length)), "bold");
}

function verdictCell(p: Painter, v: Verdict | undefined): string {
  if (v === undefined) return p.paint("(none)", "dim");
  return p.paint(v, VERDICT_STYLE[v]);
}

export function formatAsOf(ms: number): string {
  return `${new Date(ms).toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

function countsLine(p: Painter, result: ReconcileResult): string {
  return VERDICTS.map((v) => `${p.paint(String(result.counts[v]), "bold", VERDICT_STYLE[v])} ${v}`).join(p.paint(" · ", "dim"));
}

/** IDs in input order, each colored by its verdict so problems stand out in the raw lists. */
function idStrip(p: Painter, ids: readonly string[], result: ReconcileResult): string {
  const verdictOf = new Map(result.classifications.map((c) => [c.id, c.verdict] as const));
  return ids
    .map((id) => {
      const v = verdictOf.get(id);
      return v === undefined || v === "clean" ? id : p.paint(id, "bold", VERDICT_STYLE[v]);
    })
    .join(" ");
}

export function renderRun(p: Painter, run: DemoRun): string[] {
  const { result, comparison } = run;
  const lines = [
    rule(p, run.title),
    `  ${pad(p.paint("Web form (source)", "dim"), 20)}${idStrip(p, run.source.map((r) => r.id), result)}`,
    `  ${pad(p.paint("CRM (destination)", "dim"), 20)}${idStrip(p, run.destination.map((r) => r.id), result)}`,
    "",
  ];

  if (comparison) {
    lines.push(p.paint(`  ${pad("Lead", 6)}${pad("Expected", 12)}${pad("Observed", 12)}${pad("Result", 11)}Evidence`, "bold"));
    for (const row of comparison.rows) {
      const result_ = row.match ? p.paint("✔ match", "green") : p.paint("✖ MISMATCH", "red", "bold");
      const evidence = row.classification ? detail(row.classification, run.result.allowedDelayMs) : "not seen in either input";
      lines.push(
        `  ${pad(p.paint(row.id, "bold"), 6)}${pad(verdictCell(p, row.expected), 12)}${pad(verdictCell(p, row.observed), 12)}${pad(result_, 11)}${p.paint(evidence, "dim")}`,
      );
    }
    lines.push("");
    const score = `${comparison.matched}/${comparison.total} match expected`;
    lines.push(`  ${p.paint(score, "bold", comparison.pass ? "green" : "red")}${p.paint("  ·  ", "dim")}${countsLine(p, result)}`);
  } else {
    lines.push(p.paint(`  ${pad("Lead", 6)}${pad("Verdict", 14)}Evidence`, "bold"));
    for (const c of result.classifications) {
      const verdict = p.paint(`${VERDICT_MARK[c.verdict]} ${c.verdict}`, VERDICT_STYLE[c.verdict]);
      lines.push(`  ${pad(p.paint(c.id, "bold"), 6)}${pad(verdict, 14)}${p.paint(detail(c, result.allowedDelayMs), "dim")}`);
    }
    lines.push("", `  ${countsLine(p, result)}`);
  }
  return lines;
}

export function renderMeanings(p: Painter, result: ReconcileResult): string[] {
  const grouped = idsByVerdict(result);
  const lines = [p.paint("  What it means for the business", "bold")];
  for (const v of VERDICT_ORDER) {
    const ids = grouped[v];
    if (ids.length === 0) continue;
    const heading = `${VERDICT_MARK[v]} ${VERDICT_MEANING[v].label.toUpperCase()}`;
    lines.push(`  ${p.paint(heading, "bold", VERDICT_STYLE[v])}  ${p.paint(ids.join(" "), "bold")}`);
    for (const text of wrap(VERDICT_MEANING[v].business, WIDTH - 6)) lines.push(`    ${text}`);
  }
  return lines;
}

export function summarySentence(result: ReconcileResult): string {
  const { missing, duplicate, unexpected, pending } = result.counts;
  const total = result.classifications.length;
  const failed = missing + duplicate;
  const parts = [
    failed === 0
      ? `No lead failed silently out of ${total}.`
      : `${failed} of ${total} leads failed silently (${missing} missing, ${duplicate} duplicated).`,
  ];
  if (pending > 0) parts.push(`${pending} still in flight.`);
  if (unexpected > 0) {
    // Count records, not IDs: one unknown ID written twice is two stray CRM records.
    const records = result.classifications.filter((c) => c.verdict === "unexpected").reduce((sum, c) => sum + c.destinationCount, 0);
    parts.push(`${records} CRM record${records === 1 ? "" : "s"} with no form submission.`);
  }
  return parts.join(" ");
}

/** Quote a value for a POSIX shell command line. */
export function shellQuote(value: string): string {
  return /^[A-Za-z0-9_./:@%+=-]+$/.test(value) ? value : `'${value.replace(/'/g, "'\\''")}'`;
}

/** The command that replays this exact demo run, including a custom scenario. */
export function replayCommand(seed: number, scenarioArg?: string): string {
  const scenario = scenarioArg === undefined ? "" : ` --scenario ${shellQuote(scenarioArg)}`;
  return `npm run demo --${scenario} --seed ${seed}`;
}

export function renderDemo(outcome: DemoOutcome, p: Painter, scenarioArg?: string): string[] {
  const { scenario, runs } = outcome;
  const [first, second] = runs;
  const inner = WIDTH - 2;
  const boxLine = (s: string) => `│${pad(`  ${s}`, inner)}│`;
  const lines = [
    `╭${"─".repeat(inner)}╮`,
    boxLine(p.paint("SILENT HANDOFF CHECK", "bold")),
    boxLine("Did every lead from the web form reach the CRM exactly once?"),
    `╰${"─".repeat(inner)}╯`,
    `  ${pad(p.paint("Scenario", "dim"), 11)}${scenario.name}`,
    `  ${pad(p.paint("Data", "dim"), 11)}synthetic · as of ${formatAsOf(scenario.asOfMs)} · allowed delay ${formatDuration(scenario.allowedDelayMs)}`,
    "",
    ...renderRun(p, first),
    "",
    ...renderRun(p, second),
    "",
    rule(p, "Verdict"),
  ];

  const check = (ok: boolean) => (ok ? p.paint("✔ PASS", "green", "bold") : p.paint("✖ FAIL", "red", "bold"));
  if (first.comparison && second.comparison) {
    lines.push(
      `  ${pad(check(first.comparison.pass && second.comparison.pass), 9)}${pad("Expected vs observed", 24)}run 1 ${first.comparison.matched}/${first.comparison.total} · run 2 ${second.comparison.matched}/${second.comparison.total}`,
    );
  }
  lines.push(
    `  ${pad(check(outcome.orderIndependent), 9)}${pad("Order independence", 24)}${outcome.orderIndependent ? "same verdict for every lead after shuffling" : "shuffling changed at least one verdict"}`,
    "",
    ...renderMeanings(p, first.result),
    "",
    `  ${p.paint(outcome.pass ? " PASS " : " FAIL ", "bold", "inverse", outcome.pass ? "green" : "red")}  ${summarySentence(first.result)}`,
    p.paint(`  Replay this exact shuffle: ${replayCommand(outcome.seed, scenarioArg)}`, "dim"),
  );
  return lines;
}
