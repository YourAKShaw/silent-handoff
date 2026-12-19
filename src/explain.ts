/**
 * Plain-English wording and expected-vs-observed comparison, shared by the
 * terminal output and the written report so both always say the same thing.
 */

import { compareIds, type Classification, type ReconcileResult, type Verdict } from "./reconcile.ts";

export interface VerdictMeaning {
  readonly label: string;
  /** What a business owner should take from this verdict. */
  readonly business: string;
}

export const VERDICT_MEANING: Readonly<Record<Verdict, VerdictMeaning>> = {
  clean: {
    label: "Clean",
    business: "Arrived once, as it should. Nothing to do.",
  },
  missing: {
    label: "Missing",
    business: "Someone filled in your form, but their details never reached your CRM. Nobody will call them back, and nobody will know they asked.",
  },
  duplicate: {
    label: "Duplicate",
    business: "The same lead was written twice, usually by a retry. Two people may call the same prospect, and lead counts and ad reports are inflated.",
  },
  pending: {
    label: "Pending",
    business: "Still inside the normal delay. Not a problem yet: check again after the window closes. If it still has not arrived, it is missing.",
  },
  unexpected: {
    label: "Unexpected",
    business: "A CRM record with no matching form submission. Often manual entry, test data or a second source; worth knowing where it came from.",
  },
};

/** Report order: problems first, then the in-flight lead, then the healthy ones. */
export const VERDICT_ORDER: readonly Verdict[] = ["missing", "duplicate", "unexpected", "pending", "clean"];

/** "45 s", "6 min", "1 h 10 min", "2 d 3 h". */
export function formatDuration(ms: number): string {
  const totalSeconds = Math.round(ms / 1000);
  if (totalSeconds < 60) return `${totalSeconds} s`;
  const totalMinutes = Math.round(totalSeconds / 60);
  if (totalMinutes < 60) return `${totalMinutes} min`;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours < 24) return minutes === 0 ? `${hours} h` : `${hours} h ${minutes} min`;
  const days = Math.floor(hours / 24);
  const restHours = hours % 24;
  return restHours === 0 ? `${days} d` : `${days} d ${restHours} h`;
}

function times(n: number): string {
  return n === 1 ? "once" : `${n} times`;
}

/** Short evidence for a single classification, sized for a terminal column. */
export function detail(c: Classification, allowedDelayMs: number): string {
  const age = c.ageMs === undefined ? "" : formatDuration(c.ageMs);
  const window = formatDuration(allowedDelayMs);
  switch (c.verdict) {
    case "clean":
      return "In the CRM once";
    case "duplicate":
      return `In the CRM ${times(c.destinationCount)}`;
    case "missing":
      return `Not in the CRM after ${age} (window ${window})`;
    case "pending":
      return `Not in the CRM yet, ${age} in (window ${window})`;
    case "unexpected":
      return `In the CRM ${times(c.destinationCount)}, no form submission`;
  }
}

export interface ComparisonRow {
  readonly id: string;
  readonly expected?: Verdict;
  readonly observed?: Verdict;
  readonly match: boolean;
  readonly classification?: Classification;
}

export interface Comparison {
  readonly rows: readonly ComparisonRow[];
  readonly matched: number;
  readonly total: number;
  readonly pass: boolean;
}

/**
 * Compare observed verdicts with expected ones. Every ID on either side gets
 * a row, so an ID the check never saw, or one the scenario forgot, is a
 * mismatch rather than silently ignored.
 */
export function compareWithExpected(result: ReconcileResult, expected: ReadonlyMap<string, Verdict>): Comparison {
  const observed = new Map(result.classifications.map((c) => [c.id, c] as const));
  const ids = [...new Set([...observed.keys(), ...expected.keys()])].sort(compareIds);
  const rows = ids.map((id): ComparisonRow => {
    const classification = observed.get(id);
    const want = expected.get(id);
    return {
      id,
      ...(want === undefined ? {} : { expected: want }),
      ...(classification === undefined ? {} : { observed: classification.verdict, classification }),
      match: want !== undefined && classification !== undefined && want === classification.verdict,
    };
  });
  const matched = rows.filter((r) => r.match).length;
  return { rows, matched, total: rows.length, pass: matched === rows.length };
}
