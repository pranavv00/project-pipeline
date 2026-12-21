import type { AspectRatio, Beat, Cutaway, EditPlan } from "@studio/core";
import { avoidFaceBox, captionStateAtMs, ReelCaptionLayer } from "./caption-layer";
import { cutawayUsesLightPage, CutawayView } from "./cutaways";
import { fitSingleLine, reelFont, reelFontCss } from "./fonts";
import { cameraAtMs, faceRectPx, framingAtFrame, frameToCutMs, type PixelRect } from "./footage";
import { FootageLayer } from "./footage-layer";
import { wrap } from "../layout/text";

export interface LookRenderProps {
  plan: EditPlan;
  aspect: AspectRatio;
  cutSrc: string;
  frame: number;
  fps: number;
  width: number;
  height: number;
}

const stripTrailPunct = (s: string) => s.replace(/[.,!?;:]+$/u, "");
const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;

/** Finds the cutaway covering `cutMs`, or null when none is active. */
export function activeCutawayAtMs(cutaways: readonly Cutaway[], cutMs: number): Cutaway | null {
  return cutaways.find((c) => cutMs >= c.startMs && cutMs < c.endMs) ?? null;
}

/** Finds the beat whose spoken span contains `wordIndex`. */
function beatForWord(beats: readonly Beat[], wordIndex: number): Beat | undefined {
  return beats.find((b) => wordIndex >= b.words.first && wordIndex <= b.words.last);
}

/** Side choice matching `minimal.py`: clear the speaker's horizontal position, else alternate left/right. */
function emphasisSide(face: PixelRect | null, width: number, groupIndex: number): "left" | "right" {
  if (face) {
    const cx = (face.x + face.w / 2) / width;
    if (cx < 0.42) return "right";
    if (cx > 0.58) return "left";
  }
  return groupIndex % 2 === 0 ? "left" : "right";
}

/** Geometry computed for `minimal`'s active emphasis word block, exported for tests. */
export interface MinimalEmphasisLayout {
  side: "left" | "right";
  emphasisIndex: number;
  emphasisText: string;
  leadWords: string[];
  tailWords: string[];
  bigSize: number;
  smallSize: number;
  box: PixelRect;
}

/** Computes the emphasis block box and clears it of the frame's face box. */
export function layoutMinimalEmphasis(
  plan: EditPlan,
  activeGroupIndex: number,
  emphasisIndex: number,
  face: PixelRect | null,
  width: number,
  height: number,
): MinimalEmphasisLayout {
  const group = plan.captions.groups[activeGroupIndex]!;
  const words = plan.transcript.words;
  const side = emphasisSide(face, width, activeGroupIndex);
  const leadWords = words
    .slice(group.words.first, emphasisIndex)
    .map((w) => w.roman.toLocaleLowerCase("en-IN"));
  const emphasisText = stripTrailPunct(words[emphasisIndex]!.roman).toLocaleLowerCase("en-IN");
  const tailWords = words
    .slice(emphasisIndex + 1, group.words.last + 1)
    .map((w) => w.roman.toLocaleLowerCase("en-IN"));

  // Recipe inset: 64 px left; right keeps room clear of Reels UI buttons (152 px).
  const insetLeft = 64;
  const insetRight = 152;
  const availW = width - insetLeft - insetRight;
  const bigSize = fitSingleLine(emphasisText, "sans", 400, availW, 180, 88, -0.05);
  const smallSize = 56;
  const smallFont = reelFont("sans", 400);
  const leadLines = leadWords.length
    ? wrap(leadWords.join(" "), smallFont, smallSize, availW, -0.035)
    : [];
  const tailLines = tailWords.length
    ? wrap(tailWords.join(" "), smallFont, smallSize, availW, -0.035)
    : [];
  const blockH =
    leadLines.length * Math.round(smallSize * 1.12) +
    Math.round(bigSize * 0.94) +
    tailLines.length * Math.round(smallSize * 1.12);
  const rawBox: PixelRect = {
    x: insetLeft,
    y: 1396,
    w: availW,
    h: Math.max(96, blockH),
  };
  const box = avoidFaceBox(rawBox, face, 220, height - 160);
  return { side, emphasisIndex, emphasisText, leadWords, tailWords, bigSize, smallSize, box };
}

