import type { Transcript } from "../footage";
import { phraseBoundary } from "./group";

function timestamp(ms: number, separator: string) {
  const pad = (n: number) => String(Math.floor(n)).padStart(2, "0");
  return (
    [pad(ms / 3600000), pad((ms / 60000) % 60), pad((ms / 1000) % 60)].join(":") +
    separator +
    String(ms % 1000).padStart(3, "0")
  );
}

function subtitles(t: Transcript, vtt: boolean) {
  const blocks: string[] = [];
  let lines: string[] = [],
    start = 0,
    end = 0;
  const time = (ms: number) => timestamp(ms, vtt ? "." : ",");
  function flush() {
    if (!lines.length) return;
    blocks.push(
      [
        ...(vtt ? [] : [String(blocks.length + 1)]),
        `${time(start)} --> ${time(end)}`,
        ...lines,
      ].join("\n"),
    );
    lines = [];
  }
  for (const [index, word] of t.words.entries()) {
    if (index && phraseBoundary(t, index)) flush();
    const text = word.roman.replace(/\s+/gu, " ");
    const line = lines.at(-1);
    if (line && line.length + 1 + text.length <= 42) lines[lines.length - 1] += " " + text;
    else {
      if (lines.length === 2 || text.length > 42) flush();
      if (!lines.length) start = word.cutStartMs;
      // Split exceptional long identifiers without truncating the spelling.
      const pieces = text.match(/.{1,42}/gu)!;
      const pages = Math.ceil(pieces.length / 2);
      if (pages > word.cutEndMs - word.cutStartMs)
        throw new RangeError("Word too long for subtitle timing");
      for (let i = 0; i < pieces.length; i += 2) {
        if (i) {
          end = word.cutStartMs + Math.floor(((word.cutEndMs - word.cutStartMs) * i) / (2 * pages));
          flush();
          start = end;
        }
        lines.push(...pieces.slice(i, i + 2));
      }
    }
    end = word.cutEndMs;
  }
  flush();
  return (vtt ? "WEBVTT\n\n" : "") + blocks.join("\n\n") + "\n";
}

/** Write numbered Roman subtitle cues on the edit clock. */
export function toSrt(t: Transcript) {
  return subtitles(t, false);
}

/** Write the same Roman cues with WebVTT timestamps. */
export function toWebVtt(t: Transcript) {
  return subtitles(t, true);
}
