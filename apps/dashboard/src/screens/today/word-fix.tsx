import { wordCommands, type Card } from "./model";

/** The way out for a filmed clip held over its words: the commands that correct them. */
export function WordFix({ card, shared, open }: { card: Card; shared: boolean; open: boolean }) {
  const commands = wordCommands(card);
  if (!commands) return null;
  return (
    <details className="disclosure word-fix" open={open}>
      <summary>Correct the words</summary>
      <ol>
        {!shared && (
          <li>Stop this dashboard. The built-in database opens in one program at a time.</li>
        )}
        <li>
          In a terminal in the Studio folder, write the words to a file.
          <code>{commands.list}</code>
        </li>
        <li>Correct words.txt. Keep one word on each line, and do not add or remove a line.</li>
        <li>
          Send it back. The reel is made and reviewed again.
          <code>{commands.correct}</code>
        </li>
      </ol>
    </details>
  );
}
