import { createRequire } from "node:module";
import { createElement, type ReactElement } from "react";
import { checkPlan, LOOKS, type EditPlan, type LookId } from "@studio/core";
import { describe, expect, it } from "vitest";
import {
  ChatReel,
  chatMessages,
  doodleBox,
  faceRectPx,
  framingAtFrame,
  glitchAt,
  IMPLEMENTED_REEL_LOOKS,
  KineticReel,
  kineticPages,
  KINETIC_LAYOUTS,
  MarkerReel,
  measureReelText,
  TapeReel,
} from "../../src/reel";
import { spokenPlan } from "./speaker";

// https://react.dev/reference/react-dom/server/renderToStaticMarkup
const { renderToStaticMarkup } = createRequire(import.meta.url)("react-dom/server") as {
  renderToStaticMarkup: (element: ReactElement) => string;
};

const LOOK = { kinetic: KineticReel, tape: TapeReel, chat: ChatReel, marker: MarkerReel };
type StudioLook = keyof typeof LOOK;
const studioLooks = Object.keys(LOOK) as StudioLook[];
const plans = Object.fromEntries(studioLooks.map((id) => [id, spokenPlan(id)])) as Record<
  StudioLook,
  EditPlan
>;
const lastFrame = (plan: EditPlan) => Math.round((plan.cut.cutDurationMs * 30) / 1000) - 1;

function at(id: StudioLook, frame: number, plan = plans[id]) {
  return renderToStaticMarkup(
    createElement(LOOK[id], {
      plan,
      frame,
      fps: 30,
      width: 1080,
      height: 1920,
      aspect: "9:16",
      cutSrc: "",
    }),
  );
}

const SPEECHES = [
  undefined,
  "Why do most people quit after two weeks? They want results now. I worked on this for 3 months and nothing happened. " +
    "Then 40 people wrote to me in one day. Do not stop. That is the only secret, and it is really simple.",
  "Aaj main aapko apni kahani batata hoon. Mera phone toot gaya aur mera business band ho gaya. " +
    "Kisi ne madad nahi ki. Phir ek dost ne mujhe paisa diya. Main kabhi nahi bhoolunga. Dost hi asli paisa hai.",
];

describe("every drawable look", () => {
  it.each(IMPLEMENTED_REEL_LOOKS)("%s gets a plan that passes the craft rules", (id: LookId) => {
    for (const speech of SPEECHES)
      for (const step of [340, 380, 440]) {
        let plan: EditPlan;
        try {
          plan = spokenPlan(id, speech, step);
        } catch (error) {
          // A look may refuse speech that lacks a beat it needs. It must not draw a poor plan.
          if (LOOKS[id].requires.number) continue;
          throw error;
        }
        const failed = checkPlan(plan).findings.filter((f) => f.severity === "fail");
        expect(failed, `${id} at ${step} ms a word`).toEqual([]);
      }
  });
});

describe.each(studioLooks)("%s", (id) => {
  const plan = plans[id];

  it("draws the same markup for the same frame", () => {
    for (const frame of [0, 100, 250]) expect(at(id, frame)).toBe(at(id, frame));
  });

  it("shows words on the first frame and every spoken word at some point", () => {
    const strip = (html: string) =>
      html.replace(/<style>.*?<\/style>/g, "").replace(/<[^>]+>/g, "");
    const letters = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
    expect(letters(strip(at(id, 0)))).toContain("kya");
    const shown = new Set<number>();
    for (let frame = 0; frame <= lastFrame(plan); frame += 5) {
      const text = letters(strip(at(id, frame)));
      const ms = (frame * 1000) / 30;
      plan.transcript.words.forEach((w, i) => {
        if (Math.abs(w.cutStartMs - ms) < 700 && text.includes(letters(w.roman))) shown.add(i);
      });
    }
    expect(plan.transcript.words.filter((_, i) => !shown.has(i)).map((w) => w.roman)).toEqual([]);
  });

  it("changes on every frame, so a still speaker never freezes the reel", () => {
    const moving = (frame: number) => at(id, frame).replace(/data-reel-cut-ms="[^"]*"/, "");
    for (const frame of [60, 200, 330]) expect(moving(frame)).not.toBe(moving(frame + 4));
  });
});