/**
 * The `minimal` look (`docs/research/kinoedits-skills-inventory.md` §2.24 and
 * `kit/scripts/styles/minimal.py`):
 * - Warm dark grade via overlay tint + radial/linear vignette (no CSS filter on
 *   the footage element itself — preserves `minimal.py`'s layer order and avoids
 *   Chromium software filter quirks across machines).
 * - Thin white lowercase `Inter` 400 58 px phrases alternating left/right.
 * - Plan emphasis/key word rendered large with a 260 ms blur-to-sharp entrance,
 *   suppressing the ordinary caption during that group.
 * - Plan cutaways (`stat`, `question`, `list`, `compare`, `stamp`, `big_type`, ...).
 */
export function MinimalReel({ plan, aspect, cutSrc, frame, fps, width, height }: LookRenderProps) {
  const cutMs = frameToCutMs(frame, fps, plan.cut.cutDurationMs);
  const totalFrames = Math.max(1, Math.round((plan.cut.cutDurationMs * fps) / 1000));
  const isFinalFrame = frame >= totalFrames - 1;
  const resolved = framingAtFrame(plan, aspect, frame, fps);
  const camera = cameraAtMs(plan.camera, cutMs);
  const face = faceRectPx(resolved.key, width, height, camera.scale);
  const cutaway = activeCutawayAtMs(plan.cutaways, cutMs);
  const cutawayBeat = cutaway ? plan.beats.find((b) => b.id === cutaway.beat) : undefined;
  const lightCutaway = cutaway ? cutawayUsesLightPage(cutaway.graphic) : false;

  const activeCaption = captionStateAtMs(
    plan.captions,
    plan.transcript.words,
    cutMs,
    plan.cut.cutDurationMs,
    isFinalFrame,
  );
  // Emphasis word comes strictly from the plan: group.keyWords first, else active beat's emphasis.
  let emphasisIndex: number | null = null;
  if (activeCaption && !cutaway) {
    if (activeCaption.group.keyWords.length > 0) {
      emphasisIndex = activeCaption.group.keyWords[0]!;
    } else {
      const beat = beatForWord(plan.beats, activeCaption.group.words.first);
      if (
        beat &&
        beat.emphasis !== null &&
        beat.emphasis >= activeCaption.group.words.first &&
        beat.emphasis <= activeCaption.group.words.last
      ) {
        emphasisIndex = beat.emphasis;
      }
    }
  }

  const sideAlign: "left" | "right" = activeCaption
    ? emphasisSide(face, width, activeCaption.groupIndex)
    : "left";
  const emphasis =
    activeCaption && emphasisIndex !== null
      ? layoutMinimalEmphasis(plan, activeCaption.groupIndex, emphasisIndex, face, width, height)
      : null;

  const emphasisProgress =
    activeCaption && emphasis
      ? isFinalFrame || (activeCaption.groupIndex === 0 && activeCaption.group.startMs <= 40)
        ? 1
        : easeOutCubic(Math.max(0, Math.min(1, (cutMs - activeCaption.group.startMs) / 260)))
      : 0;
  const blurPx = (1 - emphasisProgress) * 14;

  const faceAttr = face
    ? `${Math.round(face.x)},${Math.round(face.y)},${Math.round(face.w)},${Math.round(face.h)}`
    : "";

  return (
    <div
      data-reel-look="minimal"
      data-reel-face-box={faceAttr}
      data-reel-cut-ms={cutMs}
      style={{
        position: "relative",
        width,
        height,
        overflow: "hidden",
        backgroundColor: "#0a0705",
      }}
    >
      <FootageLayer
        plan={plan}
        aspect={aspect}
        cutSrc={cutSrc}
        frame={frame}
        fps={fps}
        width={width}
        height={height}
      />
      {/* Warm dark grade overlay (replaces FFmpeg-only darkness for synthetic clips with zero CSS filter on video). */}
      <div
        data-reel-vignette
        style={{
          position: "absolute",
          inset: 0,
          backgroundColor: "rgba(34, 16, 4, 0.22)",
          backgroundImage: [
            "radial-gradient(86% 62% at 50% 42%, rgba(20,10,2,0) 46%, rgba(20,10,2,0.62) 100%)",
            "linear-gradient(180deg, rgba(20,10,2,0.12) 0%, rgba(20,10,2,0) 30%, rgba(20,10,2,0.48) 100%)",
          ].join(","),
          pointerEvents: "none",
        }}
      />
      {cutaway && cutawayBeat ? (
        <CutawayView
          cutaway={cutaway}
          beat={cutawayBeat}
          words={plan.transcript.words}
          cutMs={cutMs}
          width={width}
          height={height}
          plan={plan}
          aspect={aspect}
          cutSrc={cutSrc}
          frame={frame}
          fps={fps}
        />
      ) : null}
      {emphasis && activeCaption ? (
        <div
          data-reel-emphasis={emphasis.emphasisIndex}
          data-reel-caption-group={activeCaption.groupIndex}
          data-reel-caption-held={activeCaption.heldToEnd || isFinalFrame ? "true" : "false"}
          data-reel-caption-box={`${Math.round(emphasis.box.x)},${Math.round(emphasis.box.y)},${Math.round(emphasis.box.w)},${Math.round(emphasis.box.h)}`}
          data-reel-font-size={emphasis.bigSize}
          style={{
            position: "absolute",
            left: emphasis.box.x,
            top: emphasis.box.y,
            width: emphasis.box.w,
            textAlign: emphasis.side,
            color: "#ffffff",
            textShadow: "0 4px 30px rgba(0,0,0,0.5)",
            opacity: emphasisProgress,
            filter: blurPx > 0.2 ? `blur(${blurPx.toFixed(1)}px)` : undefined,
            transform: `scale(${1 + (1 - emphasisProgress) * 0.06})`,
            transformOrigin: emphasis.side === "left" ? "0% 50%" : "100% 50%",
          }}
        >
          {emphasis.leadWords.length > 0 ? (
            <div
              style={{
                ...reelFontCss("sans", 400),
                fontSize: emphasis.smallSize,
                lineHeight: 1.12,
                letterSpacing: "-0.035em",
                marginBottom: 6,
              }}
            >
              {emphasis.leadWords.join(" ")}
            </div>
          ) : null}
          <div
            style={{
              ...reelFontCss("sans", 400),
              fontSize: emphasis.bigSize,
              lineHeight: 0.94,
              letterSpacing: "-0.05em",
              whiteSpace: "nowrap",
            }}
          >
            {emphasis.emphasisText}
          </div>
          {emphasis.tailWords.length > 0 ? (
            <div
              style={{
                ...reelFontCss("sans", 400),
                fontSize: emphasis.smallSize,
                lineHeight: 1.12,
                letterSpacing: "-0.035em",
                marginTop: 8,
              }}
            >
              {emphasis.tailWords.join(" ")}
            </div>
          ) : null}
        </div>
      ) : (
        <ReelCaptionLayer
          captions={plan.captions}
          transcriptWords={plan.transcript.words}
          cutMs={cutMs}
          cutDurationMs={plan.cut.cutDurationMs}
          isFinalFrame={isFinalFrame}
          x={64}
          top={1396}
          width={width - 64 - 152}
          minTop={220}
          maxBottom={height - 160}
          face={face}
          fontKey="sans"
          weight={400}
          size={58}
          minSize={56}
          letterSpacingEm={-0.035}
          lowercase
          align={sideAlign}
          color={lightCutaway ? "#26302a" : "#ffffff"}
          keyColor={lightCutaway ? "#125c39" : "#ffffff"}
          textShadow={lightCutaway ? "none" : "0 2px 20px rgba(0,0,0,0.55)"}
        />
      )}
    </div>
  );
}
