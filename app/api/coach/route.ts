import { NextResponse } from "next/server";
import OpenAI from "openai";
import { createClient } from "@supabase/supabase-js";

export const runtime = "nodejs";
export const maxDuration = 30;

type SafeAssessment = { date: string; kind: string; accuracyPct: number; medianResponseMs: number; difficulty: number; trialCount: number };
type SafeCheckin = { date: string; sleepHours: number; focus: number; stress: number; fatigue: number; activity: string };
type SafeTrend = { domain: string; observations: number; baselineAccuracy: number | null; recentAccuracy: number | null; accuracyChangePp: number | null; status: string };

function isFiniteNumber(value: unknown): value is number { return typeof value === "number" && Number.isFinite(value); }
function sanitizeSummary(input: unknown): { assessments: SafeAssessment[]; checkins: SafeCheckin[]; trends: SafeTrend[] } | null {
  if (!input || typeof input !== "object") return null;
  const obj = input as Record<string, unknown>;
  if (!Array.isArray(obj.assessments) || !Array.isArray(obj.checkins)) return null;
  if (obj.assessments.length > 25 || obj.checkins.length > 14) return null;
  const assessments: SafeAssessment[] = [];
  for (const item of obj.assessments) {
    if (!item || typeof item !== "object") return null;
    const r = item as Record<string, unknown>;
    if (typeof r.date !== "string" || typeof r.kind !== "string" || !isFiniteNumber(r.accuracyPct) || !isFiniteNumber(r.medianResponseMs) || !isFiniteNumber(r.difficulty) || !isFiniteNumber(r.trialCount)) return null;
    assessments.push({ date: r.date.slice(0, 10), kind: r.kind.slice(0, 40), accuracyPct: Math.max(0, Math.min(100, r.accuracyPct)), medianResponseMs: Math.max(0, Math.min(120_000, r.medianResponseMs)), difficulty: Math.max(0, Math.min(5, r.difficulty)), trialCount: Math.max(0, Math.min(100, r.trialCount)) });
  }
  const checkins: SafeCheckin[] = [];
  for (const item of obj.checkins) {
    if (!item || typeof item !== "object") return null;
    const r = item as Record<string, unknown>;
    if (typeof r.date !== "string" || !isFiniteNumber(r.sleepHours) || !isFiniteNumber(r.focus) || !isFiniteNumber(r.stress) || !isFiniteNumber(r.fatigue) || typeof r.activity !== "string") return null;
    checkins.push({ date: r.date.slice(0, 10), sleepHours: Math.max(0, Math.min(24, r.sleepHours)), focus: Math.max(1, Math.min(10, r.focus)), stress: Math.max(1, Math.min(10, r.stress)), fatigue: Math.max(1, Math.min(10, r.fatigue)), activity: r.activity.slice(0, 20) });
  }
  const trends: SafeTrend[] = [];
  const trendInput = Array.isArray(obj.trends) ? obj.trends : [];
  if (trendInput.length > 5) return null;
  const isNullableNumber = (value: unknown) => value === null || isFiniteNumber(value);
  for (const item of trendInput) {
    if (!item || typeof item !== "object") return null;
    const t = item as Record<string, unknown>;
    if (typeof t.domain !== "string" || !isFiniteNumber(t.observations) || !isNullableNumber(t.baselineAccuracy) || !isNullableNumber(t.recentAccuracy) || !isNullableNumber(t.accuracyChangePp) || typeof t.status !== "string") return null;
    trends.push({
      domain: t.domain.slice(0, 40),
      observations: Math.max(0, Math.min(500, t.observations)),
      baselineAccuracy: t.baselineAccuracy === null ? null : Math.max(0, Math.min(100, t.baselineAccuracy as number)),
      recentAccuracy: t.recentAccuracy === null ? null : Math.max(0, Math.min(100, t.recentAccuracy as number)),
      accuracyChangePp: t.accuracyChangePp === null ? null : Math.max(-100, Math.min(100, t.accuracyChangePp as number)),
      status: t.status.slice(0, 30)
    });
  }
  return { assessments, checkins, trends };
}

export async function POST(request: Request) {
  try {
    const authorization = request.headers.get("authorization") ?? "";
    const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
    if (!token) return NextResponse.json({ error: "Sign in is required." }, { status: 401 });
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!supabaseUrl || !supabaseAnonKey) return NextResponse.json({ error: "Supabase is not configured." }, { status: 500 });
    const authClient = createClient(supabaseUrl, supabaseAnonKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: { user }, error: authError } = await authClient.auth.getUser(token);
    if (authError || !user) return NextResponse.json({ error: "Your session is invalid. Please sign in again." }, { status: 401 });

    const contentLength = Number(request.headers.get("content-length") ?? "0");
    if (contentLength > 20_000) return NextResponse.json({ error: "The analysis payload is too large." }, { status: 413 });
    const body = await request.json() as { summary?: unknown };
    const safe = sanitizeSummary(body.summary);
    if (!safe || safe.assessments.length === 0) return NextResponse.json({ error: "Complete at least one assessment before requesting a review." }, { status: 400 });
    if (!process.env.OPENAI_API_KEY) return NextResponse.json({ error: "The server has no OPENAI_API_KEY configured." }, { status: 503 });

    const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    const result = await openai.responses.create({
      model: process.env.OPENAI_MODEL || "gpt-6.3-astra",
      store: false,
      max_output_tokens: 900,
      instructions: [
        "You are NeuroForge's evidence-conscious cognitive performance coach.",
        "Analyze only the numeric and categorical observations supplied. Do not diagnose, infer IQ, brain age, brain structure, neurotransmitters, ADHD, neurological disease, or brain plasticity.",
        "Clearly separate: (1) measured observations, (2) cautious hypotheses, (3) practical next steps, and (4) limitations.",
        "Do not claim causation from self-reported sleep, stress, fatigue, focus or activity. Describe associations only, and only when the number of observations makes that reasonable.",
        "Warn about practice effects, device latency, task differences, small samples and day-to-day variability. Do not compare different task domains as if they share a scale.",
        "If data are insufficient, say so directly. Avoid medical advice, supplements, diagnoses, exaggerated promises, and fabricated scientific citations.",
        "Use a concise, direct tone. Recommend sustainable sleep, exercise, deliberate learning and focused practice only as general evidence-informed habits, not guaranteed brain enhancement."
      ].join(" "),
      input: JSON.stringify(safe)
    });
    const advice = result.output_text?.trim();
    if (!advice) return NextResponse.json({ error: "The AI model returned an empty response." }, { status: 502 });
    return NextResponse.json({ advice });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unexpected server error.";
    return NextResponse.json({ error: `AI coach unavailable: ${message}` }, { status: 500 });
  }
}
