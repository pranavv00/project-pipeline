import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import type { VideoDetail } from "@studio/db";
import { DetailPanel } from "../src/screens/today/detail";
import type { Card } from "../src/screens/today/model";

const now = new Date("2026-12-21T06:00:00Z");
const post = (platform: string, status: string) => ({
  id: platform,
  platform,
  status,
  status_reason: null,
  slot_at: now,
  slot_reason: null,
  confirmed_at: now,
  platform_url: null,
  first: null,
});

function panel(over: Partial<Card>, posts = [post("youtube", "scheduled")]) {
  const card = {
    id: "v1",
    topic: "A booked video",
    name: "Tech in 24",
    zone: "Asia/Kolkata",
    state: "scheduled",
    posts,
    reviews: [],
    targets: [],
    ...over,
  } as unknown as Card;
  const detail = {
    video: { id: "v1", topic: card.topic, state: card.state },
    renders: [],
    reviews: [],
    events: [],
    publications: posts,
  } as unknown as VideoDetail;
  return renderToStaticMarkup(
    createElement(DetailPanel, {
      card,
      detail,
      now,
      shared: false,
      onClose: vi.fn(),
      onAct: vi.fn(),
      onAsk: vi.fn(),
    }),
  );
}

it("moves a booked post from its detail panel, and only a post still waiting for its slot", () => {
  const html = panel({}, [post("youtube", "scheduled"), post("instagram", "confirmed")]);
  expect(html).toContain('aria-label="Move YouTube earlier"');
  expect(html).toContain('aria-label="Move YouTube later"');
  expect(html).not.toContain("Move Instagram");
  expect(panel({}, [post("youtube", "publishing")])).not.toContain("Move YouTube");
});

it("offers no second move while one is on its way", () => {
  const html = panel({ syncing: "Moving the slot…" });
  expect(html).not.toContain("Move YouTube");
  expect(html).toContain("Moving the slot…");
});
