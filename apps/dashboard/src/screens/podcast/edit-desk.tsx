"use client";
import { Download, RotateCcw, Trash2, Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { Edit } from "../../edits";
import { Dialog, DialogClose } from "../../ui/overlays";
import { Button, Status, cx } from "../../ui/parts";
import { useLive } from "../../ui/shell-client";
import { clock } from "./model";

/** Under Next's 10 MB limit for one request, and small enough to lose little when one fails. */
const PIECE = 8 * 1024 * 1024;

export async function call(url: string, init: RequestInit) {
  const answer = await fetch(url, init);
  if (answer.ok) return answer;
  const body = (await answer.json().catch(() => null)) as { message?: string } | null;
  throw new Error(body?.message ?? "Studio did not answer. Try again.");
}

type Done<E> = Extract<E, { state: "done" }>;
type Sending = { name: string; share: number };

type Any = Edit<object, object>;
/** Edit this one again, with other choices if the editor takes any. */
export type Again = (choices?: object) => void;

/** What each desk calls the recording, what is made from it, and making it. */
const WORDS = {
  podcast: { item: "podcast", made: "its edit", start: "Edit it", busy: "Editing", run: "edit" },
  clip: { item: "clip", made: "its edit", start: "Edit it", busy: "Editing", run: "edit" },
  shorts: {
    item: "recording",
    made: "the shorts made from it",
    start: "Make the shorts",
    busy: "Making the shorts",
    run: "run",
  },
};

/**
 * One place to put a recording, then every recording with its edit. The editors on this computer
 * use it: the copy, its progress, and starting, stopping and removing an edit are the same.
 */
export function EditDesk<E extends Any>({
  noun,
  items,
  steps,
  hint,
  choices,
  options,
  summary,
  working: progress,
  failed,
  finished,
}: {
  noun: keyof typeof WORDS;
  items: E[];
  /** What the editor does, in the order it reports. */
  steps: string[];
  /** What to choose, said in the drop area. */
  hint: string;
  /** Sent with a new recording, and the controls that set it. */
  choices?: object;
  options?: ReactNode;
  /** One line about a finished edit. */
  summary: (item: Done<E>) => string;
  /** For an edit that is running, below its steps. */
  working?: (item: E) => ReactNode;
  /** For a failed edit, in place of a plain second try. */
  failed?: (item: E, again: Again) => ReactNode;
  finished: (item: Done<E>, first: boolean, again: Again) => ReactNode;
}) {
  const api = "/api/" + noun;
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [own, setOwn] = useState(false);
  const [over, setOver] = useState(false);
  const [sending, setSending] = useState<Sending | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const stop = useRef<AbortController | null>(null);
  const working = items.some((p) => p.state === "working" || p.state === "waiting");

  useEffect(() => {
    if (!working) return;
    const id = setInterval(() => router.refresh(), 3000);
    return () => clearInterval(id);
  }, [working, router]);
  useEffect(() => () => stop.current?.abort(), []);
  const uploading = sending !== null;
  useEffect(() => {
    if (!uploading) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, [uploading]);

  const send = useCallback(async () => {
    if (!file || !own) return;
    setProblem(null);
    const control = (stop.current = new AbortController());
    const { signal } = control;
    try {
      // The same file again carries on from where its upload stopped.
      const begun = items.find(
        (p) =>
          p.state === "uploading" &&
          p.name === file.name.trim().slice(0, 200).toWellFormed() &&
          p.size === file.size &&
          p.modified === file.lastModified,
      );
      let from = begun?.state === "uploading" ? begun.received : 0;
      setSending({ name: file.name, share: from / file.size });
      const id =
        begun?.id ??
        (
          (await (
            await call(api, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                name: file.name,
                size: file.size,
                modified: file.lastModified,
                own,
                ...choices,
              }),
              signal,
            })
          ).json()) as { id: string }
        ).id;
      while (from < file.size) {
        const answer = await call(`${api}/${id}?from=${from}`, {
          method: "PUT",
          body: file.slice(from, from + PIECE),
          signal,
        });
        from = ((await answer.json()) as { received: number }).received;
        setSending({ name: file.name, share: from / file.size });
      }
      setFile(null);
      setOwn(false);
    } catch (e) {
      if (!signal.aborted) setProblem((e as Error).message);
    } finally {
      setSending(null);
      router.refresh();
    }
  }, [file, own, items, api, choices, router]);

  const act = useCallback(
    async (p: Any, method: "POST" | "DELETE", choices?: object) => {
      setProblem(null);
      setBusy(p.id);
      try {
        const body = choices && JSON.stringify(choices);
        await call(api + "/" + p.id, { method, body });
      } catch (e) {
        setProblem((e as Error).message);
      }
      setBusy(null);
      router.refresh();
    },
    [api, router],
  );

  const pick = (list: FileList | null) => {
    setProblem(null);
    if (list?.[0]) setFile(list[0]);
  };
  const first = items.find((p) => p.state === "done")?.id;

  return (
    <>
      {sending ? (
        <div className="drop sending">
          {/* Said at each quarter, not for every piece. */}
          <span className="sr-only" role="status">
            {Math.floor(sending.share * 4) * 25}% copied
          </span>
          <b>Copying {sending.name}</b>
          <Bar share={sending.share} label="Copied so far" />
          <p>
            <span className="figure">{Math.floor(sending.share * 100)}%</span> copied. Keep this
            page open until it reaches 100%.
          </p>
          <Button onClick={() => stop.current?.abort()}>Stop</Button>
        </div>
      ) : (
        <form
          className={cx("drop", over && "over")}
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            pick(e.dataTransfer.files);
          }}
        >
          <label className="pick">
            <input
              type="file"
              accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.m4v,.mkv,.webm"
              onChange={(e) => pick(e.target.files)}
            />
            <Upload aria-hidden="true" />
            <b>{file ? file.name : "Choose a recording"}</b>
            <span>
              {file ? size(file.size) + ". Press to choose another." : "or drop it here. " + hint}
            </span>
          </label>
          {file && options}
          {file && (
            <div className="agree">
              <label>
                <input type="checkbox" checked={own} onChange={(e) => setOwn(e.target.checked)} />I
                recorded this, or own every right in it
              </label>
              <Button type="submit" variant="primary" disabled={!own}>
                {WORDS[noun].start}
              </Button>
            </div>
          )}
        </form>
      )}
      {problem && (
        <p className="problem" role="alert">
          <Status tone="danger">{problem}</Status>
        </p>
      )}
      {items.length > 0 && (
        <ol className="podcasts" role="list">
          {items.map((p) => (
            <li key={p.id}>
              <div className="podcast-head">
                <div>
                  <h2>{p.name}</h2>
                  <State
                    item={p}
                    busy={WORDS[noun].busy}
                    summary={p.state === "done" ? summary(p as Done<E>) : ""}
                  />
                </div>
                <div className="podcast-actions">
                  {p.state === "failed" && !failed && (
                    <Button
                      icon={RotateCcw}
                      busy={busy === p.id}
                      disabled={busy === p.id}
                      onClick={() => void act(p, "POST")}
                    >
                      Try again
                    </Button>
                  )}
                  {/* Each short has its own. */}
                  {p.state === "done" && noun !== "shorts" && (
                    <a className="btn" href={`${api}/${p.id}?download`} download>
                      <Download aria-hidden="true" />
                      Download
                    </a>
                  )}
                  {!sending && (
                    <Remove item={p} noun={noun} onRemove={() => void act(p, "DELETE")} />
                  )}
                </div>
              </div>
              {p.state === "done" && p.problem && (
                <Status tone="danger">
                  Making it again did not work, so this is the film from before. {p.problem}
                </Status>
              )}
              {p.state === "working" && <Steps item={p} steps={steps} />}
              {p.state === "working" && progress?.(p)}
              {p.state === "failed" && failed?.(p, (choices) => void act(p, "POST", choices))}
              {p.state === "done" &&
                finished(p as Done<E>, p.id === first, (choices) => void act(p, "POST", choices))}
            </li>
          ))}
        </ol>
      )}
    </>
  );
}

