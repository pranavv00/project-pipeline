"use client";
// Overlays on the platform's own primitives, so no overlay library ships to the browser:
// <dialog> with showModal() for dialogs and the drawer (focus moves in, the page behind is inert,
// Escape closes, focus returns to the opener), the popover attribute for menus (top layer, light
// dismiss, Escape) and one shared tooltip layer driven by data attributes.
// https://html.spec.whatwg.org/multipage/interactive-elements.html#the-dialog-element
// https://html.spec.whatwg.org/multipage/popover.html
import { X } from "lucide-react";
import Link from "next/link";
import {
  Children,
  cloneElement,
  createContext,
  isValidElement,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactElement,
  type ReactNode,
  type SVGProps,
} from "react";
import { Dot, Kbd, cx } from "./parts";
import type { Tone } from "./tone";

type Icon = ComponentType<SVGProps<SVGSVGElement>>;
type Clickable = ReactElement<{ onClick?: (e: unknown) => void }>;

export interface MenuEntry {
  label: string;
  icon?: Icon;
  onSelect?: () => void;
  /** Go somewhere instead of running something: the row is a plain link. */
  href?: string;
  /** The choice in force now. */
  current?: boolean;
  shortcut?: string;
  danger?: boolean;
  disabled?: boolean;
  /** Draw a separator before this entry. */
  separated?: boolean;
  /** A heading row instead of an item. */
  heading?: boolean;
}

/** A menu of actions on a trigger. Arrow keys, Home, End and Escape work; a click outside closes it. */
export function Menu({
  trigger,
  items,
  align = "end",
  label,
}: {
  trigger: ReactElement;
  items: MenuEntry[];
  align?: "start" | "end" | "center";
  label?: string;
}) {
  const id = "menu" + useId().replace(/[^a-zA-Z0-9]/g, "");
  const ref = useRef<HTMLDivElement>(null);
  const rows = () => [
    ...(ref.current?.querySelectorAll<HTMLElement>(".menu-item:not(:disabled)") ?? []),
  ];
  const onToggle = (e: { newState?: string } | object) => {
    if (!("newState" in e)) return;
    const pop = ref.current;
    const opener = document.querySelector<HTMLElement>(`[popovertarget="${id}"]`);
    if (!pop || !opener || e.newState !== "open") return;
    const r = opener.getBoundingClientRect();
    const w = pop.offsetWidth;
    const left =
      align === "start" ? r.left : align === "center" ? r.left + r.width / 2 - w / 2 : r.right - w;
    const below = r.bottom + 6 + pop.offsetHeight < innerHeight;
    pop.style.left = Math.max(8, Math.min(left, innerWidth - w - 8)) + "px";
    pop.style.top = (below ? r.bottom + 6 : r.top - 6 - pop.offsetHeight) + "px";
    rows()[0]?.focus();
  };
  const onKey = (e: ReactKeyboardEvent) => {
    const list = rows();
    const at = list.indexOf(document.activeElement as HTMLElement);
    const go = (i: number) => list[(i + list.length) % list.length]?.focus();
    if (e.key === "ArrowDown") go(at + 1);
    else if (e.key === "ArrowUp") go(at - 1);
    else if (e.key === "Home") go(0);
    else if (e.key === "End") go(list.length - 1);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  return (
    <>
      {cloneElement(trigger as ReactElement<{ popoverTarget?: string; "aria-haspopup"?: string }>, {
        popoverTarget: id,
        "aria-haspopup": "menu",
      })}
      <div
        ref={ref}
        id={id}
        popover="auto"
        role="menu"
        aria-label={label}
        className="menu"
        onKeyDown={onKey}
        // React 19 forwards the popover's toggle event. https://react.dev/reference/react-dom/components/common
        onToggle={onToggle}
      >
        {items.map((item, i) => (
          <MenuRow key={item.label + i} item={item} close={() => ref.current?.hidePopover()} />
        ))}
      </div>
    </>
  );
}
function MenuRow({ item, close }: { item: MenuEntry; close: () => void }) {
  const Icon = item.icon;
  return (
    <>
      {item.separated && <div className="menu-sep" role="separator" />}
      {item.heading ? (
        <div className="menu-label">{item.label}</div>
      ) : item.href ? (
        <Link
          role="menuitem"
          className="menu-item"
          href={item.href}
          scroll={false}
          aria-current={item.current ? "true" : undefined}
          onClick={close}
        >
          {item.label}
        </Link>
      ) : (
        <button
          type="button"
          role="menuitem"
          className={cx("menu-item", item.danger && "danger")}
          disabled={item.disabled}
          onClick={() => {
            close();
            item.onSelect?.();
          }}
        >
          {Icon && <Icon aria-hidden="true" />}
          {item.label}
          {item.shortcut && <Kbd>{item.shortcut}</Kbd>}
        </button>
      )}
    </>
  );
}

const CloseContext = createContext<() => void>(() => {});

/** A modal dialog. Focus moves in on open and returns to the opener on close. */
export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  trigger,
  width,
  className = "dialog",
  bare = false,
}: {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  trigger?: ReactElement;
  width?: number;
  /** "drawer rail" turns it into the small-screen navigation drawer. */
  className?: string;
  /** Only the children, with the title kept for screen readers. */
  bare?: boolean;
}) {
  const [own, setOwn] = useState(false);
  const shown = open ?? own;
  const ref = useRef<HTMLDialogElement>(null);
  const ids = useId();
  const set = useCallback(
    (v: boolean) => {
      if (open === undefined) setOwn(v);
      onOpenChange?.(v);
    },
    [open, onOpenChange],
  );
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (shown && !d.open) d.showModal();
    if (!shown && d.open) d.close();
  }, [shown]);
  const close = useCallback(() => set(false), [set]);
  return (
    <>
      {trigger && cloneElement(trigger as Clickable, { onClick: () => set(true) })}
      <dialog
        ref={ref}
        className={className}
        aria-labelledby={ids + "t"}
        aria-describedby={description ? ids + "d" : undefined}
        style={width ? { width: `min(${width}px, calc(100vw - 32px))` } : undefined}
        onClose={() => shown && set(false)}
        // A click on the backdrop lands on the dialog element itself; content sits in a child.
        onClick={(e) => e.target === e.currentTarget && close()}
      >
        {shown && (
          <CloseContext.Provider value={close}>
            <div className="dialog-inner">
              {bare ? (
                <>
                  <h2 id={ids + "t"} className="sr-only">
                    {title}
                  </h2>
                  {children}
                </>
              ) : (
                <>
                  <div className="dialog-head">
                    <h2 id={ids + "t"}>{title}</h2>
                    <button
                      className="btn btn-ghost btn-icon btn-sm"
                      aria-label="Close"
                      onClick={close}
                    >
                      <X aria-hidden="true" />
                    </button>
                  </div>
                  {description && (
                    <p id={ids + "d"} className="dialog-desc">
                      {description}
                    </p>
                  )}
                  {children && <div className="dialog-body">{children}</div>}
                  {footer && <div className="dialog-foot">{footer}</div>}
                </>
              )}
            </div>
          </CloseContext.Provider>
        )}
      </dialog>
    </>
  );
}

