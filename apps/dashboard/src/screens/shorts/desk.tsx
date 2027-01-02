"use client";
import type { Short } from "@studio/core";
import { Download, RotateCcw, Wand2 } from "lucide-react";
import { useId, useRef, useState, type ReactNode, type RefObject } from "react";
import type { Asked, Recording } from "../../shorts";
import { label } from "../../ui/format";
import { Button, Status } from "../../ui/parts";
import { EditDesk, type Again } from "../podcast/edit-desk";
import { FixWords, WordsNotInFilm } from "../clip/words";
import { clock } from "../podcast/model";
import { MoveEdges, useRemake } from "./edges";

type Look = { id: NonNullable<Asked["look"]>; name: string };

const STEPS = ["Listening to all of it", "Choosing the moments", "Making the shorts"];
const LANGUAGES = [
  ["hinglish", "Hindi and English"],
  ["en", "English"],
  ["hi", "Hindi"],
] as const;
const USUAL: Asked = { look: null, language: "hinglish", count: 5, lengthSec: 60 };

const ready = (r: Recording) => r.progress?.shorts.filter((s) => s.state === "done").length ?? 0;
const plural = (n: number) => (n === 1 ? "1 short" : n + " shorts");

export function ShortsDesk({ recordings, looks }: { recordings: Recording[]; looks: Look[] }) {
  const [asked, setAsked] = useState(USUAL);
  return (
    <EditDesk
      noun="shorts"
      items={recordings}
      steps={STEPS}
      hint="A podcast, class, livestream or interview of you. 1 minute to 3 hours."
      choices={asked}
      options={<Choices asked={asked} onAsk={setAsked} looks={looks} />}
      summary={(r) => {
        const all = r.progress?.shorts.length ?? 0;
        const failed = all - ready(r);
        return `${plural(ready(r))} from ${clock(r.progress?.recordingMs ?? 0)}${failed ? `. ${failed} could not be made` : ""}`;
      }}
      working={(r) => <Working recording={r} />}
      failed={(r, again) => (
        <>
          <Grid recording={r} />
          {r.size > 0 && <More recording={r} again={again} looks={looks} />}
        </>
      )}
      finished={(r, first, again) => (
        <Finished recording={r} open={first}>
          <More recording={r} again={again} looks={looks} />
        </Finished>
      )}
    />
  );
}

function Pick<T extends string | number>({
  name,
  options,
  value,
  onPick,
}: {
  name: string;
  options: readonly (readonly [T, string])[];
  value: T;
  onPick: (value: T) => void;
}) {
  const id = useId();
  return (
    <fieldset className="clip-language">
      <legend>{name}</legend>
      {options.map(([option, words]) => (
        <label key={option}>
          <input
            type="radio"
            name={id}
            checked={value === option}
            onChange={() => onPick(option)}
          />
          {words}
        </label>
      ))}
    </fieldset>
  );
}

function Choices({
  asked,
  onAsk,
  looks,
}: {
  asked: Asked;
  onAsk: (asked: Asked) => void;
  looks: Look[];
}) {
  const id = useId();
  return (
    <div className="clip-choices">
      <div className="shorts-choices">
        <Pick
          name="You speak"
          options={LANGUAGES}
          value={asked.language}
          onPick={(language) => onAsk({ ...asked, language })}
        />
        <Pick
          name="How many, at most"
          options={[3, 5, 10].map((n) => [n, String(n)] as const)}
          value={asked.count}
          onPick={(count) => onAsk({ ...asked, count })}
        />
        <Pick
          name="Each up to"
          options={[30, 60, 90].map((n) => [n, n + " seconds"] as const)}
          value={asked.lengthSec}
          onPick={(lengthSec) => onAsk({ ...asked, lengthSec })}
        />
      </div>
      <fieldset>
        <legend>Look</legend>
        <div className="clip-looks">
          <label>
            <input
              type="radio"
              name={id}
              checked={asked.look === null}
              onChange={() => onAsk({ ...asked, look: null })}
            />
            <span className="clip-auto">
              <Wand2 aria-hidden="true" />
              From what each one says
            </span>
            Studio picks
          </label>
          {looks.map((look) => (
            <label key={look.id}>
              <input
                type="radio"
                name={id}
                checked={asked.look === look.id}
                onChange={() => onAsk({ ...asked, look: look.id })}
              />
              <img src={`/looks/${look.id}.jpg`} alt="" loading="lazy" />
              {look.name}
            </label>
          ))}
        </div>
      </fieldset>
    </div>
  );
}

