"use client";
import { LogIn, Menu as MenuIcon, OctagonPause, Play, Search, WifiOff, X } from "lucide-react";
import dynamic from "next/dynamic";
import Link, { useLinkStatus } from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
  type ReactNode,
} from "react";
import { switchPublishing } from "../actions";
import { chord } from "./chord";
import { ask, failureWords, type Connection } from "./connection";
import { Dialog, DialogClose, ToastProvider, TooltipProvider, since, useToast } from "./overlays";
import { Banner, Button, CountBadge, Dot, Kbd } from "./parts";
import { SCREENS, screenOf } from "./screens";
import { WORKER_SILENT_MS, freshnessTone } from "./tone";

// ---------- Live data ----------

interface Live {
  /** Browser time (ms, corrected to the server clock) when the data on screen was last confirmed current. */
  updatedAt: number;
  connection: Connection;
  /** Browser time corrected to the server clock, ticking once a second. */
  now: number;
  /** When the worker last checked in, or null if it never has. */
  heartbeat: string | null;
  /** True while a refresh is in flight. */
  refreshing: boolean;
  refresh: () => void;
  /** Ask the server now, after a change failed, to say why. */
  check: () => Promise<Connection>;
  /** A screen reports the server time its data was read at. */
  mark: (at: string) => void;
}
const LiveContext = createContext<Live>({
  updatedAt: 0,
  connection: "online",
  now: 0,
  heartbeat: null,
  refreshing: false,
  refresh: () => {},
  check: () => Promise.resolve("online"),
  mark: () => {},
});
/** The live connection: when the screen was last confirmed current, and whether the server answers. */
export const useLive = () => useContext(LiveContext);

const POLL_MS = 4000;

/**
 * Polls a cheap fingerprint of the database and refreshes the server-rendered screen when it
 * changes. A refresh keeps client state, so scroll position, focus and a half-typed reject
 * reason survive it. Polling pauses while the tab is hidden and resumes at once when it returns.
 */
export function LiveProvider({
  serverNow,
  stamp,
  heartbeat: firstBeat,
  children,
}: {
  serverNow: string;
  stamp: string;
  heartbeat: string | null;
  children: ReactNode;
}) {
  const router = useRouter();
  const serverMs = +new Date(serverNow);
  const skew = useRef(0);
  const last = useRef(stamp);
  const [updatedAt, setUpdatedAt] = useState(serverMs);
  const [now, setNow] = useState(serverMs);
  const [connection, setConnection] = useState<Connection>("online");
  // It changes every minute, so it comes with the poll and never refreshes the screen by itself.
  const [heartbeat, setHeartbeat] = useState(firstBeat);
  const [refreshing, start] = useTransition();

  useEffect(() => {
    skew.current = serverMs - Date.now();
    last.current = stamp;
    setUpdatedAt((u) => Math.max(u, serverMs));
    setHeartbeat(firstBeat);
  }, [serverMs, stamp, firstBeat]);

  const refresh = useCallback(() => start(() => router.refresh()), [router]);
  const mark = useCallback((at: string) => setUpdatedAt((u) => Math.max(u, +new Date(at))), []);

  const check = useCallback(async () => {
    const { connection, body } = await ask();
    setConnection(connection);
    if (!body) return connection;
    setHeartbeat(body.heartbeat);
    skew.current = +new Date(body.now) - Date.now();
    if (body.stamp !== last.current) {
      last.current = body.stamp;
      refresh();
    } else setUpdatedAt(+new Date(body.now));
    return connection;
  }, [refresh]);

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function poll() {
      if (document.visibilityState !== "visible") return schedule();
      await check();
      schedule();
    }
    function schedule() {
      if (!stopped) timer = setTimeout(() => void poll(), POLL_MS);
    }
    const wake = () => {
      if (document.visibilityState === "visible") {
        clearTimeout(timer);
        void poll();
      }
    };
    schedule();
    document.addEventListener("visibilitychange", wake);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", wake);
    };
  }, [check]);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now() + skew.current), 1000);
    return () => clearInterval(id);
  }, []);

  const value = useMemo(
    () => ({
      updatedAt,
      connection,
      now: Math.max(now, updatedAt),
      heartbeat,
      refreshing,
      refresh,
      check,
      mark,
    }),
    [updatedAt, connection, now, heartbeat, refreshing, refresh, check, mark],
  );
  return (
    <LiveContext.Provider value={value}>
      <TooltipProvider>
        <ToastProvider>{children}</ToastProvider>
      </TooltipProvider>
    </LiveContext.Provider>
  );
}