/** Wrap a button so a click closes the dialog it sits in. */
export function DialogClose({ children }: { children: ReactElement; asChild?: boolean }) {
  const close = useContext(CloseContext);
  const child = Children.only(children) as Clickable;
  if (!isValidElement(child)) return null;
  return cloneElement(child, {
    onClick: (e: unknown) => {
      child.props.onClick?.(e);
      close();
    },
  });
}

/**
 * One tooltip for the whole app. Any element with data-tip shows it after a short pause on hover
 * or on keyboard focus; data-kbd adds its shortcut. It never holds the only copy of anything.
 */
export function TooltipProvider({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<{
    text: string;
    kbd?: string;
    x: number;
    y: number;
    below: boolean;
  } | null>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let warm = 0;
    const show = (e: Event) => {
      const el = (e.target as Element | null)?.closest?.<HTMLElement>("[data-tip]");
      clearTimeout(timer);
      if (!el) return setTip(null);
      if (e.type === "focusin" && !el.matches(":focus-visible")) return;
      const open = () => {
        const r = el.getBoundingClientRect();
        const below = r.top < 44;
        setTip({
          text: el.dataset.tip!,
          kbd: el.dataset.kbd,
          x: r.left + r.width / 2,
          y: below ? r.bottom + 6 : r.top - 6,
          below,
        });
        warm = Date.now();
      };
      timer = setTimeout(open, Date.now() - warm < 400 ? 0 : 350);
    };
    const hide = () => {
      clearTimeout(timer);
      setTip((t) => (t ? ((warm = Date.now()), null) : t));
    };
    document.addEventListener("pointerover", show);
    document.addEventListener("focusin", show);
    document.addEventListener("pointerdown", hide);
    document.addEventListener("focusout", hide);
    document.addEventListener("scroll", hide, true);
    document.addEventListener("keydown", hide);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("pointerover", show);
      document.removeEventListener("focusin", show);
      document.removeEventListener("pointerdown", hide);
      document.removeEventListener("focusout", hide);
      document.removeEventListener("scroll", hide, true);
      document.removeEventListener("keydown", hide);
    };
  }, []);
  // Keep the tip on screen once its width is known.
  useEffect(() => {
    const el = ref.current;
    if (!el || !tip) return;
    const w = el.offsetWidth;
    el.style.left = Math.max(8, Math.min(tip.x - w / 2, innerWidth - w - 8)) + "px";
  }, [tip]);
  return (
    <>
      {children}
      {tip && (
        <div
          ref={ref}
          className="tooltip"
          role="tooltip"
          style={{ top: tip.y, transform: tip.below ? undefined : "translateY(-100%)" }}
        >
          {tip.text}
          {tip.kbd && <Kbd>{tip.kbd}</Kbd>}
        </div>
      )}
    </>
  );
}

/** A short hint on hover or keyboard focus, through the shared tooltip layer. */
export function Tooltip({
  content,
  shortcut,
  children,
}: {
  content: string;
  shortcut?: string;
  children: ReactElement;
}) {
  return cloneElement(children as ReactElement<Record<string, string | undefined>>, {
    "data-tip": content,
    "data-kbd": shortcut,
    "aria-keyshortcuts": shortcut,
  });
}

