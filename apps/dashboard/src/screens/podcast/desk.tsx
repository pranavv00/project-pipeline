"use client";
import { Download, RotateCcw, Trash2, Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Podcast } from "../../podcasts";
import { Dialog, DialogClose } from "../../ui/overlays";
import { Button, Status, cx } from "../../ui/parts";
import { useLive } from "../../ui/shell-client";
import { clock, seatName, shares, STEPS, strip } from "./model";

/** Under Next's 10 MB limit for one request, and small enough to lose little when one fails. */
const PIECE = 8 * 1024 * 1024;

async function call(url: string, init: RequestInit) {
  const answer = await fetch(url, init);
  if (answer.ok) return answer;
  const body = (await answer.json().catch(() => null)) as { message?: string } | null;
  throw new Error(body?.message ?? "Studio did not answer. Try again.");
}

type Sending = { name: string; share: number };

export function PodcastDesk({ podcasts }: { podcasts: Podcast[] }) {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [own, setOwn] = useState(false);
  const [over, setOver] = useState(false);
  const [sending, setSending] = useState<Sending | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const stop = useRef<AbortController | null>(null);
  const working = podcasts.some((p) => p.state === "working");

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
      const begun = podcasts.find(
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
            await call("/api/podcast", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                name: file.name,
                size: file.size,
                modified: file.lastModified,
                own,
              }),
              signal,
            })
          ).json()) as { id: string }
        ).id;
      while (from < file.size) {
        const answer = await call(`/api/podcast/${id}?from=${from}`, {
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
  }, [file, own, podcasts, router]);

  const act = useCallback(
    async (p: Podcast, method: "POST" | "DELETE") => {
      setProblem(null);
      setBusy(p.id);
      try {
        await call("/api/podcast/" + p.id, { method });
      } catch (e) {
        setProblem((e as Error).message);
      }
      setBusy(null);
      router.refresh();
    },
    [router],
  );

  const pick = (list: FileList | null) => {
    setProblem(null);
    if (list?.[0]) setFile(list[0]);
  };
  const first = podcasts.find((p) => p.state === "done")?.id;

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
              {file
                ? size(file.size) + ". Press to choose another."
                : "or drop it here. One camera that stays still, both faces in view, up to 3 hours."}
            </span>
          </label>
          {file && (
            <div className="agree">
              <label>
                <input type="checkbox" checked={own} onChange={(e) => setOwn(e.target.checked)} />I
                recorded this, or own every right in it
              </label>
              <Button type="submit" variant="primary" disabled={!own}>
                Edit it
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
      {podcasts.length > 0 && (
        <ol className="podcasts" role="list">
          {podcasts.map((p) => (
            <li key={p.id}>
              <div className="podcast-head">
                <div>
                  <h2>{p.name}</h2>
                  <State podcast={p} />
                </div>
                <div className="podcast-actions">
                  {p.state === "failed" && (
                    <Button
                      icon={RotateCcw}
                      busy={busy === p.id}
                      disabled={busy === p.id}
                      onClick={() => void act(p, "POST")}
                    >
                      Try again
                    </Button>
                  )}
                  {p.state === "done" && (
                    <a className="btn" href={`/api/podcast/${p.id}?download`} download>
                      <Download aria-hidden="true" />
                      Download
                    </a>
                  )}
                  {!sending && <Remove podcast={p} onRemove={() => void act(p, "DELETE")} />}
                </div>
              </div>
              {p.state === "working" && <Steps podcast={p} />}
              {p.state === "done" && <Edit podcast={p} open={p.id === first} />}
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

function Bar({ share, label }: { share: number; label: string }) {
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

function State({ podcast: p }: { podcast: Podcast }) {
  if (p.state === "failed") return <Status tone="danger">{p.message}</Status>;
  if (p.state === "working") return <Status tone="working">Editing</Status>;
  if (p.state === "uploading")
    return (
      <Status tone="pending">
        {Math.floor((p.received / p.size) * 100)}% copied. Choose the same file to carry on.
      </Status>
    );
  const cuts = p.shots.length - 1;
  return (
    <Status tone="done">
      {clock(p.durationMs)} long, {cuts} {cuts === 1 ? "cut" : "cuts"}
    </Status>
  );
}

function Steps({ podcast: p }: { podcast: Extract<Podcast, { state: "working" }> }) {
  const { now } = useLive();
  return (
    <div className="steps">
      <ol role="list">
        {STEPS.map((words, i) => (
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

/** The finished edit: the film, then one strip of its cuts. Pressing it plays from that shot. */
function Edit({
  podcast: p,
  open,
}: {
  podcast: Extract<Podcast, { state: "done" }>;
  open: boolean;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [shown, setShown] = useState(open);
  const [at, setAt] = useState(0);
  if (!shown)
    return (
      <Button className="watch" onClick={() => setShown(true)}>
        Watch it
      </Button>
    );
  const now = Math.max(
    0,
    p.shots.findLastIndex((s) => s.startMs <= at),
  );
  const go = (index: number) => {
    const shot = p.shots[Math.min(Math.max(index, 0), p.shots.length - 1)];
    if (!video.current || !shot) return;
    video.current.currentTime = shot.startMs / 1000;
    setAt(shot.startMs);
    void video.current.play().catch(() => {});
  };
  return (
    <div className="edit">
      <video
        ref={video}
        src={"/api/podcast/" + p.id}
        controls
        playsInline
        preload="metadata"
        aria-label={"The edit of " + p.name}
        onTimeUpdate={(e) => setAt(e.currentTarget.currentTime * 1000)}
      />
      {/* Drawn as one picture: a three hour talk has over a thousand cuts. */}
      <div
        className="cuts"
        style={{ backgroundImage: strip(p.shots, p.durationMs) }}
        onClick={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          const ms = ((e.clientX - box.left) / box.width) * p.durationMs;
          go(p.shots.findLastIndex((s) => s.startMs <= ms));
        }}
        aria-hidden="true"
      >
        <span style={{ left: (at / p.durationMs) * 100 + "%" }} />
      </div>
      <div className="cut-row">
        <Button size="sm" aria-disabled={now === 0} onClick={() => go(now - 1)}>
          Previous cut
        </Button>
        <Button size="sm" aria-disabled={now === p.shots.length - 1} onClick={() => go(now + 1)}>
          Next cut
        </Button>
        <span>
          Cut <span className="figure">{now + 1}</span> of{" "}
          <span className="figure">{p.shots.length}</span>, showing{" "}
          {seatName(p.shots[now]?.view ?? "wide").toLowerCase()}
        </span>
      </div>
      <ul className="talk" role="list" aria-label="Share of the talking">
        {shares(p.talkMs).map((share, seat) => (
          <li key={seat} data-view={seat}>
            {seatName(seat)} talks <b className="figure">{share}%</b>
          </li>
        ))}
        <li data-view="wide">Both on screen</li>
      </ul>
    </div>
  );
}

function Remove({ podcast: p, onRemove }: { podcast: Podcast; onRemove: () => void }) {
  const working = p.state === "working";
  return (
    <Dialog
      title={working ? "Stop and remove?" : "Remove this podcast?"}
      description={
        (working ? "The edit stops now. " : "") +
        "Studio's copy of the recording and its edit are deleted. Your own file stays where it is. This cannot be undone."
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
