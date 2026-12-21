/** One line of a rule table: in this state, reading this symbol, write, move and go on. */
export interface TuringRule {
  state: string;
  read: string;
  write: string;
  move: "L" | "R" | "N";
  next: string;
}
export interface TuringMachine {
  /** The symbols on the tape at the start. Everything beyond them is blank. */
  tape: string;
  /** The cell the head starts on, counted from the first symbol. */
  head: number;
  blank: string;
  start: string;
  halt: string;
  rules: readonly TuringRule[];
}
/** The whole machine between two steps. */
export interface TuringConfig {
  tape: ReadonlyMap<number, string>;
  head: number;
  state: string;
  /** The rule that fires next, as an index into the table. Null once the machine has stopped. */
  rule: number | null;
}
export interface TuringRun {
  /** configs[i] is the machine after i steps. */
  configs: TuringConfig[];
  halted: boolean;
  /** Set when the machine stopped because no rule covers what it read. */
  missing?: { state: string; read: string };
}

/** The symbol in a cell. */
export const readTape = (tape: ReadonlyMap<number, string>, cell: number, blank: string) =>
  tape.get(cell) ?? blank;

/** Run a rule table until it halts, meets a case it has no rule for, or has taken `limit` steps. */
export function runTuring(m: TuringMachine, limit: number): TuringRun {
  let tape: ReadonlyMap<number, string> = new Map([...m.tape].map((s, i) => [i, s]));
  let head = m.head;
  let state = m.start;
  const configs: TuringConfig[] = [];
  for (;;) {
    if (state === m.halt) {
      configs.push({ tape, head, state, rule: null });
      return { configs, halted: true };
    }
    const read = readTape(tape, head, m.blank);
    const index = m.rules.findIndex((r) => r.state === state && r.read === read);
    const rule = m.rules[index];
    configs.push({ tape, head, state, rule: rule ? index : null });
    if (!rule) return { configs, halted: false, missing: { state, read } };
    if (configs.length > limit) return { configs, halted: false };
    tape = new Map(tape).set(head, rule.write);
    head += rule.move === "R" ? 1 : rule.move === "L" ? -1 : 0;
    state = rule.next;
  }
}
