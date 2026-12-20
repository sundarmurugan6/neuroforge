"use client";

import { useEffect, useMemo, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import AssessmentRunner from "@/components/AssessmentRunner";
import { buildDomainTrends, overallSummary, recommendTraining } from "@/lib/analytics";
import { createOrUnlockVault, loadEncryptedRecords, saveEncryptedRecord } from "@/lib/crypto-vault";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";
import { TASK_INFO } from "@/lib/tasks";
import type { CognitiveRecord, TaskKind } from "@/lib/types";

type View = "overview" | "assess" | "train" | "trends" | "coach" | "privacy";

const TASKS: TaskKind[] = ["stroop", "nback", "spatial", "logic", "arithmetic"];
const EMPTY_CONTEXT = { sleepHours: 7.5, focus: 5, stress: 5, fatigue: 5, activity: "moderate" as "low" | "moderate" | "high" };

export default function NeuroForgeApp() {
  const configured = isSupabaseConfigured();
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authMode, setAuthMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [vaultPassphrase, setVaultPassphrase] = useState("");
  const [vaultKey, setVaultKey] = useState<CryptoKey | null>(null);
  const [records, setRecords] = useState<CognitiveRecord[]>([]);
  const [view, setView] = useState<View>("overview");
  const [runner, setRunner] = useState<{ kind: TaskKind; mode: "assessment" | "training"; difficulty: number } | null>(null);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [coachText, setCoachText] = useState("");
  const [context, setContext] = useState(EMPTY_CONTEXT);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    if (!configured) { setAuthReady(true); return; }
    const supabase = getSupabase();
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setAuthReady(true);
    }).catch(() => setAuthReady(true));
    const { data: listener } = supabase.auth.onAuthStateChange((event, nextSession) => {
      setSession(nextSession);
      if (event === "SIGNED_OUT" || event === "SIGNED_IN") {
        setVaultKey(null);
        setRecords([]);
        setMessage("");
        setError("");
      }
    });
    return () => listener.subscription.unsubscribe();
  }, [configured]);

  useEffect(() => {
    const handler = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", handler);
    return () => window.removeEventListener("beforeinstallprompt", handler);
  }, []);

  const trends = useMemo(() => buildDomainTrends(records), [records]);
  const summary = useMemo(() => overallSummary(records), [records]);
  const recommendation = useMemo(() => recommendTraining(records), [records]);
  const unlocked = Boolean(session && vaultKey);

  async function authenticate() {
    setError(""); setMessage(""); setLoading(true);
    try {
      const supabase = getSupabase();
      if (authMode === "signup") {
        const { data, error: signError } = await supabase.auth.signUp({ email: email.trim(), password });
        if (signError) throw signError;
        if (!data.session) setMessage("Account created. Check your email to confirm the address, then sign in.");
        else setMessage("Account created. Next, create your private vault passphrase.");
      } else {
        const { error: signError } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (signError) throw signError;
      }
    } catch (e) { setError(e instanceof Error ? e.message : "Authentication failed."); }
    finally { setLoading(false); }
  }

  async function unlockVault() {
    if (!session) return;
    setLoading(true); setError(""); setMessage("");
    try {
      const supabase = getSupabase();
      const result = await createOrUnlockVault(supabase, session.user.id, vaultPassphrase);
      setVaultKey(result.key);
      const loaded = await loadEncryptedRecords(supabase, session.user.id, result.key);
      setRecords(loaded);
      setVaultPassphrase("");
      setMessage(result.created ? "Encrypted vault created. Keep your passphrase safe; it cannot be reset by us." : "Private vault unlocked.");
    } catch (e) { setError(e instanceof Error ? e.message : "Could not unlock vault."); }
    finally { setLoading(false); }
  }

  async function completeTask(record: CognitiveRecord) {
    if (!session || !vaultKey) return;
    setRunner(null); setLoading(true); setError(""); setMessage("");
    try {
      await saveEncryptedRecord(getSupabase(), session.user.id, vaultKey, record);
      setRecords((current) => [...current, record].sort((a, b) => a.createdAt.localeCompare(b.createdAt)));
      setMessage(`${record.mode === "assessment" ? "Assessment" : "Training"} saved to your encrypted vault.`);
      setView(record.mode === "assessment" ? "trends" : "train");
    } catch (e) { setError(e instanceof Error ? e.message : "Could not save this session."); }
    finally { setLoading(false); }
  }

  async function saveDailyCheckin() {
    if (!session || !vaultKey) return;
    setLoading(true); setError(""); setMessage("");
    const record: CognitiveRecord = {
      schemaVersion: 1,
      id: crypto.randomUUID(),
      mode: "checkin",
      kind: "spatial",
      domain: "spatial_reasoning",
      createdAt: new Date().toISOString(),
      durationMs: 0,
      difficulty: 0,
      formId: crypto.randomUUID(),
      trialCount: 0,
      correctCount: 0,
      accuracyPct: 0,
      medianResponseMs: 0,
      trials: [],
      metrics: {},
      context: { ...context }
    };
    try {
      await saveEncryptedRecord(getSupabase(), session.user.id, vaultKey, record);
      setRecords((current) => [...current, record].sort((a, b) => a.createdAt.localeCompare(b.createdAt)));
      setMessage("Daily context saved to your encrypted vault.");
    } catch (e) { setError(e instanceof Error ? e.message : "Could not save check-in."); }
    finally { setLoading(false); }
  }

  async function askCoach() {
    if (!session) return;
    setLoading(true); setError(""); setCoachText("");
    try {
      const safeRecords = records.filter((r) => r.mode === "assessment").slice(-25).map((r) => ({
        date: r.createdAt.slice(0, 10), kind: r.kind, accuracyPct: r.accuracyPct,
        medianResponseMs: r.medianResponseMs, difficulty: r.difficulty, trialCount: r.trialCount
      }));
      const checkins = records.filter((r) => r.mode === "checkin" && r.context).slice(-14).map((r) => ({ date: r.createdAt.slice(0, 10), ...r.context }));
      const response = await fetch("/api/coach", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ summary: { assessments: safeRecords, checkins, trends: trends.map((t) => ({ domain: t.domain, observations: t.observations, baselineAccuracy: t.baselineAccuracy, recentAccuracy: t.recentAccuracy, accuracyChangePp: t.accuracyChangePp, status: t.status })) } })
      });
      const payload = await response.json() as { advice?: string; error?: string };
      if (!response.ok) throw new Error(payload.error ?? "AI coach request failed.");
      setCoachText(payload.advice ?? "No analysis was returned.");
    } catch (e) { setError(e instanceof Error ? e.message : "Could not contact the AI coach."); }
    finally { setLoading(false); }
  }

  async function signOut() {
    setVaultKey(null); setRecords([]); setCoachText("");
    await getSupabase().auth.signOut();
  }

  async function deletePrivateData() {
    if (!session) return;
    const confirmed = window.confirm("Permanently delete every encrypted cognitive record and your vault verifier? This cannot be undone. Your login account will remain.");
    if (!confirmed) return;
    setLoading(true); setError(""); setMessage("");
    try {
      const supabase = getSupabase();
      const { error: recordsError } = await supabase.from("cognitive_records").delete().eq("user_id", session.user.id);
      if (recordsError) throw recordsError;
      const { error: vaultError } = await supabase.from("vaults").delete().eq("user_id", session.user.id);
      if (vaultError) throw vaultError;
      setRecords([]); setCoachText(""); setVaultKey(null);
      setMessage("Encrypted data and vault verifier deleted. Your account remains; a fresh vault can be created next time.");
    } catch (e) { setError(e instanceof Error ? e.message : "Could not delete private data."); }
    finally { setLoading(false); }
  }

  async function installApp() {
    if (!installPrompt) return;
    await installPrompt.prompt();
    setInstallPrompt(null);
  }

  if (!configured) return <SetupScreen />;
  if (!authReady) return <LoadingScreen />;
  if (!session) return <AuthScreen email={email} setEmail={setEmail} password={password} setPassword={setPassword} authMode={authMode} setAuthMode={setAuthMode} authenticate={authenticate} loading={loading} error={error} message={message} />;
  if (!vaultKey) return <VaultScreen email={session.user.email ?? "your account"} passphrase={vaultPassphrase} setPassphrase={setVaultPassphrase} unlock={unlockVault} signOut={signOut} loading={loading} error={error} message={message} />;
  if (runner) return <main className="app-shell"><TopBar email={session.user.email ?? ""} onLock={() => setVaultKey(null)} installPrompt={installPrompt} installApp={installApp} /><div className="content narrow"><AssessmentRunner kind={runner.kind} mode={runner.mode} difficulty={runner.difficulty} onComplete={completeTask} onCancel={() => setRunner(null)} /></div></main>;

  return (
    <main className="app-shell">
      <TopBar email={session.user.email ?? ""} onLock={() => setVaultKey(null)} installPrompt={installPrompt} installApp={installApp} />
      <div className="layout">
        <aside className="sidebar">
          <div className="brand"><div className="brand-mark">N</div><div><strong>NEUROFORGE</strong><span>PERSONAL COGNITIVE LAB</span></div></div>
          <nav className="nav-list" aria-label="Main navigation">
            <NavButton active={view === "overview"} onClick={() => setView("overview")} icon="◫" label="Overview" />
            <NavButton active={view === "assess"} onClick={() => setView("assess")} icon="◎" label="Assessments" />
            <NavButton active={view === "train"} onClick={() => setView("train")} icon="↗" label="Training" />
            <NavButton active={view === "trends"} onClick={() => setView("trends")} icon="⌁" label="Analytics" />
            <NavButton active={view === "coach"} onClick={() => setView("coach")} icon="✳" label="AI coach" />
            <NavButton active={view === "privacy"} onClick={() => setView("privacy")} icon="◇" label="Privacy & data" />
          </nav>
          <div className="sidebar-note"><span className="secure-dot" /> Client-side encrypted vault</div>
        </aside>
        <section className="main-panel">
          <header className="page-heading">
            <div><div className="eyebrow">PRIVATE COGNITIVE PERFORMANCE SYSTEM</div><h1>{pageTitle(view)}</h1><p className="muted">Measure what you can observe. Keep interpretation honest.</p></div>
            <div className="heading-actions"><span className="sync-pill"><span className="secure-dot" /> Vault unlocked</span></div>
          </header>
          {error ? <div className="alert error" role="alert">{error}</div> : null}
          {message ? <div className="alert success" role="status">{message}</div> : null}
          {view === "overview" ? <Overview records={records} summary={summary} recommendation={recommendation} context={context} setContext={setContext} saveCheckin={saveDailyCheckin} onAssess={(kind) => { setRunner({ kind, mode: "assessment", difficulty: 2 }); setMessage(""); setError(""); }} onTrain={(kind) => { setRunner({ kind, mode: "training", difficulty: trainingLevel(records, kind) }); setMessage(""); setError(""); }} loading={loading} /> : null}
          {view === "assess" ? <Assessments onStart={(kind) => { setRunner({ kind, mode: "assessment", difficulty: 2 }); setMessage(""); setError(""); }} /> : null}
          {view === "train" ? <Training records={records} recommendation={recommendation} onStart={(kind) => { setRunner({ kind, mode: "training", difficulty: trainingLevel(records, kind) }); setMessage(""); setError(""); }} /> : null}
          {view === "trends" ? <AnalyticsView records={records} trends={trends} /> : null}
          {view === "coach" ? <CoachView loading={loading} coachText={coachText} onAsk={askCoach} count={records.filter((r) => r.mode === "assessment").length} /> : null}
          {view === "privacy" ? <PrivacyView onLock={() => setVaultKey(null)} onSignOut={signOut} onDelete={deletePrivateData} records={records.length} loading={loading} /> : null}
          <footer className="app-footer">NeuroForge is an experimental self-tracking tool, not a medical device or neuropsychological assessment. It does not measure EEG or neural activity.</footer>
        </section>
      </div>
    </main>
  );
}

