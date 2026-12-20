import type { CognitiveRecord, Domain, TaskKind } from "@/lib/types";
import { TASK_INFO } from "@/lib/tasks";

export interface DomainTrend {
  domain: Domain;
  label: string;
  observations: number;
  baselineAccuracy: number | null;
  recentAccuracy: number | null;
  accuracyChangePp: number | null;
  baselineResponseMs: number | null;
  recentResponseMs: number | null;
  responseChangeMs: number | null;
  status: "insufficient_data" | "descriptive_only" | "mixed" | "up" | "down";
  note: string;
}

export function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

export function getTaskAccuracy(records: CognitiveRecord[], kind: TaskKind): number | null {
  const items = records.filter((record) => record.kind === kind && record.mode === "assessment");
  if (!items.length) return null;
  return median(items.slice(-3).map((record) => record.accuracyPct));
}

export function buildDomainTrends(records: CognitiveRecord[]): DomainTrend[] {
  const domains = Object.values(TASK_INFO).map((info) => info.domain);
  return domains.map((domain) => {
    const items = records.filter((r) => r.mode === "assessment" && r.domain === domain).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const label = Object.values(TASK_INFO).find((info) => info.domain === domain)?.title ?? domain;
    if (items.length < 6) {
      return { domain, label, observations: items.length, baselineAccuracy: null, recentAccuracy: items.length ? median(items.slice(-3).map((r) => r.accuracyPct)) : null, accuracyChangePp: null, baselineResponseMs: null, recentResponseMs: items.length ? median(items.slice(-3).map((r) => r.medianResponseMs)) : null, responseChangeMs: null, status: items.length ? "descriptive_only" : "insufficient_data", note: items.length ? `Exploratory only: ${6 - items.length} more sessions are needed for a non-overlapping 3-versus-3 comparison.` : "No assessment data yet." };
    }
    const baseline = items.slice(0, 3);
    const recent = items.slice(-3);
    const baselineDays = new Set(baseline.map((r) => r.createdAt.slice(0, 10)));
    const recentDays = new Set(recent.map((r) => r.createdAt.slice(0, 10)));
    const dayBlocksOverlap = [...baselineDays].some((day) => recentDays.has(day));
    if (baselineDays.size < 3 || recentDays.size < 3 || dayBlocksOverlap) {
      return { domain, label, observations: items.length, baselineAccuracy: null, recentAccuracy: median(recent.map((r) => r.accuracyPct)), accuracyChangePp: null, baselineResponseMs: null, recentResponseMs: median(recent.map((r) => r.medianResponseMs)), responseChangeMs: null, status: "descriptive_only", note: "Six or more sessions exist, but the initial and recent three-session blocks must each span three distinct, non-overlapping calendar days. Same-day or overlapping blocks are not treated as independent progress evidence." };
    }
    const baselineAccuracy = median(baseline.map((r) => r.accuracyPct));
    const recentAccuracy = median(recent.map((r) => r.accuracyPct));
    const baselineResponseMs = median(baseline.map((r) => r.medianResponseMs));
    const recentResponseMs = median(recent.map((r) => r.medianResponseMs));
    const accuracyChangePp = recentAccuracy - baselineAccuracy;
    const responseChangeMs = recentResponseMs - baselineResponseMs;
    let status: DomainTrend["status"] = "mixed";
    let note = "Changes are descriptive, not proof of a reliable cognitive change. Repeat with unfamiliar items and similar device conditions.";
    if (accuracyChangePp >= 5 && responseChangeMs <= 0) { status = "up"; note = "Accuracy is higher and median response time is no slower in the latest three sessions. This is a promising within-person pattern, not a clinically validated change."; }
    else if (accuracyChangePp <= -5 && responseChangeMs >= 0) { status = "down"; note = "Accuracy is lower and median response time is no faster in the latest three sessions. Check fatigue, sleep, stress and testing conditions before interpreting."; }
    return { domain, label, observations: items.length, baselineAccuracy, recentAccuracy, accuracyChangePp, baselineResponseMs, recentResponseMs, responseChangeMs, status, note };
  });
}

export function recommendTraining(records: CognitiveRecord[]): { kind: TaskKind; reason: string } {
  const assessmentRecords = records.filter((r) => r.mode === "assessment");
  const trainingRecords = records.filter((r) => r.mode === "training");
  const kinds: TaskKind[] = ["stroop", "nback", "spatial", "logic", "arithmetic"];

  // Only use a within-task decline pattern; do not rank raw percentages across different tasks.
  const declining = buildDomainTrends(records).filter((trend) => trend.status === "down");
  if (declining.length) {
    const declineDomains = new Set(declining.map((trend) => trend.domain));
    const candidates = kinds.map((kind) => ({
      kind,
      lastAssessment: assessmentRecords.filter((r) => r.kind === kind).at(-1)?.createdAt ?? "",
      count: trainingRecords.filter((r) => r.kind === kind).length
    })).filter((item) => declineDomains.has(TASK_INFO[item.kind].domain)).sort((a, b) => a.lastAssessment.localeCompare(b.lastAssessment));
    if (candidates.length) return { kind: candidates[0].kind, reason: `A descriptive within-task decline pattern was flagged for ${TASK_INFO[candidates[0].kind].title}. Revisit it under similar conditions; this is not evidence of a brain problem or a diagnosis.` };
  }

  // Otherwise balance practice by session counts, not by comparing unlike task scores.
  const candidates = kinds.map((kind) => ({
    kind,
    trainingCount: trainingRecords.filter((r) => r.kind === kind).length,
    assessmentCount: assessmentRecords.filter((r) => r.kind === kind).length,
    lastTraining: trainingRecords.filter((r) => r.kind === kind).at(-1)?.createdAt ?? ""
  })).sort((a, b) => a.trainingCount - b.trainingCount || a.assessmentCount - b.assessmentCount || a.lastTraining.localeCompare(b.lastTraining));
  const chosen = candidates[0];
  return { kind: chosen.kind, reason: `Balanced practice: this task has the fewest prior training sessions (and is among the least repeatedly assessed). This recommendation fills coverage gaps; it does not label the domain as a weakness.` };
}

export function overallSummary(records: CognitiveRecord[]) {
  const assessments = records.filter((r) => r.mode === "assessment");
  const latest = assessments.at(-1);
  return {
    assessmentCount: assessments.length,
    trainingCount: records.filter((r) => r.mode === "training").length,
    checkinCount: records.filter((r) => r.mode === "checkin").length,
    latestAssessmentAt: latest?.createdAt ?? null,
    latestAccuracy: latest?.accuracyPct ?? null,
    latestResponseMs: latest?.medianResponseMs ?? null,
    latestKind: latest?.kind ?? null
  };
}
