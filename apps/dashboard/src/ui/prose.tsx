import type { ReactNode } from "react";

/** Bold, code and [[note]] links as they read; React escapes everything else. */
function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`|\[\[[^\]]+\]\])/).map((part, i) => {
    if (part.startsWith("**")) return <b key={i}>{part.slice(2, -2)}</b>;
    if (part.startsWith("`")) return <code key={i}>{part.slice(1, -1)}</code>;
    if (part.startsWith("[[")) return part.slice(2, -2).split("|").at(-1);
    return part;
  });
}

/**
 * A note or report as a page: the headings, lists and paragraphs Studio's own notes use. Anything
 * else, a table for one, keeps its lines as written.
 */
export function Prose({ text, skipTitle }: { text: string; skipTitle?: boolean }) {
  const blocks = text
    .replace(/^---\n[\s\S]*?\n---\n/, "")
    .replace(/^(#{1,6} .*)$/gm, "\n$1\n")
    .trim()
    .split(/\n\s*\n/)
    .map((b) => b.trim())
    .filter(Boolean);
  return (
    <div className="prose">
      {blocks.map((block, i) => {
        const heading = /^(#{1,6}) (.*)$/.exec(block);
        if (heading) {
          if (heading[1] === "#") return skipTitle ? null : <h3 key={i}>{inline(heading[2]!)}</h3>;
          return <h4 key={i}>{inline(heading[2]!)}</h4>;
        }
        const lines = block.split("\n");
        const mark = /^(?:-|\d+\.) /;
        if (lines.every((l) => mark.test(l) || /^\s/.test(l))) {
          const items = lines.map((l) => <li key={l}>{inline(l.trim().replace(mark, ""))}</li>);
          return /^\d/.test(block) ? <ol key={i}>{items}</ol> : <ul key={i}>{items}</ul>;
        }
        return <p key={i}>{inline(block)}</p>;
      })}
    </div>
  );
}