interface BeforeInstallPromptEvent extends Event { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }>; }

function pageTitle(view: View) { return ({ overview: "Your cognitive overview", assess: "Cognitive assessments", train: "Adaptive training", trends: "Performance analytics", coach: "Research-minded AI coach", privacy: "Privacy & data control" })[view]; }
function trainingLevel(records: CognitiveRecord[], kind: TaskKind) {
  const last = records.filter((r) => r.mode === "training" && r.kind === kind).slice(-3);
  if (last.length >= 2 && last.every((r) => r.accuracyPct >= 85)) return Math.min(3, Math.max(...last.map((r) => r.difficulty)) + 1);
  if (last.length >= 2 && last.every((r) => r.accuracyPct < 60)) return Math.max(1, Math.min(...last.map((r) => r.difficulty)) - 1);
  return last.length ? last[last.length - 1].difficulty : 1;
}

function TopBar({ email, onLock, installPrompt, installApp }: { email: string; onLock: () => void; installPrompt: BeforeInstallPromptEvent | null; installApp: () => void }) {
  return <div className="mobile-topbar"><div className="mobile-brand"><div className="brand-mark">N</div><strong>NEUROFORGE</strong></div><div className="top-actions">{installPrompt ? <button className="ghost-button small" onClick={installApp}>Install app</button> : null}<span className="user-email">{email}</span><button className="ghost-button small" onClick={onLock}>Lock</button></div></div>;
}
function NavButton({ active, onClick, icon, label }: { active: boolean; onClick: () => void; icon: string; label: string }) { return <button className={`nav-button ${active ? "active" : ""}`} onClick={onClick}><span>{icon}</span>{label}</button>; }