// ---------- Toasts ----------

export interface ToastInput {
  tone: Tone;
  title: string;
  body?: string;
  /** A button on the toast, such as Undo. */
  action?: { label: string; run: () => void; shortcut?: string };
  /** Milliseconds; errors stay longer by default. */
  duration?: number;
  /** Show the seconds left, for an undo window that commits when it ends. */
  countdown?: boolean;
}
interface ToastItem extends ToastInput {
  id: number;
  until: number;
  leaving?: boolean;
}
const ToastContext = createContext<(t: ToastInput) => () => void>(() => () => {});

/** Raise a toast from anywhere under the provider. Returns a function that dismisses it. */
export const useToast = () => useContext(ToastContext);

function Countdown({ until }: { until: number }) {
  const [left, setLeft] = useState(() => Math.max(0, Math.ceil((until - Date.now()) / 1000)));
  useEffect(() => {
    const id = setInterval(() => setLeft(Math.max(0, Math.ceil((until - Date.now()) / 1000))), 250);
    return () => clearInterval(id);
  }, [until]);
  return (
    <span className="toast-timer" aria-hidden="true">
      {left}s
    </span>
  );
}

/**
 * Holds the toast stack (newest at the bottom, at most four) and announces each toast politely.
 * The newest toast's action also answers Z, so Undo is one key away.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const next = useRef(1);
  const dismiss = useCallback((id: number) => {
    setItems((all) => all.map((t) => (t.id === id ? { ...t, leaving: true } : t)));
    setTimeout(() => setItems((all) => all.filter((t) => t.id !== id)), 160);
  }, []);
  const push = useCallback(
    (input: ToastInput) => {
      const id = next.current++;
      const ms =
        input.duration ?? (input.tone === "danger" || input.tone === "attention" ? 8000 : 4500);
      setItems((all) => [
        ...all.filter((t) => !t.leaving).slice(-3),
        { ...input, id, until: Date.now() + ms },
      ]);
      const timer = setTimeout(() => dismiss(id), ms);
      return () => {
        clearTimeout(timer);
        dismiss(id);
      };
    },
    [dismiss],
  );
  const latest = [...items].reverse().find((t) => t.action && !t.leaving);
  useEffect(() => {
    if (!latest?.action) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest("input, textarea, select, [contenteditable]")) return;
      if (e.key.toLowerCase() === "z" && !e.altKey && !e.shiftKey) {
        e.preventDefault();
        latest.action!.run();
        dismiss(latest.id);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [latest, dismiss]);
  return (
    <ToastContext.Provider value={push}>
      {children}
      <div
        className="toasts"
        aria-live="polite"
        aria-relevant="additions"
        role="region"
        aria-label="Notifications"
      >
        {items.map((t) => (
          <div
            key={t.id}
            className="toast"
            data-leaving={t.leaving || undefined}
            data-tone={t.tone}
          >
            <Dot tone={t.tone} />
            <div className="toast-text">
              <b>{t.title}</b>
              {t.body && <span> · {t.body}</span>}
            </div>
            {t.countdown && <Countdown until={t.until} />}
            {t.action && (
              <button
                className="btn btn-ghost btn-sm undo"
                onClick={() => {
                  t.action!.run();
                  dismiss(t.id);
                }}
              >
                {t.action.label}
                {t.id === latest?.id && <kbd className="kbd">{t.action.shortcut ?? "Z"}</kbd>}
              </button>
            )}
            <button
              className="btn btn-ghost btn-sm btn-icon"
              aria-label="Dismiss"
              onClick={() => dismiss(t.id)}
            >
              <X aria-hidden="true" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

// ---------- Relative time ----------

/** "12 s ago", "4 min ago", "3 h ago". */
export function since(ms: number) {
  if (ms < 0) return "just now";
  const s = Math.floor(ms / 1000);
  if (s < 5) return "just now";
  if (s < 60) return s + " s ago";
  const m = Math.floor(s / 60);
  if (m < 60) return m + " min ago";
  const h = Math.floor(m / 60);
  if (h < 48) return h + " h ago";
  return Math.floor(h / 24) + " d ago";
}

/**
 * A relative time that keeps counting in the browser. It starts from the server's clock so the
 * first paint matches the server render, then corrects for the browser's clock skew.
 */
export function RelativeTime({ at, serverNow }: { at: string | Date; serverNow: string | Date }) {
  const atMs = +new Date(at);
  const serverMs = +new Date(serverNow);
  const [now, setNow] = useState(serverMs);
  const skew = useMemo(
    () => (typeof window === "undefined" ? 0 : serverMs - Date.now()),
    [serverMs],
  );
  useEffect(() => {
    setNow(Date.now() + skew);
    const id = setInterval(() => setNow(Date.now() + skew), 1000);
    return () => clearInterval(id);
  }, [skew]);
  return (
    <time dateTime={new Date(atMs).toISOString()} suppressHydrationWarning>
      {since(now - atMs)}
    </time>
  );
}