const size = (bytes: number) =>
  bytes >= 1024 ** 3
    ? (bytes / 1024 ** 3).toFixed(1) + " GB"
    : Math.max(1, Math.round(bytes / 1024 ** 2)) + " MB";

export function Bar({ share, label }: { share: number; label: string }) {
  return (
    <div
      className="bar"
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.floor(share * 100)}
    >
      <span style={{ width: share * 100 + "%" }} />
    </div>
  );
}

function State({ item: p, busy, summary }: { item: Any; busy: string; summary: string }) {
  if (p.state === "failed") return <Status tone="danger">{p.message}</Status>;
  if (p.state === "working") return <Status tone="working">{busy}</Status>;
  if (p.state === "waiting")
    return (
      <Status tone="pending">Waiting for the edit before it to finish. It starts by itself.</Status>
    );
  if (p.state === "uploading")
    return (
      <Status tone="pending">
        {Math.floor((p.received / p.size) * 100)}% copied. Choose the same file to carry on.
      </Status>
    );
  return <Status tone="done">{summary}</Status>;
}

function Steps({ item: p, steps }: { item: Extract<Any, { state: "working" }>; steps: string[] }) {
  const { now } = useLive();
  return (
    <div className="steps">
      <ol role="list">
        {steps.map((words, i) => (
          <li
            key={words}
            data-state={i < p.step ? "done" : i === p.step ? "now" : undefined}
            aria-current={i === p.step ? "step" : undefined}
          >
            {words}
          </li>
        ))}
      </ol>
      <p className="faint" suppressHydrationWarning>
        <span className="figure">{clock(Math.max(0, now - +new Date(p.startedAt)))}</span> so far
      </p>
    </div>
  );
}

function Remove({
  item: p,
  noun,
  onRemove,
}: {
  item: Any;
  noun: keyof typeof WORDS;
  onRemove: () => void;
}) {
  const { item, made, run } = WORDS[noun];
  const working = p.state === "working";
  return (
    <Dialog
      title={working ? "Stop and remove?" : `Remove this ${item}?`}
      description={
        (working ? `The ${run} stops now. ` : "") +
        `Studio's copy of the recording and ${made} are deleted. Your own file stays where it is. This cannot be undone.`
      }
      trigger={
        <Button variant="ghost" icon={Trash2} iconOnly>
          {"Remove " + p.name}
        </Button>
      }
      footer={
        <>
          <DialogClose>
            <Button>Keep it</Button>
          </DialogClose>
          <DialogClose>
            <Button variant="danger" onClick={onRemove}>
              Remove
            </Button>
          </DialogClose>
        </>
      }
    />
  );
}