function Overview({ records, summary, recommendation, context, setContext, saveCheckin, onAssess, onTrain, loading }: {
  records: CognitiveRecord[]; summary: ReturnType<typeof overallSummary>; recommendation: ReturnType<typeof recommendTraining>; context: typeof EMPTY_CONTEXT;
  setContext: (value: typeof EMPTY_CONTEXT) => void; saveCheckin: () => void; onAssess: (kind: TaskKind) => void; onTrain: (kind: TaskKind) => void; loading: boolean;
}) {
  const [showCheckin, setShowCheckin] = useState(false);
  const last = records.filter((r) => r.mode === "assessment").slice(-5).reverse();
  const domains = buildDomainTrends(records);
  return <div className="dashboard-stack">
    <div className="hero-card"><div><div className="eyebrow teal">YOUR PERSONAL BASELINE</div><h2>Improve the process.<br/><em>Verify the result.</em></h2><p>NeuroForge tracks performance across distinct cognitive tasks. It does not infer brain structure, IQ or neurological health from game scores.</p><button className="primary-button" onClick={() => onAssess("nback")}>Start a quick assessment <span>→</span></button></div><div className="hero-orbit"><div className="orbit-ring ring-one"/><div className="orbit-ring ring-two"/><div className="orbit-core">N<span>+</span></div><small>MEASURE<br/>· TRAIN · REVIEW</small></div></div>
    <div className="stat-grid">
      <StatCard label="Assessments completed" value={String(summary.assessmentCount)} detail="All-time saved sessions" icon="◎" />
      <StatCard label="Training sessions" value={String(summary.trainingCount)} detail="Practice, separate from tests" icon="↗" />
      <StatCard label="Latest task accuracy" value={summary.latestAccuracy === null ? "—" : `${summary.latestAccuracy}%`} detail={summary.latestKind ? TASK_INFO[summary.latestKind].title : "No assessment yet"} icon="⌁" />
      <StatCard label="Latest choice-response time" value={summary.latestResponseMs === null ? "—" : `${summary.latestResponseMs} ms`} detail="Latest task only; not simple reaction time" icon="◷" />
    </div>
    <div className="two-column">
      <section className="card section-card"><div className="section-title"><div><div className="eyebrow">NEXT BEST ACTION</div><h3>Suggested training</h3></div><span className="soft-tag">Adaptive</span></div><div className="recommendation"><div className="recommendation-icon">✳</div><div><strong>{TASK_INFO[recommendation.kind].title}</strong><p>{recommendation.reason}</p><button className="text-button" onClick={() => onTrain(recommendation.kind)}>Start this session →</button></div></div></section>
      <section className="card section-card"><div className="section-title"><div><div className="eyebrow">RECENT SIGNAL</div><h3>Performance domains</h3></div><span className="soft-tag">Raw trends</span></div><div className="domain-mini-list">{domains.map((domain) => <div className="domain-mini" key={domain.domain}><span>{domain.label}</span><strong>{domain.recentAccuracy === null ? "Not tested" : `${Math.round(domain.recentAccuracy)}%`}</strong><span className={`trend-dot ${domain.status}`} /></div>)}</div><p className="microcopy">Domains are not directly comparable to one another. Each task measures a different set of skills.</p></section>
    </div>
    <section className="card section-card"><div className="section-title"><div><div className="eyebrow">CONTEXT, NOT A BRAIN SCAN</div><h3>Daily readiness check-in</h3><p className="muted">Optional self-report. Stored encrypted; it helps explore associations with later task performance.</p></div><button className="ghost-button" onClick={() => setShowCheckin(!showCheckin)}>{showCheckin ? "Close" : "Add check-in"}</button></div>
      {showCheckin ? <div className="checkin-grid">
        <RangeField label="Sleep duration" value={context.sleepHours} min={3} max={12} step={0.5} suffix="h" onChange={(v) => setContext({ ...context, sleepHours: v })}/>
        <RangeField label="Perceived focus" value={context.focus} min={1} max={10} suffix="/10" onChange={(v) => setContext({ ...context, focus: v })}/>
        <RangeField label="Stress" value={context.stress} min={1} max={10} suffix="/10" onChange={(v) => setContext({ ...context, stress: v })}/>
        <RangeField label="Mental fatigue" value={context.fatigue} min={1} max={10} suffix="/10" onChange={(v) => setContext({ ...context, fatigue: v })}/>
        <label className="field-label">Physical activity<select value={context.activity} onChange={(e) => setContext({ ...context, activity: e.target.value as typeof context.activity })}><option value="low">Low</option><option value="moderate">Moderate</option><option value="high">High</option></select></label>
        <div className="checkin-action"><button className="primary-button" onClick={saveCheckin} disabled={loading}>Save encrypted check-in</button></div>
      </div> : <div className="checkin-teaser"><span className="secure-icon">⌑</span><span>Sleep, stress, fatigue and focus are contextual variables—not direct measurements of brain state.</span></div>}
    </section>
    <section className="card section-card"><div className="section-title"><div><div className="eyebrow">RECENT ACTIVITY</div><h3>Latest assessments</h3></div><span className="soft-tag">Encrypted history</span></div>{last.length ? <div className="activity-table">{last.map((r) => <div className="activity-row" key={r.id}><div><strong>{TASK_INFO[r.kind].title}</strong><small>{new Date(r.createdAt).toLocaleString()}</small></div><span>{r.accuracyPct}% accuracy</span><span>{r.medianResponseMs} ms median</span></div>)}</div> : <EmptyState text="No assessments yet. Complete your first task to establish a starting point." />}</section>
  </div>;
}
function StatCard({ label, value, detail, icon }: { label: string; value: string; detail: string; icon: string }) { return <div className="stat-card"><div className="stat-top"><span>{label}</span><i>{icon}</i></div><strong>{value}</strong><small>{detail}</small></div>; }
function RangeField({ label, value, min, max, step = 1, suffix, onChange }: { label: string; value: number; min: number; max: number; step?: number; suffix: string; onChange: (value: number) => void }) { return <label className="range-field"><span>{label}<b>{value}{suffix}</b></span><input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))}/></label>; }