describe("text and faces", () => {
  it("keeps tape and marker captions off the face and above the app buttons", () => {
    for (const id of ["tape", "marker"] as const) {
      let checked = 0;
      for (let frame = 0; frame <= lastFrame(plans[id]); frame += 6) {
        const html = at(id, frame);
        const box = /data-reel-caption-box="(\d+),(\d+),(\d+),(\d+)"/.exec(html);
        if (!box || html.includes("data-cutaway")) continue;
        const [x, y, w, h] = box.slice(1).map(Number) as [number, number, number, number];
        const { key } = framingAtFrame(plans[id], "9:16", frame, 30);
        const face = faceRectPx(key, 1080, 1920, 1.14)!;
        expect(y >= face.y + face.h || y + h <= face.y, `${id} frame ${frame}`).toBe(true);
        expect(x).toBeGreaterThanOrEqual(64);
        expect(x + w).toBeLessThanOrEqual(940);
        expect(y + h).toBeLessThanOrEqual(1700);
        checked++;
      }
      expect(checked).toBeGreaterThan(20);
    }
  });

  it("never lets kinetic type share space with the footage", () => {
    for (const { face, type } of Object.values(KINETIC_LAYOUTS))
      for (const box of type) {
        expect(box.y + box.h <= face.y || box.y >= face.y + face.h).toBe(true);
        expect(box.y).toBeGreaterThanOrEqual(230);
        expect(box.y + box.h).toBeLessThanOrEqual(1600);
      }
  });

  it("puts each spoken word on exactly one kinetic poster, in order", () => {
    const pages = kineticPages(plans.kinetic);
    const order = pages.flatMap((p) => p.rows.flatMap((r) => r.words.map((w) => w.index)));
    expect(order).toEqual(plans.kinetic.transcript.words.map((_, i) => i));
    expect(pages.filter((p) => p.startMs < 3000).map((p) => p.layout)).not.toContain("slit");
  });

  it("measures every chat bubble inside the thread, at a size a phone can show", () => {
    for (const message of chatMessages(plans.chat)) {
      expect(message.size).toBeGreaterThanOrEqual(56);
      expect(message.lines.length).toBeLessThanOrEqual(2);
      for (const line of message.lines)
        expect(
          measureReelText(line.map((w) => w.word.roman).join(" "), "lead", 600, message.size),
        ).toBeLessThanOrEqual(661);
    }
  });

  it("draws a marker doodle beside the head, or not at all in a close-up", () => {
    const face = { x: 330, y: 380, w: 420, h: 520 };
    const box = doodleBox(face, 1080)!;
    expect(box.x + box.w <= face.x || box.x >= face.x + face.w).toBe(true);
    expect(doodleBox({ x: 100, y: 200, w: 880, h: 1100 }, 1080)).toBeNull();
  });

  it("limits the tape tracking error to the frames after a planned change", () => {
    const change = plans.tape.camera.find((m) => m.atMs > 0)!.atMs;
    expect(glitchAt(plans.tape, change)).toBe(1);
    expect(glitchAt(plans.tape, change - 1)).toBe(0);
    expect(glitchAt(plans.tape, change + 220)).toBe(0);
  });

  it("keeps the spoken order around a big tape word", () => {
    const plan = plans.tape;
    const group = plan.captions.groups.find(
      (g) =>
        g.keyWords.some((k) => k > g.words.first && k < g.words.last) &&
        !plan.cutaways.some((c) => c.startMs < g.endMs && c.endMs > g.startMs),
    );
    if (!group) return;
    const html = at("tape", Math.ceil((group.endMs * 30) / 1000) - 2);
    const text = html.replace(/<[^>]+>/g, "").toLowerCase();
    const [a, b, c] = plan.transcript.words
      .slice(group.words.first, group.words.first + 3)
      .map((w) => text.indexOf(w.roman.toLowerCase()));
    expect(a! < b! && b! < c!).toBe(true);
  });
});
