"use client";
import { MoveHorizontal } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { Sentences } from "../../shorts";
import { Button, Status } from "../../ui/parts";
import { call } from "../podcast/edit-desk";
import { clock } from "../podcast/model";

/** Send a short to be made again, and say so when that is refused. */
export function useRemake(url: string) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  async function remake(edges?: { sourceStartMs: number; sourceEndMs: number }) {
    setBusy(true);
    setProblem(null);
    try {
      await call(url, { method: "POST", body: edges && JSON.stringify(edges) });
      router.refresh();
    } catch (e) {
      setProblem((e as Error).message);
      setBusy(false);
    }
  }
  return { busy, problem, setProblem, remake };
}

/** Move where a short starts and ends, one whole sentence at a time. */
export function MoveEdges({ url }: { url: string }) {
  const [near, setNear] = useState<Sentences | null>(null);
  const [open, setOpen] = useState(false);
  const { busy, problem, setProblem, remake } = useRemake(url);

  async function show() {
    setOpen(true);
    setProblem(null);
    try {
      setNear((await (await call(url, {})).json()) as Sentences);
    } catch (e) {
      setProblem((e as Error).message);
    }
  }
  if (!open)
    return (
      <Button className="watch" icon={MoveHorizontal} onClick={() => void show()}>
        Move the start or end
      </Button>
    );
  return (
    <section className="shorts-edges" aria-label="Where this short starts and ends">
      {near ? (
        <Mover
          near={near}
          busy={busy}
          onClose={() => setOpen(false)}
          onMove={(edges) => void remake(edges)}
        />
      ) : (
        !problem && <p role="status">Opening the sentences.</p>
      )}
      {problem && (
        <p className="problem" role="alert">
          <Status tone="danger">{problem}</Status>
        </p>
      )}
    </section>
  );
}

function Mover({
  near: { sentences, leastMs, mostMs, ...now },
  busy,
  onClose,
  onMove,
}: {
  near: Sentences;
  busy: boolean;
  onClose: () => void;
  onMove: (edges: { sourceStartMs: number; sourceEndMs: number }) => void;
}) {
  const [{ first, last }, setEdges] = useState({ first: now.first, last: now.last });
  const length = (first: number, last: number) =>
    first <= last && sentences[first] && sentences[last]
      ? sentences[last].cutEndMs - sentences[first].cutStartMs
      : 0;
  const step = (words: string, first: number, last: number) => {
    const ms = length(first, last);
    return (
      <Button
        disabled={busy || ms < leastMs || ms > mostMs}
        onClick={() => setEdges({ first, last })}
      >
        {words}
      </Button>
    );
  };
  const start = sentences[first]!,
    end = sentences[last]!;
  return (
    <>
      <div role="group" aria-label="Start">
        <p aria-live="polite">
          Starts with <b>{start.text}</b>
        </p>
        {step("Start one sentence earlier", first - 1, last)}
        {step("Start one sentence later", first + 1, last)}
      </div>
      <div role="group" aria-label="End">
        <p aria-live="polite">
          Ends with <b>{end.text}</b>
        </p>
        {step("End one sentence earlier", first, last - 1)}
        {step("End one sentence later", first, last + 1)}
      </div>
      <p role="status">
        About <span className="figure">{clock(length(first, last))}</span> long. A short can run
        from 5 to 90 seconds, and is only cut where you pause.
      </p>
      <div className="clip-again">
        <span className="faint">
          Only this short is made again, with the words you fixed. If one cannot be placed, the
          short says which.
        </span>
        <Button disabled={busy} onClick={onClose}>
          Close
        </Button>
        <Button
          variant="primary"
          busy={busy}
          disabled={busy || (first === now.first && last === now.last)}
          onClick={() =>
            onMove({ sourceStartMs: start.sourceStartMs, sourceEndMs: end.sourceEndMs })
          }
        >
          Remake this short
        </Button>
      </div>
    </>
  );
}
