import type { ButtonHTMLAttributes, ComponentType, ReactNode, SVGProps } from "react";
import { Platform } from "./icons";
import { tone as toneClass, type Tone } from "./tone";

type Icon = ComponentType<SVGProps<SVGSVGElement>>;
/** Join class names, skipping falsy ones. */
export const cx = (...names: (string | false | null | undefined)[]) =>
  names.filter(Boolean).join(" ");

/** A coloured dot whose colour carries a fixed meaning. Give it a label when it stands alone. */
export function Dot({
  tone,
  label,
  pulse,
  hollow,
}: {
  tone: Tone;
  label?: string;
  pulse?: boolean;
  hollow?: boolean;
}) {
  return (
    <span
      className={cx("dot", toneClass(tone), pulse && "pulse", hollow && "hollow")}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    />
  );
}

/** The default way to show a state: a dot and a plain word, in the tone's colour. */
export function Status({
  tone,
  children,
  title,
}: {
  tone: Tone;
  children: ReactNode;
  title?: string;
}) {
  return (
    <span className={cx("status", toneClass(tone))} title={title}>
      <Dot tone={tone} />
      {children}
    </span>
  );
}

/** A quiet category label (a brand, a style, a mode). Hairline, no fill unless solid. */
export function Tag({
  children,
  tone,
  solid,
  mono,
  title,
}: {
  children: ReactNode;
  tone?: Tone;
  solid?: boolean;
  mono?: boolean;
  title?: string;
}) {
  return (
    <span
      className={cx("tag", tone && toneClass(tone), solid && "solid", mono && "mono")}
      title={title}
    >
      {children}
    </span>
  );
}

/** A count in a lane head or a tab. Only counts that need the operator are hot. */
export function Count({ value, hot, label }: { value: number; hot?: boolean; label?: string }) {
  return (
    <span className={cx("count", hot && value > 0 && "hot")} aria-label={label}>
      <span key={value} className="figure-tick">
        {value}
      </span>
    </span>
  );
}

/** A small solid count for the rail: how many things need the operator. */
export function CountBadge({ value, label }: { value: number; label: string }) {
  return (
    <span className="count-badge" aria-label={label}>
      {value}
    </span>
  );
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "default" | "primary" | "danger" | "ghost" | "quiet-danger";
  size?: "sm" | "md" | "lg";
  icon?: Icon;
  iconOnly?: boolean;
  busy?: boolean;
  shortcut?: string;
};
/**
 * The one button. One primary per decision (warm white); default for the rest; ghost for icon
 * actions; quiet-danger for a destructive choice that still needs a second step; danger only to
 * confirm that step.
 */
export function Button({
  variant = "default",
  size = "md",
  icon: IconPart,
  iconOnly,
  busy,
  shortcut,
  className,
  children,
  type = "button",
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={cx(
        "btn",
        variant !== "default" && "btn-" + variant,
        size !== "md" && "btn-" + size,
        iconOnly && "btn-icon",
        className,
      )}
      aria-busy={busy || undefined}
      aria-keyshortcuts={shortcut}
      {...rest}
    >
      {busy ? (
        <span className="spinner" aria-hidden="true" />
      ) : (
        IconPart && <IconPart aria-hidden="true" />
      )}
      {iconOnly ? <span className="sr-only">{children}</span> : children}
      {shortcut && !iconOnly && (
        <kbd className="kbd" aria-hidden="true">
          {shortcut}
        </kbd>
      )}
    </button>
  );
}

/** A single time slot on one platform: glyph, mono time, and a dot for its state. */
export function TimeChip({
  time,
  platform,
  tone,
  open,
  past,
  title,
}: {
  time: string;
  platform?: string;
  tone: Tone;
  open?: boolean;
  past?: boolean;
  title?: string;
}) {
  return (
    <span
      className={cx("chip", open && "open", past && "past", tone === "attention" && "hot")}
      title={title}
    >
      {platform && <Platform platform={platform} label={false} />}
      {time}
      {!open && !past && <Dot tone={tone} />}
    </span>
  );
}

/** A figure with its label. Numbers use the figure face. */
export function Stat({
  label,
  value,
  unit,
  note,
  tone,
}: {
  label: ReactNode;
  value: ReactNode;
  unit?: string;
  note?: ReactNode;
  tone?: Tone;
}) {
  return (
    <div className="stat">
      <span className="stat-label">
        {tone && <Dot tone={tone} />}
        {label}
      </span>
      <span className="stat-value">
        {value}
        {unit && <small>{unit}</small>}
      </span>
      {note && <span className="stat-note">{note}</span>}
    </div>
  );
}

/** A labelled bar for quotas and allowances. It warms up as it fills. */
export function Meter({
  label,
  value,
  max,
  tone,
}: {
  label: string;
  value: number;
  max: number;
  tone?: Tone;
}) {
  const share = max > 0 ? Math.min(1, value / max) : 0;
  const t = tone ?? (share >= 0.9 ? "danger" : share >= 0.7 ? "pending" : "neutral");
  return (
    <div className={cx("meter", toneClass(t))}>
      <div className="meter-row">
        <span>{label}</span>
        <b>
          {value.toLocaleString("en-IN")} / {max.toLocaleString("en-IN")}
        </b>
      </div>
      <div
        className="meter-track"
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={value}
      >
        <div className="meter-fill" style={{ width: share * 100 + "%" }} />
      </div>
    </div>
  );
}

/** What a region shows when it is empty: what will appear here, and how. Written, not decorated. */
export function EmptyState({
  icon: IconPart,
  title,
  children,
  action,
}: {
  icon?: Icon;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="empty">
      {IconPart && (
        <span className="empty-icon">
          <IconPart aria-hidden="true" />
        </span>
      )}
      <h3>{title}</h3>
      {children && <p>{children}</p>}
      {action && <div className="btn-group">{action}</div>}
    </div>
  );
}

/** A placeholder block with the size of what it stands for, so nothing shifts when data lands. */
export function Skeleton({
  width = "100%",
  height = 12,
  radius,
}: {
  width?: number | string;
  height?: number | string;
  radius?: number;
}) {
  return (
    <span className="skeleton" aria-hidden="true" style={{ width, height, borderRadius: radius }} />
  );
}

/** A keyboard key. */
export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="kbd">{children}</kbd>;
}

/** The top of every screen: a title, one sentence of totals, and what is current. */
export function PageHeader({
  title,
  summary,
  meta,
}: {
  title: ReactNode;
  summary?: ReactNode;
  meta?: ReactNode;
}) {
  return (
    <header className="page-head">
      <div>
        <h1>{title}</h1>
        {summary && <p className="page-summary">{summary}</p>}
      </div>
      {meta && <div className="page-meta">{meta}</div>}
    </header>
  );
}

/** A titled region under a hairline. Prefer this to a boxed panel. */
export function Section({
  title,
  aside,
  children,
  id,
}: {
  title: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
  id?: string;
}) {
  return (
    <section className="section" id={id}>
      <div className="section-head">
        {typeof title === "string" ? <h2>{title}</h2> : title}
        {aside && <div className="aside">{aside}</div>}
      </div>
      {children}
    </section>
  );
}

/** A page-wide state line: paused publishing, offline, stale. */
export function Banner({
  tone,
  icon: IconPart,
  children,
  action,
}: {
  tone: Tone;
  icon?: Icon;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className={cx("banner", toneClass(tone))} role="status">
      {IconPart && <IconPart aria-hidden="true" width={15} height={15} />}
      <span>{children}</span>
      {action}
    </div>
  );
}
