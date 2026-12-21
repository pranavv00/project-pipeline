import type { Beat, Cutaway, TranscriptWord, SpokenNumber } from "@studio/core";
import { CutawayView, cutawayUsesLightPage } from "../cutaways";
import { fitSingleLine, measureReelText } from "../fonts";
import {
  absolute,
  back,
  clip,
  Clouds,
  colors,
  cream,
  hero,
  Label,
  land,
  navy,
  Paper,
  progress,
  red,
  serif,
  Sticker,
  strip,
  Tape,
} from "./paper";
import { Clock, MapCard, Pair, Rays } from "./props";

interface SheetProps {
  beat: Beat;
  words: TranscriptWord[];
  start: number;
  end: number;
  index: number;
  now: number;
  card?: Cutaway | undefined;
  showCard: boolean;
  final: boolean;
}
function linesOf(words: TranscriptWord[], limit: number) {
  const lines: TranscriptWord[][] = [];
  for (const word of words) {
    const last = lines.at(-1);
    if (last && [...last, word].map((w) => w.roman).join(" ").length <= limit) last.push(word);
    else lines.push([word]);
  }
  return lines;
}
function Question({
  words,
  elapsed,
  bg,
}: {
  words: TranscriptWord[];
  elapsed: number;
  bg: string;
}) {
  const tail = clip(words, 30, true, words.length);
  const lines = linesOf(tail.length ? tail : words.slice(-4), 16)
    .slice(-3)
    .map((line) => line.map((w) => w.roman).join(" "));
  lines[0] = lines[0]!.replace(/^./u, (c) => c.toUpperCase());
  lines[lines.length - 1] = lines.at(-1)!.replace(/[.,!?]+$/u, "") + "?";
  const size = Math.min(...lines.map((s) => fitSingleLine(s, "serifItalic", 400, 600, 92, 28)));
  const t = back(progress(elapsed, 420), 1.3);
  const reveal = progress(elapsed - 400, 250 * lines.length + 400);
  return (
    <>
      <div
        style={{
          ...absolute,
          ...serif,
          fontStyle: "italic",
          left: 40,
          top: 186,
          width: 700,
          boxSizing: "border-box",
          background:
            "linear-gradient(transparent 76px,#1f3a6e47 76px 79px,transparent 79px) 0 28px/100% 96px #fffdf6",
          borderLeft: "8px solid #b5382a8c",
          boxShadow: "5px 9px 0 #3c2c1433",
          padding: "40px 30px 30px 40px",
          fontSize: size,
          lineHeight: "96px",
          color: navy,
          opacity: t,
          transform: `translateY(${-420 * (1 - t)}px) rotate(${-14 + 11 * t}deg)`,
        }}
      >
        <div style={{ clipPath: `inset(0 ${100 * (1 - reveal)}% 0 0)` }}>
          {lines.map((line, i) => (
            <div key={i}>{line}</div>
          ))}
        </div>
      </div>
      <Tape left={330} top={164} angle={-4} t={1 - (1 - progress(elapsed - 360, 140)) ** 4} />
      <Sticker left={760} top={60} size={200} bg={bg} angle={10} elapsed={elapsed - 150}>
        <span style={{ ...hero, fontSize: 150, color: bg === navy ? cream : navy }}>?</span>
      </Sticker>
    </>
  );
}
function Stat({ num, elapsed, right }: { num: SpokenNumber; elapsed: number; right: boolean }) {
  // Never interpolate a spoken figure, including on cover frames. Only the ruler grows.
  const [big, ...rest] = num.display.split(/\s+/);
  const unit = rest.join(" ");
  const size = fitSingleLine(big!, "serifItalic", 600, 520, 260, 32, -0.02);
  const t = back(progress(elapsed - 200, 200), 1.6);
  const left = right ? 405 : 70;
  return (
    <>
      <div style={{ ...absolute, ...hero, left, top: 150, fontSize: size, ...land(elapsed + 40) }}>
        {big}
      </div>
      {unit && (
        <div
          style={{
            ...strip,
            left: left + 20,
            top: 150 + size * 1.02,
            fontSize: fitSingleLine(unit, "serifItalic", 400, 430, 50, 24),
            opacity: t,
            transform: `rotate(-2deg) scaleX(${0.3 + 0.7 * t})`,
          }}
        >
          {unit}
        </div>
      )}
      {["#a9c9e6", "#f3c94f", "#f0b9a8", navy].map((background, j) => (
        <div
          key={j}
          style={{
            ...absolute,
            left: (right ? 60 : 620) + 82 * j,
            bottom: 140,
            width: 70,
            height: 90 + 70 * j,
            background,
            border: "8px solid " + cream,
            borderBottom: "none",
            boxSizing: "border-box",
            boxShadow: "3px 0 0 #3c2c142e",
            transformOrigin: "50% 100%",
            transform: `scaleY(${back(progress(elapsed - j * 80, 400), 1.4)})`,
          }}
        />
      ))}
    </>
  );
}

