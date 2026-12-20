import type { Domain, TaskKind, TestQuestion } from "@/lib/types";

export const TASK_INFO: Record<TaskKind, { title: string; domain: Domain; description: string; duration: string }> = {
  stroop: { title: "Colour-word control", domain: "inhibition", description: "Select the ink colour while ignoring the printed word.", duration: "2–3 min" },
  nback: { title: "Working-memory updating", domain: "working_memory", description: "Decide whether the current letter matches a recently presented letter.", duration: "3–4 min" },
  spatial: { title: "Spatial orientation", domain: "spatial_reasoning", description: "Mentally rotate a direction and identify its new orientation.", duration: "2–3 min" },
  logic: { title: "Deductive reasoning", domain: "deductive_reasoning", description: "Choose the conclusion that must follow from the given rules.", duration: "3–4 min" },
  arithmetic: { title: "Numerical accuracy", domain: "numerical_reasoning", description: "Solve short mental calculations carefully; accuracy is tracked with speed.", duration: "2–3 min" }
};

const COLORS = ["RED", "BLUE", "GREEN", "YELLOW"] as const;
const ARROWS = ["↑", "→", "↓", "←"] as const;
const pick = <T,>(items: readonly T[]): T => items[Math.floor(Math.random() * items.length)];
const shuffle = <T,>(items: T[]): T[] => [...items].sort(() => Math.random() - 0.5);

function stroopQuestions(): TestQuestion[] {
  return shuffle(Array.from({ length: 16 }, (_, index) => {
    const ink = pick(COLORS);
    const congruent = index % 2 === 0;
    const word = congruent ? ink : pick(COLORS.filter((c) => c !== ink));
    return {
      prompt: "Choose the INK colour, not the word.",
      stimulus: word,
      displayColor: ink,
      choices: shuffle([...COLORS]),
      answer: ink,
      condition: congruent ? "congruent" : "incongruent"
    };
  }));
}

function nbackQuestions(level: number): TestQuestion[] {
  const letters = ["A", "B", "C", "D", "E", "F"];
  const sequence: string[] = [];
  const questions: TestQuestion[] = [];
  const total = 18;
  for (let i = 0; i < total; i++) {
    if (i < level) {
      const initial = pick(letters);
      sequence.push(initial);
      questions.push({
        prompt: "Memorize this letter. The scored trials begin after the next letter.",
        stimulus: initial,
        choices: [],
        answer: "",
        instructionOnly: true
      });
      continue;
    }
    const forceMatch = Math.random() < 0.36;
    const current = forceMatch ? sequence[i - level] : pick(letters.filter((letter) => letter !== sequence[i - level]));
    sequence.push(current);
    const answer = current === sequence[i - level] ? "YES" : "NO";
    questions.push({
      prompt: `Does this letter match the one shown ${level} ${level === 1 ? "step" : "steps"} earlier?`,
      stimulus: current,
      choices: ["YES", "NO"],
      answer
    });
  }
  return questions;
}

function spatialQuestions(level: number): TestQuestion[] {
  return shuffle(Array.from({ length: 10 }, () => {
    const from = Math.floor(Math.random() * 4);
    const turns = level >= 3 ? (Math.random() < 0.5 ? 2 : 3) : level === 2 ? 2 : 1;
    const to = (from + turns) % 4;
    return {
      prompt: `Imagine turning this direction ${turns * 90}° clockwise. Which direction will it point?`,
      stimulus: ARROWS[from],
      choices: shuffle([...ARROWS]),
      answer: ARROWS[to]
    };
  }));
}

const LOGIC_BANK: TestQuestion[] = [
  { prompt: "All Fens are Loms. No Loms are Ruks. Which statement must be true?", choices: ["No Fens are Ruks", "All Ruks are Fens", "Some Fens are Ruks", "No Loms are Fens"], answer: "No Fens are Ruks" },
  { prompt: "If the alarm is set, the light flashes. The light is not flashing. What follows (assuming the rule is reliable)?", choices: ["The alarm is not set", "The alarm is set", "The light is broken", "Nothing can follow"], answer: "The alarm is not set" },
  { prompt: "Some artists are engineers. All engineers use diagrams. Which must be true?", choices: ["Some artists use diagrams", "All artists use diagrams", "No artists use diagrams", "All diagram users are artists"], answer: "Some artists use diagrams" },
  { prompt: "Every copper object conducts electricity. Object X does not conduct electricity. What follows?", choices: ["X is not copper", "X is copper", "X is plastic", "X is magnetic"], answer: "X is not copper" },
  { prompt: "No birds are mammals. All sparrows are birds. Which follows?", choices: ["No sparrows are mammals", "All mammals are sparrows", "Some birds are mammals", "No sparrows are birds"], answer: "No sparrows are mammals" },
  { prompt: "If P is true, Q is true. Q is false. Which conclusion follows?", choices: ["P is false", "P is true", "Q is true", "P and Q are both true"], answer: "P is false" },
  { prompt: "All A are B. Some B are C. What can be concluded about A and C?", choices: ["No definite overlap can be concluded", "All A are C", "Some A are C", "No A are C"], answer: "No definite overlap can be concluded" },
  { prompt: "A valid rule says every registered key opens the cabinet. Key K is registered. What follows?", choices: ["K opens the cabinet", "K is the only key", "K is unregistered", "The cabinet is unlocked"], answer: "K opens the cabinet" }
];

function arithmeticQuestions(level: number): TestQuestion[] {
  return shuffle(Array.from({ length: 10 }, () => {
    let a: number, b: number, answer: number, prompt: string;
    if (level >= 3) {
      a = 12 + Math.floor(Math.random() * 19);
      b = 3 + Math.floor(Math.random() * 8);
      if (Math.random() < 0.5) { answer = a * b; prompt = `${a} × ${b} = ?`; }
      else { const product = a * b; answer = product / b; prompt = `${product} ÷ ${b} = ?`; }
    } else if (level === 2) {
      a = 25 + Math.floor(Math.random() * 76);
      b = 12 + Math.floor(Math.random() * 58);
      const add = Math.random() < 0.5;
      answer = add ? a + b : a - b;
      prompt = add ? `${a} + ${b} = ?` : `${a} − ${b} = ?`;
    } else {
      a = 8 + Math.floor(Math.random() * 32);
      b = 3 + Math.floor(Math.random() * 20);
      const add = Math.random() < 0.5;
      answer = add ? a + b : a - b;
      prompt = add ? `${a} + ${b} = ?` : `${a} − ${b} = ?`;
    }
    const options = new Set<number>([answer]);
    while (options.size < 4) options.add(answer + (Math.floor(Math.random() * 15) + 1) * (Math.random() < 0.5 ? -1 : 1));
    return { prompt, choices: shuffle([...options].map(String)), answer: String(answer) };
  }));
}

export function createQuestions(kind: TaskKind, difficulty = 2): TestQuestion[] {
  switch (kind) {
    case "stroop": return stroopQuestions();
    case "nback": return nbackQuestions(Math.max(1, Math.min(3, difficulty)));
    case "spatial": return spatialQuestions(difficulty);
    case "logic": return shuffle([...LOGIC_BANK]).slice(0, 8);
    case "arithmetic": return arithmeticQuestions(difficulty);
    default: throw new Error(`Unsupported task kind: ${String(kind)}`);
  }
}

export function taskLabel(kind: TaskKind): string { return TASK_INFO[kind].title; }
