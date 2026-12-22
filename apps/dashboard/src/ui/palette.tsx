"use client";
// Command palette: kbar (MIT), fuzzy matching, grouping, keyboard handling and a listbox with
// aria-activedescendant. https://github.com/timc1/kbar
// Loaded on first use by CommandProvider; never part of a screen's first load.
import {
  KBarAnimator,
  KBarPortal,
  KBarPositioner,
  KBarProvider,
  KBarResults,
  KBarSearch,
  useKBar,
  useMatches,
  useRegisterActions,
  VisualState,
  type Action,
} from "kbar";
import { CornerDownLeft, FileVideo } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { Kbd } from "./parts";
import type { Command } from "./shell-client";

/** Sections in the order the operator needs them: what needs him, then where to go. */
const SECTION_ORDER: Record<string, number> = {
  "Needs you": 50,
  "Go to": 40,
  Videos: 30,
  "Show one brand": 20,
  Publishing: 10,
  Help: 0,
};

const EXIT_MS = 100;

interface VideoHit {
  id: string;
  topic: string;
  brand: string;
  where: string;
}

function Results({ shortcuts }: { shortcuts: Map<string, string[]> }) {
  const { results } = useMatches();
  if (!results.length)
    return (
      <div className="palette-empty">
        Nothing matches. Try a screen, a brand or part of a video title.
      </div>
    );
  return (
    <div className="palette-list">
      <KBarResults
        items={results}
        maxHeight={420}
        onRender={({ item, active }) =>
          typeof item === "string" ? (
            <div className="palette-section">{item}</div>
          ) : (
            <div className="palette-item" data-active={active || undefined}>
              {item.icon}
              <span className="palette-text">
                <span>{item.name}</span>
                {item.subtitle && <small>{item.subtitle}</small>}
              </span>
              {shortcuts.get(item.id) && (
                <span className="palette-keys">
                  {shortcuts.get(item.id)!.map((k) => (
                    <Kbd key={k}>{k}</Kbd>
                  ))}
                </span>
              )}
            </div>
          )
        }
      />
    </div>
  );
}

function Bridge({ commands, openSignal }: { commands: Command[]; openSignal: number }) {
  const { query, showing } = useKBar((s) => ({ showing: s.visualState !== VisualState.hidden }));
  const chosen = useRef(false);
  const router = useRouter();
  const [videos, setVideos] = useState<VideoHit[]>([]);
  const fetched = useRef(0);
  const seen = useRef(0);

  useEffect(() => {
    if (openSignal && openSignal !== seen.current) {
      seen.current = openSignal;
      query.toggle();
    }
  }, [openSignal, query]);

  // Every video on the board, from any screen. Fetched on open and reused for ten seconds.
  useEffect(() => {
    if (!showing || Date.now() - fetched.current < 10_000) return;
    fetched.current = Date.now();
    fetch("/api/palette", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { videos: [] }))
      .then((b: { videos: VideoHit[] }) => setVideos(b.videos))
      .catch(() => {});
  }, [showing]);

  const actions = useMemo<Action[]>(() => {
    const own = new Set(commands.map((c) => c.id));
    const list: Action[] = commands.map((c) => ({
      id: c.id,
      name: c.name,
      subtitle: c.subtitle,
      keywords: c.keywords,
      section: { name: c.section, priority: SECTION_ORDER[c.section] ?? 0 },
      icon: c.icon,
      priority: c.priority,
      // Closing hands the focus back to the page, which would take it from a form the command
      // opens, so it runs after that. It runs on a clock, not when the palette is next closed:
      // a command left waiting must never run on Escape. A second press while closing is ignored.
      perform: () => {
        if (chosen.current) return;
        chosen.current = true;
        setTimeout(() => {
          chosen.current = false;
          c.perform();
        }, EXIT_MS);
      },
    }));
    for (const v of videos)
      if (!own.has("open-" + v.id))
        list.push({
          id: "open-" + v.id,
          name: v.topic,
          subtitle: v.brand + " · " + v.where,
          section: { name: "Videos", priority: SECTION_ORDER.Videos! },
          keywords: v.brand,
          icon: <FileVideo aria-hidden="true" />,
          perform: () => router.push("/today?open=" + v.id),
        });
    return list;
  }, [commands, videos, router]);
  useRegisterActions(actions, [actions]);
  return null;
}

/** The palette itself. Opens on each new openSignal. */
export default function Palette({
  commands,
  openSignal,
}: {
  commands: Command[];
  openSignal: number;
}) {
  const shortcuts = useMemo(
    () => new Map(commands.filter((c) => c.shortcut).map((c) => [c.id, c.shortcut!])),
    [commands],
  );
  return (
    <KBarProvider
      options={{
        animations: { enterMs: 160, exitMs: EXIT_MS },
        toggleShortcut: "$mod+Shift+F19",
        disableScrollbarManagement: true,
      }}
    >
      <Bridge commands={commands} openSignal={openSignal} />
      <KBarPortal>
        <KBarPositioner className="palette-scrim">
          <KBarAnimator className="palette">
            <KBarSearch
              className="palette-input"
              defaultPlaceholder="Jump to a screen, brand or video, or run an action"
            />
            <Results shortcuts={shortcuts} />
            <div className="palette-foot" aria-hidden="true">
              <span>
                <Kbd>↑</Kbd>
                <Kbd>↓</Kbd> to move
              </span>
              <span>
                <Kbd>
                  <CornerDownLeft width={10} height={10} />
                </Kbd>{" "}
                to run
              </span>
              <span>
                <Kbd>Esc</Kbd> to close
              </span>
            </div>
          </KBarAnimator>
        </KBarPositioner>
      </KBarPortal>
    </KBarProvider>
  );
}
