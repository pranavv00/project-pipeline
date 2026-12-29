"use client";
import { RotateCcw, Wand2 } from "lucide-react";
import { useId, useRef, useState } from "react";
import type { Asked, Clip } from "../../clips";
import { label } from "../../ui/format";
import { Button, Status } from "../../ui/parts";
import { EditDesk, type Again } from "../podcast/edit-desk";
import { clock } from "../podcast/model";
import { FixWords, WordsNotInFilm } from "./words";

type Look = { id: NonNullable<Asked["look"]>; name: string; summary: string };
type Done = Extract<Clip, { state: "done" }>;

const STEPS = ["Cutting the pauses", "Listening to your words", "Drawing the edit", "Checking it"];
const LANGUAGES = [
  ["hinglish", "Hindi and English"],
  ["en", "English"],
  ["hi", "Hindi"],
] as const;

const wordsAt = (c: Clip) => `/api/clip/${c.id}/words`;

/** Why Studio picks a look, after the rules in @studio/core's chooseLook. The rest are never its pick. */
const WHY: Partial<Record<Look["id"], string>> = {
  data: "you say two numbers or more",
  explainer: "you explain steps or an idea",
  kinetic: "you make several strong points",
  editorial: "you ask two questions or more",
  chat: "you ask about people, posts or feelings",
  tape: "you talk about home, a sad time or a mistake",
  marker: "you give a list or compare two things",
  minimal: "it keeps you in front, with little drawn over you",
};

export function ClipDesk({
  clips,
  heard,
  stale,
  looks,
}: {
  clips: Clip[];
  /** The clips whose words were kept. */
  heard: string[];
  /** The clips whose film lacks words that were corrected since. */
  stale: string[];
  looks: Look[];
}) {
  const [asked, setAsked] = useState<Asked>({ look: null, language: "hinglish" });
  return (
    <EditDesk
      noun="clip"
      items={clips}
      steps={STEPS}
      hint="You, talking to the camera, filmed upright. 3 seconds to 10 minutes."
      choices={asked}
      options={<Choices asked={asked} onAsk={setAsked} looks={looks} />}
      summary={(c) =>
        `${clock(c.durationMs)} long, ${(c.removedMs / 1000).toFixed(1)} s of pauses cut`
      }
      failed={(c, again) =>
        c.size > 0 && (
          <div className="clip-failed">
            <Remake clip={c} look={c.look} again={again} looks={looks} />
            {heard.includes(c.id) && <FixWords id={c.id} url={wordsAt(c)} heard />}
          </div>
        )
      }
      finished={(c, first, again) => (
        <Film
          clip={c}
          heard={heard.includes(c.id)}
          stale={stale.includes(c.id)}
          open={first}
          again={again}
          looks={looks}
        />
      )}
    />
  );
}

/** The language spoken, then the look. Each look shows a moment of its real sample and plays it on hover. */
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
      <fieldset className="clip-language">
        <legend>You speak</legend>
        {LANGUAGES.map(([language, name]) => (
          <label key={language}>
            <input
              type="radio"
              name={id + "language"}
              checked={asked.language === language}
              onChange={() => onAsk({ ...asked, language })}
            />
            {name}
          </label>
        ))}
      </fieldset>
      <fieldset>
        <legend>Look</legend>
        <div className="clip-looks">
          <label>
            <input
              type="radio"
              name={id + "look"}
              checked={asked.look === null}
              onChange={() => onAsk({ ...asked, look: null })}
            />
            <span className="clip-auto">
              <Wand2 aria-hidden="true" />
              From what you say
            </span>
            Studio picks
          </label>
          {looks.map((look) => (
            <label key={look.id} title={look.summary}>
              <input
                type="radio"
                name={id + "look"}
                checked={asked.look === look.id}
                onChange={() => onAsk({ ...asked, look: look.id })}
              />
              <Sample id={look.id} />
              {look.name}
            </label>
          ))}
        </div>
      </fieldset>
    </div>
  );
}

function Sample({ id }: { id: string }) {
  const video = useRef<HTMLVideoElement>(null);
  return (
    <video
      ref={video}
      src={`/looks/${id}.mp4`}
      poster={`/looks/${id}.jpg`}
      muted
      loop
      playsInline
      preload="none"
      aria-hidden="true"
      onPointerEnter={(e) =>
        e.pointerType !== "touch" && void video.current?.play().catch(() => {})
      }
      onPointerLeave={() => video.current?.pause()}
    />
  );
}

/** Make the same clip again, in the same look or another. */
function Remake({
  clip: c,
  look,
  again,
  looks,
}: {
  clip: Clip;
  look: Asked["look"];
  again: Again;
  looks: Look[];
}) {
  const [asked, setAsked] = useState<Asked | null>(null);
  const failed = c.state === "failed";
  if (!asked)
    return (
      <Button
        className="watch"
        icon={failed ? RotateCcw : Wand2}
        onClick={() => setAsked({ look, language: c.language })}
      >
        {failed ? "Change it and try again" : "Try another look"}
      </Button>
    );
  return (
    <>
      <Choices asked={asked} onAsk={setAsked} looks={looks} />
      <div className="clip-again">
        <span className="faint">
          {!failed &&
            "Once it is finished, the new edit replaces this one. Download this one to keep both."}
        </span>
        <Button onClick={() => setAsked(null)}>Cancel</Button>
        <Button variant="primary" onClick={() => again(asked)}>
          Edit it again
        </Button>
      </div>
    </>
  );
}

/** The finished reel, why it looks that way, and the way to another look. */
function Film({
  clip: c,
  heard,
  stale,
  open,
  again,
  looks,
}: {
  clip: Done;
  heard: boolean;
  stale: boolean;
  open: boolean;
  again: Again;
  looks: Look[];
}) {
  const [shown, setShown] = useState(open);
  const film = useRef<HTMLVideoElement>(null);
  if (!shown)
    return (
      <Button className="watch" onClick={() => setShown(true)}>
        Watch it
      </Button>
    );
  return (
    <div className="clip-film">
      <video
        ref={film}
        src={"/api/clip/" + c.id}
        controls
        playsInline
        preload="metadata"
        aria-label={"The edit of " + c.name}
      />
      <div className="clip-about">
        <p>
          <b>{label(c.made)}</b>
          {c.look
            ? "You picked this look."
            : `Studio picked this look: ${WHY[c.made] ?? "it suits what you say"}.`}
        </p>
        {c.sensitive.length > 0 && (
          <Status tone="pending">
            This touches on {c.sensitive.map((s) => s.replaceAll("_", " ")).join(", ")}. Watch it
            with that in mind before you post it.
          </Status>
        )}
        {stale && (
          <WordsNotInFilm
            onRemake={() => again({ look: c.look, language: c.language, keep: c.made })}
          />
        )}
        <FixWords
          id={c.id}
          url={wordsAt(c)}
          heard={heard}
          film={film}
          missing={
            <p role="status">
              This clip was edited before Studio kept its words. Edit it once more with Try another
              look, in any look, then you can fix them here.
            </p>
          }
        />
        <Remake clip={c} look={c.made} again={again} looks={looks} />
      </div>
    </div>
  );
}