/** Where a run is, in numbers, then every short it has finished so far. */
function Working({ recording: r }: { recording: Recording }) {
  if (r.state !== "working" || !r.progress) return null;
  const { heardMs, recordingMs, shorts } = r.progress;
  const again = shorts.findIndex((s) => s.id === r.only?.short);
  const at = shorts.findIndex((s) => s.state === "working");
  return (
    <>
      <p className="shorts-now" role="status">
        {again >= 0
          ? `Making short ${again + 1} again. The others stay as they are.`
          : !shorts.length
            ? heardMs
              ? `Heard ${clock(heardMs)} of ${clock(recordingMs)}`
              : "Reading the sound"
            : at < 0
              ? `${plural(ready(r))} ready`
              : `Making short ${at + 1} of ${shorts.length}. ${ready(r)} ready.`}
      </p>
      <Grid recording={r} />
    </>
  );
}

function Finished({
  recording: r,
  open,
  children,
}: {
  recording: Recording;
  open: boolean;
  children: ReactNode;
}) {
  const [shown, setShown] = useState(open);
  if (!shown)
    return (
      <Button className="watch" onClick={() => setShown(true)}>
        Show {plural(ready(r))}
      </Button>
    );
  const found = r.progress?.shorts.length ?? 0;
  return (
    <>
      <Grid recording={r} />
      {found < r.count && (
        <p className="shorts-now">
          You asked for up to {r.count}. Only {found}{" "}
          {found === 1 ? "stretch opens" : "stretches open"} on a strong line and{" "}
          {found === 1 ? "ends" : "end"} on a finished sentence.
        </p>
      )}
      {children}
    </>
  );
}

function Grid({ recording: r }: { recording: Recording }) {
  const shorts = r.progress?.shorts ?? [];
  if (!shorts.length) return null;
  return (
    <ol className="shorts" role="list" aria-label={"Shorts from " + r.name + ", best first"}>
      {shorts.map((short, i) => (
        <OneShort key={short.id} recording={r} short={short} place={i + 1} />
      ))}
    </ol>
  );
}

function OneShort({
  recording: r,
  short,
  place,
}: {
  recording: Recording;
  short: Short;
  place: number;
}) {
  const film = useRef<HTMLVideoElement>(null);
  const running = r.state === "working" || r.state === "waiting";
  // Each time it is made again it has another address, so the player loads the new film.
  const query = `short=${short.id}` + (short.state === "done" ? `&take=${short.take ?? 0}` : "");
  const api = `/api/shorts/${r.id}`;
  return (
    <li data-state={short.state}>
      <Picture src={`${api}?${query}`} short={short} running={running} film={film} />
      <div className="shorts-about">
        <h3>
          <span className="figure">{place}.</span> {short.title}
        </h3>
        <p className="faint">
          <span className="figure">
            {clock(short.sourceStartMs)} to {clock(short.sourceEndMs)}
          </span>
          {short.state === "done" && (
            <>
              , {clock(short.durationMs)} long, {label(short.made)}
            </>
          )}
        </p>
        <p>{short.reason}</p>
        {short.state === "done" && (
          <>
            {running && r.only?.short === short.id && (
              <Status tone="working">Making this one again. This is the film from before.</Status>
            )}
            {!running && short.problem && (
              <Status tone="danger">
                Making it again did not work, so this is the film from before. {short.problem}
              </Status>
            )}
            {short.sensitive.length > 0 && (
              <Status tone="pending">
                This touches on {short.sensitive.map((s) => s.replaceAll("_", " ")).join(", ")}.
                Watch it with that in mind before you post it.
              </Status>
            )}
            <a
              className="btn"
              href={`${api}?${query}&download`}
              download
              aria-label={"Download " + short.title}
            >
              <Download aria-hidden="true" />
              Download
            </a>
            {!running && (
              <div className="shorts-fix" role="group" aria-label={"Change short " + place}>
                <WordsToCheck words={r.words[short.id]} url={`${api}/edges?${query}`} />
                <FixWords
                  id={`${r.id}:${query}`}
                  url={`${api}/words?${query}`}
                  heard={short.id in r.words}
                  film={film}
                  missing={<NoWords url={`${api}/edges?${query}`} />}
                />
                <MoveEdges url={`${api}/edges?${query}`} />
              </div>
            )}
          </>
        )}
      </div>
    </li>
  );
}

