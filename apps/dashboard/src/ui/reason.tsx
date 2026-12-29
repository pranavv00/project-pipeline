import { failure } from "./failure";

/** What went wrong in plain words, with the recorded text folded away for whoever fixes it. */
export function Reason({ text, className }: { text: string; className?: string }) {
  return (
    <>
      <p className={className}>{failure(text).said}</p>
      <Technical text={text} />
    </>
  );
}

/** The recorded text of a failure, folded. Nothing when the plain words already say it all. */
export function Technical({ text }: { text: string }) {
  const { technical } = failure(text);
  if (!technical) return null;
  return (
    <details className="disclosure technical">
      <summary>Technical detail</summary>
      <code>{technical}</code>
    </details>
  );
}
