import type { CaptionGroup, EditPlan, TranscriptWord } from "@studio/core";
import { fitBlock, reelFontCss } from "../fonts";
import { framingAtFrame } from "../footage";
import { FootageLayer } from "../footage-layer";
import { ReelIcon } from "../icon";
import type { LookRenderProps } from "../minimal";
import { back, cardAt, clamp, easeOut, isLastFrame } from "../motion";
import { Attachment, ATTACHMENT_H } from "./attachment";

export const ink = "#15131f",
  violet = "#5b3df5",
  bubble = "#ffffff",
  page = "#e9e4fb";

const THREAD = { left: 64, width: 868, bottom: 1560 };
const GAP = 18;
const SIZE = { max: 64, min: 56 };
const FACE_H = 860;
const FACE_TOP = 216;

interface Message {
  group: CaptionGroup;
  index: number;
  lines: { index: number; word: TranscriptWord }[][];
  size: number;
  height: number;
}

/** Measures each caption group once as a bubble, so the thread can be stacked without the browser. */
export function chatMessages(plan: EditPlan): Message[] {
  return plan.captions.groups.map((group, index) => {
    const words = plan.transcript.words
      .slice(group.words.first, group.words.last + 1)
      .map((word, i) => ({ index: group.words.first + i, word }));
    const { lines, size } = fitBlock(words.map((w) => w.word.roman).join(" "), "lead", 600, {
      width: 660,
      maxLines: 2,
      maxSize: SIZE.max,
      minSize: SIZE.min,
    });
    let cursor = 0;
    const timed = lines.map((line) => {
      const count = line.split(" ").length;
      return words.slice(cursor, (cursor += count));
    });
    if (cursor < words.length) timed.at(-1)!.push(...words.slice(cursor));
    return { group, index, lines: timed, size, height: lines.length * size * 1.24 + 52 };
  });
}

function Bubble({
  plan,
  message,
  bottom,
  ms,
  final,
}: {
  plan: EditPlan;
  message: Message;
  bottom: number;
  ms: number;
  final: boolean;
}) {
  const { group, index, lines, size, height } = message;
  const loud = group.keyWords.length > 0;
  const pop = index === 0 || final ? 1 : back((ms - group.startMs) / 240, 1.6);
  // A sticker is the icon of something this message names, on the word that names it.
  const concept = plan.beats
    .flatMap((b) => b.concepts)
    .find((c) => c.word >= group.words.first && c.word <= group.words.last);
  const sticker = concept
    ? final
      ? 1
      : back((ms - plan.transcript.words[concept.word]!.cutStartMs) / 260, 2.4)
    : 0;
  return (
    <div
      data-reel-caption-group={index}
      style={{
        position: "absolute",
        left: 0,
        bottom,
        minWidth: 150,
        height,
        boxSizing: "border-box",
        padding: "26px 40px",
        borderRadius: "46px 46px 46px 12px",
        background: loud ? violet : bubble,
        color: loud ? "#fff" : ink,
        boxShadow: "0 10px 26px rgba(40,24,110,.16)",
        ...reelFontCss("lead", 600),
        fontSize: size,
        lineHeight: 1.24,
        whiteSpace: "pre",
        opacity: clamp(pop),
        transformOrigin: "0 100%",
        transform: `scale(${0.72 + 0.28 * pop})`,
      }}
    >
      {lines.map((line, i) => (
        <div key={i}>
          {line.map(({ index: at, word }, j) => (
            <span key={at} data-reel-word={at}>
              {(j ? " " : "") + word.roman}
            </span>
          ))}
        </div>
      ))}
      {concept && sticker > 0 && (
        <div
          data-chat-sticker={concept.icon}
          style={{
            position: "absolute",
            right: -74,
            top: -38,
            width: 100,
            height: 100,
            display: "grid",
            placeItems: "center",
            borderRadius: "50%",
            background: "#ffd84d",
            border: `6px solid ${page}`,
            opacity: clamp(sticker),
            transform: `scale(${sticker}) rotate(${-10 + 10 * sticker}deg)`,
          }}
        >
          <ReelIcon name={concept.icon} size={56} color={ink} />
        </div>
      )}
    </div>
  );
}