/** Render on a screen to report when its data was read, so "Updated" tells the truth. */
export function Snapshot({ at }: { at: string }) {
  const { mark } = useLive();
  useEffect(() => mark(at), [at, mark]);
  return null;
}

/** A minute without a confirmed read means the screen may be behind. */
const STALE_MS = 60_000;

/**
 * Screens refresh themselves, so they say nothing while they are current. This line appears on
 * every screen the moment that stops being true.
 */
export function LiveNotice() {
  const { updatedAt, now, connection } = useLive();
  const age = now - updatedAt;
  if (connection === "signed_out")
    return (
      <Banner
        tone="attention"
        icon={LogIn}
        // A new tab, so a decision still waiting and words half typed stay on this page.
        action={
          <a className="btn btn-sm" href="/session" target="_blank" rel="noreferrer">
            Sign in
          </a>
        }
      >
        <b>You are signed out.</b> Sign in opens in a new tab. This page keeps your place, and a
        decision waiting here is sent once you are back.
      </Banner>
    );
  const online = connection === "online";
  if (online && age <= STALE_MS) return null;
  return (
    <Banner tone={online ? "pending" : "danger"} icon={WifiOff}>
      <b>{online ? "Updates are running late." : "Studio is not answering."}</b> What you see is
      from {since(age)}.{online ? "" : " Decisions wait until it is back."}
    </Banner>
  );
}

/** The rail footer: is this console's server answering, and is the publisher alive. */
export function LiveStatus() {
  const { connection, now, heartbeat } = useLive();
  const beat = heartbeat ? now - +new Date(heartbeat) : null;
  const beatTone = freshnessTone(beat, WORKER_SILENT_MS);
  // One line when all is well; the server line appears only when it stops answering.
  return (
    <div className="rail-status">
      {connection !== "online" && (
        <div>
          <Dot tone={connection === "offline" ? "danger" : "attention"} />
          <span>{connection === "offline" ? "Server not answering" : "Signed out"}</span>
        </div>
      )}
      <div title="The publisher writes a heartbeat each time it checks for posts to send">
        <Dot tone={beatTone} />
        <span suppressHydrationWarning>
          {beat === null ? "Publisher has not started" : "Publisher checked " + since(beat)}
        </span>
      </div>
    </div>
  );
}

// ---------- Kill switch ----------

/** The global pause. Pausing is one click, because it is the safe direction. Resuming asks first. */
export function KillSwitch({ paused }: { paused: boolean }) {
  const [confirm, setConfirm] = useState(false);
  const [pending, start] = useTransition();
  const toast = useToast();
  const { check } = useLive();
  const submit = useCallback(
    (intent: "pause" | "resume") =>
      start(async () => {
        const data = new FormData();
        data.set("intent", intent);
        try {
          await switchPublishing(data);
        } catch {
          toast({
            tone: "danger",
            title:
              intent === "pause"
                ? "Publishing is not confirmed as paused"
                : "Publishing is not confirmed as resumed",
            body: failureWords(await check()),
          });
          return;
        }
        setConfirm(false);
        toast(
          intent === "pause"
            ? {
                tone: "danger",
                title: "Publishing paused",
                body: "Nothing uploads until you resume.",
              }
            : {
                tone: "done",
                title: "Publishing resumed",
                body: "Booked posts go out at their slots.",
              },
        );
      }),
    [toast, check],
  );
  if (!paused)
    return (
      <button
        className="kill"
        onClick={() => submit("pause")}
        disabled={pending}
        aria-busy={pending || undefined}
      >
        <OctagonPause aria-hidden="true" />
        <span>Pause all publishing</span>
      </button>
    );
  return (
    <Dialog
      open={confirm}
      onOpenChange={setConfirm}
      title="Resume publishing?"
      description="Booked posts for every brand upload at their slots again, starting with the next one."
      trigger={
        <button className="kill paused">
          <Play aria-hidden="true" />
          <span>Resume publishing</span>
        </button>
      }
      footer={
        <>
          <DialogClose>
            <Button>Keep paused</Button>
          </DialogClose>
          <Button variant="primary" busy={pending} onClick={() => submit("resume")}>
            Resume publishing
          </Button>
        </>
      }
    />
  );
}