function Assessments({ onStart }: { onStart: (kind: TaskKind) => void }) {
  return <div className="task-grid">{TASKS.map((kind, i) => <TaskCard key={kind} kind={kind} index={i + 1} mode="assessment" onStart={() => onStart(kind)} />)}</div>;
}
function Training({ records, recommendation, onStart }: { records: CognitiveRecord[]; recommendation: ReturnType<typeof recommendTraining>; onStart: (kind: TaskKind) => void }) {
  return <div className="dashboard-stack"><div className="notice-card"><strong>Training scores are not assessment scores.</strong><p>Practice sessions help tune challenge difficulty. They are excluded from progress calculations so practice effects do not masquerade as improvement.</p></div><div className="feature-card"><div><div className="eyebrow teal">PERSONALIZED START</div><h2>{TASK_INFO[recommendation.kind].title}</h2><p>{recommendation.reason}</p><button className="primary-button" onClick={() => onStart(recommendation.kind)}>Start recommended training →</button></div><div className="feature-symbol">✳</div></div><div className="task-grid">{TASKS.map((kind, i) => <TaskCard key={kind} kind={kind} index={i + 1} mode="training" onStart={() => onStart(kind)} />)}</div><p className="microcopy">Adaptive difficulty rule: after at least two recent training sessions, repeated ≥85% accuracy raises the level; repeated below 60% lowers it. This is a game-tuning heuristic, not a validated clinical adaptive algorithm.</p></div>;
}
function TaskCard({ kind, index, mode, onStart }: { kind: TaskKind; index: number; mode: "assessment" | "training"; onStart: () => void }) { return <article className="task-card"><div className="task-card-top"><span className="task-number">0{index}</span><span className="task-time">{TASK_INFO[kind].duration}</span></div><div className="task-icon">{["◉", "⌘", "⌖", "∴", "∑"][index - 1]}</div><h3>{TASK_INFO[kind].title}</h3><p>{TASK_INFO[kind].description}</p><div className="task-card-bottom"><span>{mode === "assessment" ? "Independent measurement" : "Adaptive practice"}</span><button className="round-arrow" onClick={onStart} aria-label={`Start ${TASK_INFO[kind].title}`}>↗</button></div></article>; }

