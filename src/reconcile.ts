/**
 * Core reconciliation: compare what a web form sent (the source) with what
 * reached the CRM (the destination) and classify every lead ID.
 *
 * The function is pure. It counts records per ID and sorts its output, so the
 * order of either input can never change the result.
 */

export const VERDICTS = ["clean", "missing", "duplicate", "pending", "unexpected"] as const;
export type Verdict = (typeof VERDICTS)[number];

export interface SourceRecord {
  /** Lead ID as the form assigned it. Unique within the source. */
  readonly id: string;
  /** When the lead submitted the form (ISO-8601 with a time zone). */
  readonly submittedAt: string;
}

export interface DestinationRecord {
  /** Lead ID as stored in the CRM. May repeat when a retry wrote it twice. */
  readonly id: string;
  /** When the CRM stored the record, if known. Informational only. */
  readonly receivedAt?: string;
}

export interface ReconcileOptions {
  /** The moment the check represents, in epoch milliseconds. */
  readonly asOfMs: number;
  /** How long a lead may take to reach the destination before it counts as missing. */
  readonly allowedDelayMs: number;
}

export interface Classification {
  readonly id: string;
  readonly verdict: Verdict;
  /** Times the ID appears in the source (0 or 1). */
  readonly sourceCount: number;
  /** Times the ID appears in the destination. */
  readonly destinationCount: number;
  /** Milliseconds between submission and `asOf`, when the ID is in the source. */
  readonly ageMs?: number;
}

export interface ReconcileResult {
  readonly asOfMs: number;
  readonly allowedDelayMs: number;
  /** One entry per distinct ID, sorted by ID. */
  readonly classifications: readonly Classification[];
  readonly counts: Readonly<Record<Verdict, number>>;
}

/** Raised when the inputs break an invariant the classification relies on. */
export class ReconcileInputError extends Error {
  override readonly name = "ReconcileInputError";
}

const idCollator = new Intl.Collator("en", { numeric: true, sensitivity: "variant" });

/** Deterministic ID order: numeric-aware, locale fixed to "en". */
export function compareIds(a: string, b: string): number {
  return idCollator.compare(a, b) || (a < b ? -1 : a > b ? 1 : 0);
}

export function reconcile(
  source: readonly SourceRecord[],
  destination: readonly DestinationRecord[],
  options: ReconcileOptions,
): ReconcileResult {
  const { asOfMs, allowedDelayMs } = options;
  if (!Number.isFinite(asOfMs)) throw new ReconcileInputError("asOf must be a valid time");
  if (!Number.isFinite(allowedDelayMs) || allowedDelayMs < 0) {
    throw new ReconcileInputError("allowed delay must be zero or more milliseconds");
  }

  const submitted = new Map<string, number>();
  for (const record of source) {
    if (submitted.has(record.id)) {
      throw new ReconcileInputError(
        `source ID ${record.id} appears more than once; each form submission needs a unique ID`,
      );
    }
    const submittedMs = Date.parse(record.submittedAt);
    if (Number.isNaN(submittedMs)) {
      throw new ReconcileInputError(`source ID ${record.id} has an invalid submittedAt`);
    }
    if (submittedMs > asOfMs) {
      throw new ReconcileInputError(
        `source ID ${record.id} was submitted after asOf; check the clock or the asOf value`,
      );
    }
    submitted.set(record.id, submittedMs);
  }

  const arrived = new Map<string, number>();
  for (const record of destination) {
    arrived.set(record.id, (arrived.get(record.id) ?? 0) + 1);
  }

  const ids = [...new Set([...submitted.keys(), ...arrived.keys()])].sort(compareIds);
  const counts: Record<Verdict, number> = { clean: 0, missing: 0, duplicate: 0, pending: 0, unexpected: 0 };

  const classifications = ids.map((id): Classification => {
    const submittedMs = submitted.get(id);
    const destinationCount = arrived.get(id) ?? 0;

    let classification: Classification;
    if (submittedMs === undefined) {
      classification = { id, verdict: "unexpected", sourceCount: 0, destinationCount };
    } else {
      const ageMs = asOfMs - submittedMs;
      const verdict: Verdict =
        destinationCount > 1
          ? "duplicate"
          : destinationCount === 1
            ? "clean"
            : ageMs <= allowedDelayMs
              ? "pending"
              : "missing";
      classification = { id, verdict, sourceCount: 1, destinationCount, ageMs };
    }
    counts[classification.verdict] += 1;
    return classification;
  });

  return { asOfMs, allowedDelayMs, classifications, counts };
}

/** Group IDs by verdict, each list sorted. Handy for comparing with expectations. */
export function idsByVerdict(result: ReconcileResult): Record<Verdict, string[]> {
  const grouped: Record<Verdict, string[]> = { clean: [], missing: [], duplicate: [], pending: [], unexpected: [] };
  for (const c of result.classifications) grouped[c.verdict].push(c.id);
  return grouped;
}

/** True when two results classify every ID the same way. */
export function sameClassifications(a: ReconcileResult, b: ReconcileResult): boolean {
  if (a.classifications.length !== b.classifications.length) return false;
  return a.classifications.every((c, i) => {
    const other = b.classifications[i];
    return (
      other !== undefined &&
      other.id === c.id &&
      other.verdict === c.verdict &&
      other.destinationCount === c.destinationCount
    );
  });
}
