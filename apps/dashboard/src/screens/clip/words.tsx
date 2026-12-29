"use client";
import { ArrowRight, Pencil, RotateCcw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import type { Words } from "../../words";
import { Button, Status, cx } from "../../ui/parts";
import { call } from "../podcast/edit-desk";
import { clock } from "../podcast/model";
import { keepDraft, readDrafts } from "../today/drafts";

type Word = Words["lines"][number]["words"][number];
/** What was typed, by a word's place in the clip. */
type Edits = Record<number, string>;

const tab = () => sessionStorage;
const draftName = (id: string) => id + ":words";
const countOf = ({ lines }: Words) => lines.reduce((n, l) => n + l.words.length, 0);
/** The marks around a word stay, unless a new one was typed. */
const whole = ({ before, after }: Word, text: string) =>
  before + text + (/[.,!?…:;।]$/u.test(text) ? "" : after);

/** The corrections typed for these same words, if this tab still holds any. */
function draftOf(id: string, words: Words): Edits {
  try {
    const draft = JSON.parse(readDrafts(tab)[draftName(id)] ?? "null") as {
      language: string;
      count: number;
      edits: Edits;
    } | null;
    return draft?.language === words.language && draft.count === countOf(words) ? draft.edits : {};
  } catch {
    return {};
  }
}

/** Said while a film lacks words that were fixed and saved, with the way to put them in. */
export function WordsNotInFilm({ busy, onRemake }: { busy?: boolean; onRemake: () => void }) {
  return (
    <>
      <Status tone="pending">
        Your fixed words are saved, but this film was made before them. Make it again to put them
        in.
      </Status>
      <div>
        <Button icon={RotateCcw} busy={busy} disabled={busy} onClick={onRemake}>
          Make it again
        </Button>
      </div>
    </>
  );
}

/**
 * The way to a film's words, and the words once open. `film` plays from the line being read. `id`
 * names what was typed, and `missing` is said when the words were not kept.
 */
export function FixWords({
  id,
  url,
  heard,
  missing,
  film,
}: {
  id: string;
  url: string;
  heard: boolean;
  missing?: ReactNode;
  film?: RefObject<HTMLVideoElement | null>;
}) {
  const [open, setOpen] = useState(false);
  const [words, setWords] = useState<Words | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const show = useCallback(async () => {
    setOpen(true);
    if (!heard) return;
    setProblem(null);
    try {
      setWords((await (await call(url, {})).json()) as Words);
    } catch (e) {
      setProblem((e as Error).message);
    }
  }, [heard, url]);
  // Half-made corrections open again by themselves after a reload or another screen.
  useEffect(() => {
    if (heard && readDrafts(tab)[draftName(id)]) void show();
  }, [heard, id, show]);

  if (!open)
    return (
      <Button className="watch" icon={Pencil} onClick={() => void show()}>
        Fix the words
      </Button>
    );
  if (!heard) return missing;
  if (problem)
    return (
      <p className="problem" role="alert">
        <Status tone="danger">{problem}</Status>
      </p>
    );
  if (!words) return <p role="status">Opening the words.</p>;
  return (
    <Editor
      id={id}
      url={url}
      words={words}
      film={film}
      onClose={() => {
        setOpen(false);
        setWords(null);
      }}
    />
  );
}

function Editor({
  id,
  url,
  words,
  film,
  onClose,
}: {
  id: string;
  url: string;
  words: Words;
  film?: RefObject<HTMLVideoElement | null>;
  onClose: () => void;
}) {
  const router = useRouter();
  const [edits, setEdits] = useState<Edits>(() => draftOf(id, words));
  const [remember, setRemember] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [now, setNow] = useState(-1);
  const list = useRef<HTMLOListElement>(null);
  const { lines } = words;
  const all = lines.flatMap((l) => l.words);
  /** The same text again still counts for a word the captions leave out: it asks for the word. */
  const isChange = (w: Word) => !!edits[w.i] && (edits[w.i] !== w.text || w.doubt === "left_out");
  const changed = all.filter(isChange);
  const doubts = all.filter((w) => w.doubt && !changed.includes(w)).length;

  const change = (next: Edits) => {
    setEdits(next);
    // A field left empty goes back to its word, so it is nothing to keep.
    const typed = Object.fromEntries(Object.entries(next).filter(([, text]) => text));
    const draft = { language: words.language, count: countOf(words), edits: typed };
    keepDraft(tab, draftName(id), Object.keys(typed).length ? JSON.stringify(draft) : "");
  };
  const forget = (i: number) => {
    const next = { ...edits };
    delete next[i];
    change(next);
  };

  useEffect(() => {
    const video = film?.current;
    if (!video) return;
    const follow = () =>
      setNow(video.paused ? -1 : lines.findLastIndex((l) => l.atMs <= video.currentTime * 1000));
    const events = ["timeupdate", "pause", "play"];
    for (const name of events) video.addEventListener(name, follow);
    return () => {
      for (const name of events) video.removeEventListener(name, follow);
    };
  }, [film, lines]);

  const play = (atMs: number) => {
    const video = film?.current;
    if (!video) return;
    video.currentTime = atMs / 1000;
    void video.play().catch(() => {});
  };
  /** Move to the next field, or to the next word worth checking, and round to the first. */
  const step = (only = "") => {
    const fields = [
      ...(list.current?.querySelectorAll<HTMLInputElement>(`.clip-word${only} input`) ?? []),
    ];
    const from = document.activeElement;
    const next =
      fields.find(
        (f) => from && from.compareDocumentPosition(f) & Node.DOCUMENT_POSITION_FOLLOWING,
      ) ?? fields[0];
    next?.focus();
    next?.select();
  };
  const last = useRef<Element | null>(null);

  async function remake() {
    setBusy(true);
    setProblem(null);
    try {
      await call(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          language: words.language,
          count: all.length,
          changes: Object.fromEntries(changed.map((w) => [w.i, whole(w, edits[w.i]!)])),
          remember: remember.filter((i) => changed.some((w) => w.i === i)),
        }),
      });
      keepDraft(tab, draftName(id), "");
      router.refresh();
    } catch (e) {
      setProblem((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <section className="clip-words" aria-label="The words of this clip">
      <div className="clip-words-head">
        <p>
          {film
            ? "Press a line to hear it. Press a word to change it. "
            : "Press a word to change it. "}
          {doubts > 0 && (
            <>
              A word with <span className="clip-doubt">?</span> was hard to hear.
            </>
          )}
        </p>
        {doubts > 0 && (
          <Button
            size="sm"
            icon={ArrowRight}
            // Pressing a button takes the focus, so remember the field it came from.
            onPointerDown={() => (last.current = document.activeElement)}
            onClick={() => {
              if (last.current instanceof HTMLInputElement) last.current.focus();
              last.current = null;
              step("[data-doubt]");
            }}
          >
            {doubts === 1 ? "1 word to check" : `${doubts} words to check`}
          </Button>
        )}
      </div>
      <ol role="list" ref={list}>
        {lines.map((line, n) => (
          <li
            key={line.atMs}
            className={cx(now === n && "now")}
            onClick={(e) => {
              // The line already playing carries on while its words are typed over.
              if (now !== n || !(e.target instanceof HTMLInputElement)) play(line.atMs);
            }}
          >
            {film ? (
              <button type="button" className="figure" aria-label={"Play from " + clock(line.atMs)}>
                {clock(line.atMs)}
              </button>
            ) : (
              <span className="figure">{clock(line.atMs)}</span>
            )}
            <div>
              {line.words.map((w) => {
                const text = edits[w.i] ?? w.text;
                const isChanged = isChange(w);
                const doubt = isChanged ? null : w.doubt;
                if (!w.text) return <span key={w.i}>{w.before + w.after}</span>;
                return (
                  <span
                    key={w.i}
                    className="clip-word"
                    data-doubt={doubt ?? undefined}
                    data-changed={isChanged || undefined}
                  >
                    {w.before}
                    <span className="clip-field" data-text={text || " "}>
                      <input
                        size={1}
                        value={text}
                        maxLength={90}
                        disabled={busy}
                        autoCapitalize="off"
                        autoComplete="off"
                        autoCorrect="off"
                        spellCheck={false}
                        aria-label={
                          w.text +
                          (doubt === "unsure"
                            ? ", hard to hear"
                            : doubt
                              ? ", too unclear, left out of the captions"
                              : isChanged
                                ? ", changed"
                                : "")
                        }
                        title={
                          doubt === "left_out"
                            ? "Too unclear, so the captions leave it out until you show or rewrite it"
                            : undefined
                        }
                        onChange={(e) => {
                          // One field is one word, because each keeps its own time. A space ends it.
                          const typed = e.target.value;
                          change({ ...edits, [w.i]: typed.trim().replace(/\s+/g, "-") });
                          if (typed.trim() && /\s$/.test(typed)) step();
                        }}
                        onBlur={() => {
                          if (w.i in edits && !isChange(w)) forget(w.i);
                        }}
                        onKeyDown={(e) => {
                          if (e.nativeEvent.isComposing) return;
                          if (e.key === "Enter") play(line.atMs);
                          if (e.key === "Escape") forget(w.i);
                        }}
                      />
                    </span>
                    {whole(w, text).slice((w.before + text).length)}
                    {doubt && (
                      <span className="clip-doubt" aria-hidden="true">
                        ?
                      </span>
                    )}
                    {doubt === "left_out" && (
                      <button
                        type="button"
                        className="clip-show"
                        disabled={busy}
                        aria-label={"Show " + w.text + " in the captions"}
                        onClick={() => change({ ...edits, [w.i]: w.text })}
                      >
                        Show
                      </button>
                    )}
                  </span>
                );
              })}
            </div>
          </li>
        ))}
      </ol>
      {changed.length > 0 && (
        <ul role="list" className="clip-changes" aria-label="Your changes">
          {changed.map((w) => (
            <li key={w.i}>
              <span>
                {edits[w.i] === w.text ? (
                  <>
                    <b>{w.text}</b> is shown in the captions
                  </>
                ) : (
                  <>
                    {w.text} <span aria-label="becomes">→</span> <b>{edits[w.i]}</b>
                  </>
                )}
              </span>
              <label hidden={edits[w.i] === w.text}>
                <input
                  type="checkbox"
                  checked={remember.includes(w.i)}
                  onChange={(e) =>
                    setRemember(
                      e.target.checked ? [...remember, w.i] : remember.filter((i) => i !== w.i),
                    )
                  }
                />
                Always write it this way
                <span className="sr-only">, {edits[w.i]}</span>
              </label>
            </li>
          ))}
        </ul>
      )}
      {problem && (
        <p className="problem" role="alert">
          <Status tone="danger">{problem}</Status>
        </p>
      )}
      <div className="clip-again">
        <span className="faint">
          Studio does not listen again, so only your words change. The new film replaces this one.
        </span>
        {changed.length > 0 && (
          <Button disabled={busy} onClick={() => change({})}>
            Undo my changes
          </Button>
        )}
        <Button disabled={busy} onClick={onClose}>
          Close
        </Button>
        <Button
          variant="primary"
          busy={busy}
          disabled={busy || !changed.length}
          onClick={() => void remake()}
        >
          Remake with these words
        </Button>
      </div>
    </section>
  );
}
