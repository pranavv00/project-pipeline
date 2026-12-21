/**
 * A small, dependency-free tokenizer for the code we show: enough to colour
 * keywords, strings, numbers and comments in the languages a tech explainer
 * shows (JS/TS, Python, shell, JSON, YAML, Go, Rust). It never changes the
 * text, so measured widths still hold.
 */

export type TokenKind = "keyword" | "string" | "number" | "comment" | "fn" | "plain" | "punct";

const KEYWORDS = new Set(
  (
    "const let var function return if else for while await async import from export default class new " +
    "throw try catch finally def lambda in is not and or None True False true false null undefined " +
    "type interface extends implements fn pub use mod struct enum impl match func package go defer " +
    "with as yield break continue switch case public private static void int string bool echo sudo npm pnpm pip"
  ).split(" "),
);

const PATTERN =
  /(\/\/.*$|#.*$|"(?:[^"\\]|\\.)*"?|'(?:[^'\\]|\\.)*'?|`(?:[^`\\]|\\.)*`?|\b\d[\d_.]*\b|[A-Za-z_$][\w$]*|\s+|.)/g;

/** Splits one line into coloured runs. Joined back, the runs are the line. */
export function tokenize(line: string, language: string): Array<{ text: string; kind: TokenKind }> {
  const hashComments = /^(py|python|sh|bash|shell|yaml|yml|ruby|rb|toml|text)$/i.test(language);
  const out: Array<{ text: string; kind: TokenKind }> = [];
  const parts = line.match(PATTERN) ?? [];
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]!;
    let kind: TokenKind = "plain";
    if (part.startsWith("//") && !hashComments) kind = "comment";
    else if (part.startsWith("#") && hashComments) kind = "comment";
    else if (/^["'`]/.test(part)) kind = "string";
    else if (/^\d/.test(part)) kind = "number";
    else if (KEYWORDS.has(part)) kind = "keyword";
    else if (/^[A-Za-z_$]/.test(part) && parts[i + 1] === "(") kind = "fn";
    else if (/^[{}()[\];,.:=<>+\-*/!&|?]$/.test(part)) kind = "punct";
    if (kind === "comment") {
      // A comment runs to the end of the line.
      out.push({ text: parts.slice(i).join(""), kind });
      break;
    }
    const prev = out.at(-1);
    if (prev && prev.kind === kind && kind === "plain") prev.text += part;
    else out.push({ text: part, kind });
  }
  return out;
}

/** Colours for a dark editor ground. Each passes 4.5:1 on #0E1116. */
export const SYNTAX_DARK: Record<TokenKind, string> = {
  keyword: "#FF7AB2",
  string: "#A5E07A",
  number: "#F7B955",
  comment: "#7D8799",
  fn: "#7CC7FF",
  plain: "#E6EDF3",
  punct: "#A9B4C4",
};
