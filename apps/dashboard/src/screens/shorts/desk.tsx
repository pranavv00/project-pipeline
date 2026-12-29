"use client";
import type { Short } from "@studio/core";
import { Download, RotateCcw, Wand2 } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import type { Asked, Recording } from "../../shorts";
import { label } from "../../ui/format";
import { Button, Status } from "../../ui/parts";
import { EditDesk, type Again } from "../podcast/edit-desk";
import { clock } from "../podcast/model";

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
  const at = shorts.findIndex((s) => s.state === "working");
  return (
    <>
      <p className="shorts-now" role="status">
        {!shorts.length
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
        <li key={short.id} data-state={short.state}>
          <Picture id={r.id} short={short} running={r.state === "working"} />
          <h3>
            <span className="figure">{i + 1}.</span> {short.title}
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
          {short.state === "done" && short.sensitive.length > 0 && (
            <Status tone="pending">
              This touches on {short.sensitive.map((s) => s.replaceAll("_", " ")).join(", ")}. Watch
              it with that in mind before you post it.
            </Status>
          )}
          {short.state === "done" && (
            <a
              className="btn"
              href={`/api/shorts/${r.id}?short=${short.id}&download`}
              download
              aria-label={"Download " + short.title}
            >
              <Download aria-hidden="true" />
              Download
            </a>
          )}
        </li>
      ))}
    </ol>
  );
}

/** The short itself, or in its place what is happening to it. */
function Picture({ id, short, running }: { id: string; short: Short; running: boolean }) {
  if (short.state === "done")
    return (
      <video
        src={`/api/shorts/${id}?short=${short.id}`}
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
          Another language, length or look makes new shorts in place of these, and asking for fewer
          removes the rest. Download the ones you want to keep first.
        </span>
        <Button onClick={() => setAsked(null)}>Cancel</Button>
        <Button variant="primary" onClick={() => again(asked)}>
          Make the shorts
        </Button>
      </div>
    </>
  );
}