// ---------- Navigation ----------

/** While a rail link's screen is on its way: a thin bar along the top, shown only past 120 ms. */
function Pending() {
  const { pending } = useLinkStatus();
  return pending ? <span className="route-progress" aria-hidden="true" /> : null;
}

/** The rail's screen links. The brand filter travels with you from screen to screen. */
export function RailNav({ waiting }: { waiting: number }) {
  const pathname = usePathname();
  const params = useSearchParams();
  const current = screenOf(pathname);
  const brand = params.get("brand");
  const query = brand ? "?brand=" + encodeURIComponent(brand) : "";
  const link = ({ key, title, icon: Icon }: (typeof SCREENS)[number]) => (
    <Link
      key={key}
      href={"/" + key + query}
      className="rail-link"
      aria-current={current === key ? "page" : undefined}
    >
      <Icon aria-hidden="true" />
      <span>{title}</span>
      {key === "today" && waiting > 0 && (
        <CountBadge value={waiting} label={waiting + " need you"} />
      )}
      <Pending />
    </Link>
  );
  // Today is where the work is; the other five are places to look, so they sit quieter below it.
  return (
    <nav aria-label="Screens" className="rail-nav">
      <div className="rail-primary">{link(SCREENS[0])}</div>
      <div className="rail-more">{SCREENS.slice(1).map(link)}</div>
    </nav>
  );
}

