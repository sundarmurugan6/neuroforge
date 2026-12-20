export type TaskKind = "stroop" | "nback" | "spatial" | "logic" | "arithmetic";
export type RecordMode = "assessment" | "training" | "checkin";
export type Domain = "inhibition" | "working_memory" | "spatial_reasoning" | "deductive_reasoning" | "numerical_reasoning";

export interface TrialRecord {
  index: number;
  correct: boolean;
  responseMs: number;
  response: string;
  expected: string;
  condition?: "congruent" | "incongruent";
}

export interface CognitiveRecord {
  schemaVersion: 1;
  id: string;
  mode: RecordMode;
  kind: TaskKind;
  domain: Domain;
  createdAt: string;
  durationMs: number;
  difficulty: number;
  formId: string;
  trialCount: number;
  correctCount: number;
  accuracyPct: number;
  medianResponseMs: number;
  trials: TrialRecord[];
  context?: { sleepHours: number; focus: number; stress: number; fatigue: number; activity: "low" | "moderate" | "high" };
  metrics: {
    congruentMedianMs?: number;
    incongruentMedianMs?: number;
    stroopInterferenceMs?: number;
    hits?: number;
    misses?: number;
    falseAlarms?: number;
    correctRejections?: number;
  };
}

export interface TestQuestion {
  prompt: string;
  stimulus?: string;
  displayColor?: string;
  instructionOnly?: boolean;
  choices: string[];
  answer: string;
  condition?: "congruent" | "incongruent";
}

export interface EncryptedRow {
  id: string;
  created_at: string;
  iv: string;
  ciphertext: string;
}

export interface VaultRow {
  user_id: string;
  salt: string;
  kdf_iterations: number;
  verifier_iv: string;
  verifier_ciphertext: string;
  created_at: string;
}
