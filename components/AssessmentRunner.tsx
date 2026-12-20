"use client";

import { useEffect, useState } from "react";
import { createQuestions, TASK_INFO } from "@/lib/tasks";
import { median } from "@/lib/analytics";
import type { CognitiveRecord, RecordMode, TaskKind, TestQuestion, TrialRecord } from "@/lib/types";

interface Props {
  kind: TaskKind;
  mode: RecordMode;
  difficulty: number;
  onComplete: (record: CognitiveRecord) => void;
  onCancel: () => void;
}

const COLOR_HEX: Record<string, string> = { RED: "#f16d78", BLUE: "#74a8ff", GREEN: "#54d6a4", YELLOW: "#e8c45f" };

export default function AssessmentRunner({ kind, mode, difficulty, onComplete, onCancel }: Props) {
  const [questions, setQuestions] = useState<TestQuestion[]>([]);
  const [index, setIndex] = useState(0);
  const [trials, setTrials] = useState<TrialRecord[]>([]);
  const [startedAt] = useState(() => performance.now());
  const [questionAt, setQuestionAt] = useState(() => performance.now());
  const [busy, setBusy] = useState(false);
  const current = questions[index];
  const info = TASK_INFO[kind];

  useEffect(() => {
    setQuestions(createQuestions(kind, difficulty));
    setIndex(0);
    setTrials([]);
  }, [kind, difficulty]);

  useEffect(() => { setQuestionAt(performance.now()); }, [index, questions.length]);

  function continueInstruction() {
    if (!current?.instructionOnly) return;
    setIndex((value) => value + 1);
  }

  function answer(choice: string) {
    if (busy || !current || current.instructionOnly) return;
    setBusy(true);
    const trial: TrialRecord = {
      index,
      correct: choice === current.answer,
      responseMs: Math.max(0, Math.round(performance.now() - questionAt)),
      response: choice,
      expected: current.answer,
      ...(current.condition ? { condition: current.condition } : {})
    };
    const nextTrials = [...trials, trial];
    setTrials(nextTrials);
    if (index + 1 >= questions.length) {
      const rt = nextTrials.map((item) => item.responseMs);
      const congruent = nextTrials.filter((item) => item.condition === "congruent").map((item) => item.responseMs);
      const incongruent = nextTrials.filter((item) => item.condition === "incongruent").map((item) => item.responseMs);
      const hits = nextTrials.filter((item) => item.expected === "YES" && item.response === "YES").length;
      const misses = nextTrials.filter((item) => item.expected === "YES" && item.response === "NO").length;
      const falseAlarms = nextTrials.filter((item) => item.expected === "NO" && item.response === "YES").length;
      const correctRejections = nextTrials.filter((item) => item.expected === "NO" && item.response === "NO").length;
      const correct = nextTrials.filter((item) => item.correct).length;
      const congruentMedianMs = congruent.length ? median(congruent) : undefined;
      const incongruentMedianMs = incongruent.length ? median(incongruent) : undefined;
      const createdAt = new Date().toISOString();
      const record: CognitiveRecord = {
        schemaVersion: 1,
        id: crypto.randomUUID(),
        mode,
        kind,
        domain: info.domain,
        createdAt,
        durationMs: Math.round(performance.now() - startedAt),
        difficulty,
        formId: crypto.randomUUID(),
        trialCount: nextTrials.length,
        correctCount: correct,
        accuracyPct: Math.round((correct / nextTrials.length) * 100),
        medianResponseMs: Math.round(median(rt)),
        trials: nextTrials,
        metrics: {
          ...(congruentMedianMs !== undefined ? { congruentMedianMs } : {}),
          ...(incongruentMedianMs !== undefined ? { incongruentMedianMs } : {}),
          ...(congruentMedianMs !== undefined && incongruentMedianMs !== undefined ? { stroopInterferenceMs: Math.round(incongruentMedianMs - congruentMedianMs) } : {}),
          ...(kind === "nback" ? { hits, misses, falseAlarms, correctRejections } : {})
        }
      };
      onComplete(record);
    } else {
      setIndex((value) => value + 1);
      setBusy(false);
    }
  }

  if (!current) return null;
  const progress = Math.round(((index + 1) / questions.length) * 100);
  return (
    <section className="runner card">
      <div className="runner-head">
        <div>
          <div className="eyebrow">{mode === "assessment" ? "ASSESSMENT" : "TRAINING SESSION"}</div>
          <h2>{info.title}</h2>
          <p className="muted">Custom experimental task · Not a clinical or norm-referenced test</p>
        </div>
        <button className="icon-button" onClick={onCancel} aria-label="Cancel task">×</button>
      </div>
      <div className="progress-meta"><span>Trial {index + 1} of {questions.length}</span><span>{progress}%</span></div>
      <div className="progress-track"><div className="progress-fill" style={{ width: `${progress}%` }} /></div>
      <div className="question-area" key={`${kind}-${index}`}>
        {current.stimulus ? (
          <div className={`stimulus ${kind === "stroop" ? "stroop-stimulus" : ""}`} style={kind === "stroop" ? { color: COLOR_HEX[current.displayColor ?? ""] ?? "#fff" } : undefined}>{current.stimulus}</div>
        ) : null}
        <h3>{current.prompt}</h3>
        {current.instructionOnly ? <button className="primary-button" onClick={continueInstruction}>Continue →</button> : <div className={`choice-grid ${current.choices.length === 2 ? "two-choice" : ""}`}>
          {current.choices.map((choice) => (
            <button key={choice} className="choice-button" disabled={busy} onClick={() => answer(choice)}>{choice}</button>
          ))}
        </div>}
      </div>
      <div className="runner-foot"><span className="muted">Respond accurately. Speed is secondary.</span><span className="muted">Level {difficulty}</span></div>
    </section>
  );
}