/** Below 900 px: a top bar with the screen name and mode, and the rail in a drawer. */
export function MobileBar({
  mode,
  waiting,
  rail,
}: {
  mode: "dry_run" | "live";
  waiting: number;
  rail: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const key = screenOf(pathname);
  const title =
    key === "design" ? "Design system" : (SCREENS.find((s) => s.key === key)?.title ?? "Studio");
  useEffect(() => setOpen(false), [pathname]);
  return (
    <div className="topbar">
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title="Navigation"
        className="drawer rail"
        bare
        trigger={
          <button className="btn btn-ghost btn-icon" aria-label="Open navigation">
            <MenuIcon aria-hidden="true" />
          </button>
        }
      >
        <DialogClose>
          <button className="btn btn-ghost btn-icon drawer-close" aria-label="Close navigation">
            <X aria-hidden="true" />
          </button>
        </DialogClose>
        {rail}
      </Dialog>
      <span className="topbar-title">{title}</span>
      {waiting > 0 && <CountBadge value={waiting} label={waiting + " need you"} />}
      <span className={"rail-mode " + mode}>{mode === "live" ? "LIVE" : "DRY RUN"}</span>
    </div>
  );
}

// ---------- Commands and the palette ----------

/** One thing the palette can do. Screens add their own with useCommands. */
export interface Command {
  id: string;
  name: string;
  section: string;
  subtitle?: string;
  keywords?: string;
  /** Shown beside the command; the key itself is handled by the screen. */
  shortcut?: string[];
  icon?: ReactNode;
  priority?: number;
  perform: () => void;
}

interface Commands {
  open: () => void;
  register: (key: string, list: Command[]) => () => void;
  list: () => Command[];
  version: number;
}
const CommandContext = createContext<Commands>({
  open: () => {},
  register: () => () => {},
  list: () => [],
  version: 0,
});

/** Add commands to the palette while the calling component is mounted. */
export function useCommands(key: string, list: Command[]) {
  const { register } = useContext(CommandContext);
  useEffect(() => register(key, list), [register, key, list]);
}

// The palette and its library load on first use, so no screen pays for it up front.
const Palette = dynamic(() => import("./palette"), { ssr: false });

/**
 * Holds every command the palette offers, opens it with Cmd+K or Ctrl+K, and handles the G-then-key
 * jumps between screens. The palette's code is fetched when the browser is idle, so the first
 * open is immediate without adding to any screen's first load.
 */
export function CommandProvider({
  brands,
  paused,
  children,
}: {
  brands: { slug: string; name: string }[];
  paused: boolean;
  children: ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const store = useRef(new Map<string, Command[]>());
  const [version, setVersion] = useState(0);
  const [mounted, setMounted] = useState(false);
  const [openSignal, setOpenSignal] = useState(0);
  const [jumping, setJumping] = useState(false);

  const register = useCallback((key: string, list: Command[]) => {
    store.current.set(key, list);
    setVersion((v) => v + 1);
    return () => {
      if (store.current.get(key) === list) store.current.delete(key);
      setVersion((v) => v + 1);
    };
  }, []);

  const base = useMemo<Command[]>(() => {
    const screen = screenOf(pathname) ?? "today";
    const path = screen === "design" ? "/today" : "/" + screen;
    return [
      ...SCREENS.map((s, i) => ({
        id: "go-" + s.key,
        name: s.title,
        subtitle: s.about,
        section: "Go to",
        shortcut: ["G", s.jump.toUpperCase()],
        priority: 100 - i,
        perform: () => router.push("/" + s.key),
      })),
      {
        id: "go-design",
        name: "Design system",
        subtitle: "Tokens and parts",
        section: "Go to",
        priority: 1,
        perform: () => router.push("/design"),
      },
      {
        id: "brand-all",
        name: "All brands",
        section: "Show one brand",
        keywords: "filter",
        perform: () => router.push(path),
      },
      ...brands.map((b) => ({
        id: "brand-" + b.slug,
        name: b.name,
        section: "Show one brand",
        keywords: "filter brand " + b.slug,
        perform: () => router.push(path + "?brand=" + encodeURIComponent(b.slug)),
      })),
      {
        id: "publishing",
        name: paused ? "Resume publishing…" : "Pause all publishing",
        subtitle: paused ? "Asks before anything uploads again" : "Stops every upload at once",
        section: "Publishing",
        keywords: "kill switch stop",
        perform: () =>
          document.querySelector<HTMLButtonElement>(".rail .kill, .drawer .kill")?.click(),
      },
    ];
  }, [brands, paused, pathname, router]);

  useEffect(() => register("shell", base), [register, base]);

  const open = useCallback(() => {
    setMounted(true);
    setOpenSignal((n) => n + 1);
  }, []);

  // On the window's capture phase, before any card or screen hears the key: an owned key stops here.
  useEffect(() => {
    let pending = false;
    const wait = (on: boolean) => {
      pending = on;
      setJumping(on);
    };
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        wait(false);
        open();
        return;
      }
      const next = chord(
        pending,
        {
          key: e.key,
          repeat: e.repeat,
          modified: e.metaKey || e.ctrlKey || e.altKey,
          typing: !!(e.target as HTMLElement).closest?.(
            "input, textarea, select, [contenteditable], dialog, [role=dialog], [role=menu]",
          ),
        },
        SCREENS,
      );
      if (next.owned) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
      if (next.pending !== pending) wait(next.pending);
      if (next.go) router.push("/" + next.go.key);
    };
    // A click or another window is a change of mind.
    const cancel = () => wait(false);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("pointerdown", cancel, true);
    window.addEventListener("blur", cancel);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pointerdown", cancel, true);
      window.removeEventListener("blur", cancel);
    };
  }, [open, router]);

  // Fetch the palette's code when the browser has nothing else to do.
  useEffect(() => {
    const load = () => void import("./palette");
    if ("requestIdleCallback" in window) {
      const id = window.requestIdleCallback(load);
      return () => window.cancelIdleCallback(id);
    }
    const id = setTimeout(load, 1500);
    return () => clearTimeout(id);
  }, []);

  const value = useMemo(
    () => ({ open, register, list: () => [...store.current.values()].flat(), version }),
    [open, register, version],
  );
  return (
    <CommandContext.Provider value={value}>
      {children}
      <div role="status">
        {jumping && (
          <p className="jump-hint">
            Go to{" "}
            {SCREENS.map((s) => (
              <span key={s.key}>
                <Kbd>{s.jump.toUpperCase()}</Kbd> {s.title}
              </span>
            ))}
          </p>
        )}
      </div>
      {mounted && <Palette commands={value.list()} openSignal={openSignal} />}
    </CommandContext.Provider>
  );
}

/** The rail's search field: opens the palette. */
export function SearchButton() {
  const { open } = useContext(CommandContext);
  return (
    <button className="rail-search" onClick={open} aria-keyshortcuts="Meta+K Control+K">
      <Search aria-hidden="true" />
      <span>Search or jump</span>
      <Kbd>⌘K</Kbd>
    </button>
  );
}