/** Three dots while the next message is about to arrive. */
function Typing({ ms, bottom }: { ms: number; bottom: number }) {
  return (
    <div
      data-chat-typing
      style={{
        position: "absolute",
        left: 0,
        bottom,
        display: "flex",
        gap: 14,
        padding: "34px 40px",
        borderRadius: "46px 46px 46px 12px",
        background: bubble,
      }}
    >
      {[0, 1, 2].map((i) => (
        <div
          key={i}
          style={{
            width: 20,
            height: 20,
            borderRadius: "50%",
            background: "#8d86ad",
            transform: `translateY(${-9 * Math.max(0, Math.sin(ms / 110 - i * 0.9))}px)`,
          }}
        />
      ))}
    </div>
  );
}

/**
 * The speaker's own words arrive as a message thread under a call window. Every
 * bubble is transcript text from the speaker. The look never draws a second
 * person, a name, a time or a messaging brand, so it cannot pass as a real chat.
 */
export function ChatReel(props: LookRenderProps) {
  const { plan, aspect, frame, fps, width, height } = props;
  const { cutMs: ms } = framingAtFrame(plan, aspect, frame, fps);
  const final = isLastFrame(plan, frame, fps);
  const card = cardAt(plan, ms);
  const open = card ? easeOut((ms - card.cut.startMs) / 240) : 0;
  const messages = chatMessages(plan);
  const sent = messages.filter((m) => m.group.startMs <= ms);
  const last = sent.at(-1);
  const next = messages[sent.length];
  const typing = !!next && !!last && ms >= last.group.endMs + 120 && ms < next.group.startMs;
  // A new bubble or an open attachment pushes the whole thread up.
  const push = last && last.index > 0 && !final ? easeOut((ms - last.group.startMs) / 200) : 1;
  let bottom = typing ? 110 : 0;
  const faceH = FACE_H - (ATTACHMENT_H + GAP - 90) * open;
  const threadTop = FACE_TOP + faceH + 24 + (ATTACHMENT_H + GAP) * open;
  return (
    <div
      data-reel-look="chat"
      data-reel-cut-ms={ms}
      style={{
        position: "relative",
        width,
        height,
        overflow: "hidden",
        backgroundColor: page,
        backgroundImage:
          "radial-gradient(circle,rgba(91,61,245,.16) 0 5px,transparent 6px),linear-gradient(180deg,#f4f1ff,#d9d0fa)",
        backgroundSize: "54px 54px,100% 100%",
        backgroundPosition: `0 ${-((ms * 0.012) % 54)}px,0 0`,
      }}
    >
      <div
        data-chat-window
        style={{
          position: "absolute",
          left: THREAD.left,
          top: FACE_TOP,
          width: 952,
          height: faceH,
          borderRadius: 64,
          overflow: "hidden",
          boxShadow: "0 24px 60px rgba(40,24,110,.3)",
        }}
      >
        <FootageLayer {...props} width={952} height={faceH} />
      </div>
      {card && (
        <div
          style={{
            position: "absolute",
            left: THREAD.left,
            top: FACE_TOP + faceH + 24,
            width: THREAD.width,
            height: ATTACHMENT_H,
            opacity: open,
            transform: `translateY(${70 * (1 - open)}px)`,
          }}
        >
          <Attachment {...card} />
        </div>
      )}
      <div
        style={{
          position: "absolute",
          left: THREAD.left,
          top: threadTop,
          width: 1080 - THREAD.left,
          height: THREAD.bottom - threadTop,
          // Room above for a sticker, then older messages slide away under the window.
          clipPath: "inset(-40px 0 -40px 0)",
        }}
      >
        {typing && <Typing ms={ms} bottom={0} />}
        {[...sent].reverse().map((message, i) => {
          const at = bottom - (i ? (1 - push) * (last!.height + GAP) : 0);
          bottom += message.height + GAP;
          // Only whole bubbles are drawn. A cut-off message is unreadable.
          if (i && at + message.height > THREAD.bottom - threadTop) return null;
          return (
            <Bubble
              key={message.index}
              {...{ plan, message, ms, final }}
              bottom={Math.max(0, at)}
            />
          );
        })}
      </div>
    </div>
  );
}