/** A sheet is anchored to a planned beat. Never rescore speech or invent a concept. */
export function Sheet({ beat, words, start, end, index, now, card, showCard, final }: SheetProps) {
  const chunk = words.slice(beat.words.first, beat.words.last + 1);
  const variant = card?.variant ?? index;
  const right = variant % 2 === 1;
  const bg = colors[variant % colors.length]!;
  const elapsed = now - start;
  // A short final beat still needs a resolved page before its last frame.
  const span = Math.max(1, end - start - 70);
  const pageTime = elapsed * Math.max(1, 1800 / span);
  const earliest = start + Math.min(index ? 450 : 50, span * 0.35);
  const label = { now: final ? Infinity : now, earliest };
  const graphic = showCard ? card?.graphic : undefined;
  const shared = graphic && cutawayUsesLightPage(graphic);
  const num = beat.numbers[0];
  const stat = num && (!graphic || graphic === "stat");
  const question = graphic === "question" || (!graphic && beat.kinds.includes("question"));
  const map = beat.concepts.find((c) => ["world", "india", "travel"].includes(c.name));
  const clock = beat.concepts.find((c) => ["time", "calendar"].includes(c.name));
  const [one, two] = beat.concepts.filter((c) => c.name !== "person");
  const pair = !map && !clock && one && two;
  const face =
    shared || stat || question || pair
      ? "graph"
      : map || clock
        ? "sepia"
        : (["sky", "blush", "sky", "mint", "sepia"] as const)[index % 5]!;
  const slide =
    index && !final
      ? (index % 2 ? 1 : -1) * (1 - progress(elapsed, Math.min(420, span * 0.4))) ** 4
      : 0;
  const onset = (i: number) => words[i]!.cutStartMs;
  const since = (at: number) => (final ? Infinity : now - at);
  const focus = beat.emphasis;
  const negative = beat.kinds.includes("verdict_no"),
    positive = beat.kinds.includes("verdict_yes");
  function content() {
    if (shared && card) {
      const firstItem = beat.items[0] ?? beat.comparison?.left;
      return (
        <>
          {firstItem && (
            <Label
              {...label}
              words={clip(words.slice(beat.words.first, firstItem.words.first), 24, true)}
              left={84}
              top={36}
            />
          )}
          <div
            data-collage-cards={graphic === "flow" ? "flow" : "torn"}
            style={{
              ...absolute,
              left: 4,
              top: graphic === "flow" ? -260 : -395,
              width: 960,
              height: 1920,
              pointerEvents: "none",
            }}
          >
            <CutawayView
              cutaway={card}
              beat={beat}
              words={words}
              width={960}
              height={1920}
              cutMs={now}
            />
          </div>
        </>
      );
    }
    if (stat) {
      const lead = words.slice(beat.words.first, num.words.first);
      const near = clip(lead, 24, true);
      // On a long lead-in, show the opening words until the adjacent label arrives.
      const adjacentAt = near[0]?.cutStartMs ?? start;
      const waiting = adjacentAt > start + 900 && now < adjacentAt - 40;
      return (
        <>
          <Label {...label} words={waiting ? clip(lead) : near} left={right ? 300 : 70} top={70} />
          <Stat num={num} right={right} elapsed={since(onset(num.words.first))} />
        </>
      );
    }
    if (question)
      return (
        <>
          <Label {...label} words={clip(chunk, 20)} left={84} top={100} />
          <Question words={chunk} elapsed={final ? Infinity : pageTime - 250} bg={bg} />
        </>
      );
    if (focus === null && !pair && !map && !clock && !graphic && !negative && !positive)
      return linesOf(chunk, 18)
        .slice(-3)
        .map((line, j) => (
          <Label
            {...label}
            words={line}
            key={j}
            left={84 + (j % 2) * 90}
            top={120 + j * 125}
            angle={[-2, 1.5, -1][j]}
            size={72}
          />
        ));
    const key = focus ?? beat.words.last;
    const txt =
      words[key]!.roman.replace(/[.,?!;:]+$/u, "").replace(/^./u, (c) => c.toUpperCase()) +
      (negative ? "." : "");
    const size = fitSingleLine(
      txt,
      "serifItalic",
      600,
      map || clock || pair ? 440 : 740,
      232,
      28,
      -0.02,
    );
    const left =
      (!right || map || clock || pair
        ? 84
        : Math.max(84, 770 - measureReelText(txt, "serifItalic", 600, size, -0.02))) +
      (negative ? 26 : 0);
    const top = pair ? 390 : 260;
    const heroAt = Math.min(
      start + span * 0.6,
      Math.max(start + (index ? 450 : 100), Math.min(onset(key), start + 1100)),
    );
    const t = 1 - (1 - progress(since(heroAt) + 30, 180)) ** 5;
    const sx = left < 380 ? 720 : 70;
    const icon = negative ? "cross" : positive ? "check" : one?.icon;
    const pop = since(
      Math.max(start + 100, one && !negative && !positive ? onset(one.word) : heroAt),
    );
    return (
      <>
        <div
          style={{
            ...absolute,
            ...hero,
            left,
            top,
            fontSize: size,
            ...(negative
              ? {
                  color: red,
                  opacity: t,
                  transform: `scale(${1 + 0.7 * (1 - t)}) rotate(${-8 + 4 * t}deg)`,
                }
              : land(since(heroAt) + 40)),
          }}
        >
          {txt}
        </div>
        <Label
          {...label}
          words={clip(words.slice(beat.words.first, key), 24, true)}
          left={left + 20}
          top={top - 66}
          maxWidth={map ? 420 : sx === 720 && icon ? 680 - left : 880 - left}
        />
        <Label
          {...label}
          words={clip(words.slice(key + 1, beat.words.last + 1))}
          left={right ? 90 : Math.min(470, left + 200)}
          top={top + size + 8}
          angle={2}
        />
        {map ? (
          <MapCard
            elapsed={since(Math.max(start + 150, Math.min(onset(map.word) - 300, end - 1350)))}
            place={words[map.word]!.roman}
          />
        ) : clock ? (
          <Clock
            elapsed={since(Math.max(start + 100, onset(clock.word) - 100))}
            t={progress(elapsed, Math.max(500, end - start))}
          />
        ) : pair ? (
          <Pair
            first={one.icon}
            second={two.icon}
            firstElapsed={since(onset(one.word))}
            elapsed={final ? Infinity : elapsed}
            secondElapsed={since(Math.min(onset(two.word), end - 400))}
            bg={bg}
          />
        ) : icon ? (
          <>
            <Sticker
              left={sx}
              bg={negative ? red : positive ? colors[0]! : bg}
              angle={right ? 8 : -8}
              elapsed={pop}
              square={variant % 3 === 1}
              icon={icon}
            />
            {positive && <Rays elapsed={pop} left={sx} />}
          </>
        ) : null}
      </>
    );
  }
  return (
    <div
      data-reel-beat={beat.id}
      data-cutaway={shared ? undefined : graphic}
      style={{
        ...absolute,
        left: 56,
        top: 210,
        width: 968,
        height: 780,
        transform: `translateX(${1100 * slide}px) rotate(${6 * slide}deg)`,
      }}
    >
      <Paper seed={index + 1} face={face} />
      {face === "sky" && <Clouds right={right} t={progress(elapsed, end - start + 450)} />}
      <div
        style={{
          ...absolute,
          inset: 0,
          transform: `scale(${1 + 0.025 * progress(elapsed, end - start + 450)})`,
        }}
      >
        {content()}
      </div>
    </div>
  );
}