/** What the film lacks of the words that were fixed: all since it was made, or some since it moved. */
function WordsToCheck({ words, url }: { words?: Recording["words"][string]; url: string }) {
  const { busy, problem, remake } = useRemake(url);
  if (!words) return null;
  return (
    <>
      {words.lost.length > 0 && (
        <Status tone="pending">
          After the move, Studio could not tell where these words you fixed belong:{" "}
          {words.lost.map(({ text, atMs }) => `${text} near ${clock(atMs)}`).join(", ")}. Check them
          with Fix the words.
        </Status>
      )}
      {words.stale && <WordsNotInFilm busy={busy} onRemake={() => void remake()} />}
      {problem && (
        <p role="alert">
          <Status tone="danger">{problem}</Status>
        </p>
      )}
    </>
  );
}

function NoWords({ url }: { url: string }) {
  const { busy, problem, remake } = useRemake(url);
  return (
    <>
      <p role="status">
        This short was made before Studio kept its words. Make it again, then you can fix them here.
      </p>
      <Button icon={RotateCcw} busy={busy} disabled={busy} onClick={() => void remake()}>
        Make it again
      </Button>
      {problem && (
        <p role="alert">
          <Status tone="danger">{problem}</Status>
        </p>
      )}
    </>
  );
}

/** The short itself, or in its place what is happening to it. */
function Picture({
  src,
  short,
  running,
  film,
}: {
  src: string;
  short: Short;
  running: boolean;
  film: RefObject<HTMLVideoElement | null>;
}) {
  if (short.state === "done")
    return (
      <video
        ref={film}
        src={src}
        controls
        playsInline
        preload="metadata"
        aria-label={short.title}
      />
    );
  return (
    <div className="shorts-blank">
      {short.state === "failed" ? (
        <Status tone="danger">{short.message}</Status>
      ) : !running ? (
        <Status tone="neutral">Not made yet</Status>
      ) : short.state === "working" ? (
        <Status tone="working">Making this one</Status>
      ) : (
        <Status tone="neutral">Waiting its turn</Status>
      )}
    </div>
  );
}

/** Carry on with what is missing, or choose again. What is finished and still asked for is kept. */
function More({
  recording: r,
  again,
  looks,
}: {
  recording: Recording;
  again: Again;
  looks: Look[];
}) {
  const { look, language, count, lengthSec } = r;
  const [asked, setAsked] = useState<Asked | null>(null);
  const shorts = r.progress?.shorts ?? [];
  const missing = shorts.length - ready(r);
  if (!asked)
    return (
      <div className="shorts-more">
        {(missing > 0 || r.state === "failed") && (
          <Button icon={RotateCcw} onClick={() => again({ look, language, count, lengthSec })}>
            {ready(r) ? `Try the other ${missing === 1 ? "one" : missing} again` : "Try again"}
          </Button>
        )}
        <Button icon={Wand2} onClick={() => setAsked({ look, language, count, lengthSec })}>
          Change the choices
        </Button>
      </div>
    );
  return (
    <>
      <Choices asked={asked} onAsk={setAsked} looks={looks} />
      <div className="clip-again">
        <span className="faint">
          Another language, length or look makes new shorts in place of these, even of the ones you
          changed. Asking for fewer removes the rest. Download the ones you want to keep first.
        </span>
        <Button onClick={() => setAsked(null)}>Cancel</Button>
        <Button variant="primary" onClick={() => again(asked)}>
          Make the shorts
        </Button>
      </div>
    </>
  );
}