function AnalyticsView({ records, trends }: { records: CognitiveRecord[]; trends: ReturnType<typeof buildDomainTrends> }) {
  const checkins = records.filter((r) => r.mode === "checkin" && r.context);
  const assessmentCount = records.filter((r) => r.mode === "assessment").length;
  return <div className="dashboard-stack"><div className="notice-card"><strong>How to read these numbers</strong><p>NeuroForge shows within-person descriptive statistics only. It does not apply population norms, produce an IQ score, or claim statistically reliable change because the custom tasks have not undergone formal validation and reliability studies.</p></div><div className="analytics-grid">{trends.map((trend) => <article className="card trend-card" key={trend.domain}><div className="trend-head"><div><span className="eyebrow">{trend.domain.replaceAll("_", " ").toUpperCase()}</span><h3>{trend.label}</h3></div><span className={`status-pill ${trend.status}`}>{trend.status.replaceAll("_", " ")}</span></div><div className="trend-values"><div><small>Recent median accuracy</small><strong>{trend.recentAccuracy === null ? "—" : `${Math.round(trend.recentAccuracy)}%`}</strong></div><div><small>Baseline median</small><strong>{trend.baselineAccuracy === null ? "—" : `${Math.round(trend.baselineAccuracy)}%`}</strong></div></div>{trend.accuracyChangePp !== null ? <div className="change-line">Change: <b>{trend.accuracyChangePp > 0 ? "+" : ""}{trend.accuracyChangePp.toFixed(1)} percentage points</b></div> : null}<p>{trend.note}</p><small className="muted">{trend.observations} assessment session(s)</small></article>)}</div><section className="card section-card"><div className="section-title"><div><div className="eyebrow">DATA QUALITY</div><h3>Evidence coverage</h3></div></div><div className="coverage-list"><div><span>Assessment sessions</span><strong>{assessmentCount}</strong></div><div><span>Daily context check-ins</span><strong>{checkins.length}</strong></div><div><span>Domains with 6+ assessment sessions</span><strong>{trends.filter((t) => t.observations >= 6).length} / 5</strong></div></div><p className="microcopy">A 3-session starting block and a separate 3-session recent block are shown only after six assessments in the same task domain. This descriptive split is still not a reliable-change index.</p></section></div>;
}
function CoachView({ loading, coachText, onAsk, count }: { loading: boolean; coachText: string; onAsk: () => void; count: number }) { return <div className="dashboard-stack"><div className="feature-card"><div><div className="eyebrow teal">GPT-6.3 ASTRA · OPTIONAL</div><h2>Interpret the evidence,<br/><em>not your identity.</em></h2><p>The coach receives a compact summary of your last 25 assessment outcomes, recent self-reported check-ins and descriptive trends. Raw encrypted records and your vault passphrase are not sent.</p><button className="primary-button" onClick={onAsk} disabled={loading || count === 0}>{loading ? "Analyzing…" : "Generate personal analysis →"}</button></div><div className="feature-symbol">✳</div></div><div className="notice-card"><strong>External processing disclosure</strong><p>When you request analysis, the selected summary is sent to the OpenAI API over HTTPS. It is not stored by NeuroForge in a separate AI history. OpenAI API data handling is governed by your API account's current data controls and terms. Do not submit sensitive medical details.</p></div>{coachText ? <section className="card coach-output"><div className="eyebrow">PERSONAL PERFORMANCE REVIEW</div><div className="markdown-lite">{coachText.split("\n").map((line, i) => line.trim() ? <p key={i}>{line}</p> : <br key={i}/>)}</div></section> : <EmptyState text={count ? "No AI report generated in this session. Request an analysis when you are ready." : "Complete at least one assessment before requesting an analysis."} />}</div>; }
function PrivacyView({ onLock, onSignOut, onDelete, records, loading }: { onLock: () => void; onSignOut: () => void; onDelete: () => void; records: number; loading: boolean }) { return <div className="dashboard-stack"><div className="privacy-banner"><div className="privacy-lock">◇</div><div><h2>Your records are encrypted before upload.</h2><p>The vault uses a passphrase-derived AES-256-GCM key held only in app memory while unlocked. Supabase stores ciphertext, not readable test results.</p></div></div><div className="card section-card"><h3>Security model</h3><div className="security-list"><div><span>Transport</span><strong>TLS / HTTPS</strong></div><div><span>Cloud storage</span><strong>Provider encryption at rest + RLS</strong></div><div><span>Record encryption</span><strong>AES-256-GCM in browser</strong></div><div><span>Key derivation</span><strong>PBKDF2 · SHA-256 · 600,000 iterations</strong></div><div><span>Plaintext access</span><strong>Only after vault unlock in this browser</strong></div><div><span>Encrypted records loaded</span><strong>{records}</strong></div></div></div><div className="notice-card warning"><strong>Passphrase recovery warning</strong><p>Your vault passphrase is not stored. If you forget it, NeuroForge cannot decrypt your records. Changing your Supabase account password does not recover the vault. Keep the passphrase in a reputable password manager.</p></div><div className="privacy-actions"><button className="danger-button" onClick={onDelete} disabled={loading}>Delete encrypted data</button><button className="ghost-button" onClick={onLock}>Lock encrypted vault</button><button className="danger-button" onClick={onSignOut}>Sign out</button></div></div>; }
function EmptyState({ text }: { text: string }) { return <div className="empty-state"><div>◎</div><p>{text}</p></div>; }

function AuthScreen({ email, setEmail, password, setPassword, authMode, setAuthMode, authenticate, loading, error, message }: {
  email: string; setEmail: (v: string) => void; password: string; setPassword: (v: string) => void; authMode: "signin" | "signup"; setAuthMode: (v: "signin" | "signup") => void; authenticate: () => void; loading: boolean; error: string; message: string;
}) { return <main className="auth-shell"><div className="auth-card"><div className="brand auth-brand"><div className="brand-mark">N</div><div><strong>NEUROFORGE</strong><span>PERSONAL COGNITIVE LAB</span></div></div><div className="eyebrow teal">PRIVATE BY DESIGN</div><h1>{authMode === "signin" ? "Welcome back." : "Create your account."}</h1><p className="muted">Your cognitive records belong to you. Sign in to access your encrypted cloud vault.</p><label className="field-label">Email address<input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com"/></label><label className="field-label">Account password<input type="password" autoComplete={authMode === "signin" ? "current-password" : "new-password"} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 12 characters recommended"/></label>{error ? <div className="alert error">{error}</div> : null}{message ? <div className="alert success">{message}</div> : null}<button className="primary-button full" onClick={authenticate} disabled={loading || !email.trim() || password.length < 8}>{loading ? "Please wait…" : authMode === "signin" ? "Sign in" : "Create account"}</button><button className="text-button centered" onClick={() => { setAuthMode(authMode === "signin" ? "signup" : "signin"); }}>{authMode === "signin" ? "Create a new account" : "Already have an account? Sign in"}</button><div className="auth-foot">Use a unique password. Enable MFA in your Supabase Auth settings after setup.</div></div></main>; }
function VaultScreen({ email, passphrase, setPassphrase, unlock, signOut, loading, error, message }: { email: string; passphrase: string; setPassphrase: (v: string) => void; unlock: () => void; signOut: () => void; loading: boolean; error: string; message: string }) { return <main className="auth-shell"><div className="auth-card"><div className="brand auth-brand"><div className="brand-mark">N</div><div><strong>NEUROFORGE</strong><span>PERSONAL COGNITIVE LAB</span></div></div><div className="vault-symbol">◇</div><div className="eyebrow teal">ENCRYPTED DATA VAULT</div><h1>Unlock your data.</h1><p className="muted">Signed in as {email}. Enter your private vault passphrase. On first use, this creates the encryption key for your data.</p><label className="field-label">Vault passphrase<input type="password" autoComplete="off" value={passphrase} onChange={(e) => setPassphrase(e.target.value)} placeholder="Minimum 12 characters" onKeyDown={(e) => { if (e.key === "Enter") unlock(); }}/></label><div className="auth-foot">This is separate from your account password. It never leaves your browser and cannot be reset by the app.</div>{error ? <div className="alert error">{error}</div> : null}{message ? <div className="alert success">{message}</div> : null}<button className="primary-button full" onClick={unlock} disabled={loading || passphrase.length < 12}>{loading ? "Unlocking…" : "Unlock private vault"}</button><button className="text-button centered" onClick={signOut}>Sign out</button></div></main>; }
function SetupScreen() { return <main className="auth-shell"><div className="auth-card"><div className="brand auth-brand"><div className="brand-mark">N</div><div><strong>NEUROFORGE</strong><span>PERSONAL COGNITIVE LAB</span></div></div><h1>Connect your private backend.</h1><p className="muted">The application code is ready, but it needs a Supabase project before accounts and encrypted cloud storage can work.</p><ol className="setup-steps"><li>Create a Supabase project.</li><li>Run <code>supabase/schema.sql</code> in the SQL Editor.</li><li>Copy the project URL and publishable/anon key into <code>.env.local</code>.</li><li>Restart the Next.js server.</li></ol><div className="notice-card">Do not place your Supabase service-role key or OpenAI API key in a <code>NEXT_PUBLIC_</code> variable.</div></div></main>; }
function LoadingScreen() { return <main className="auth-shell"><div className="auth-card"><div className="brand-mark">N</div><h2>Loading your private workspace…</h2></div></main>; }
