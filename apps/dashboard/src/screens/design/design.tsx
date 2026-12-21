import "./design.css";
import { ReviewLine } from "../today/card";
import { Cover } from "../today/cover";
import "../today/today.css";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { Check, Inbox, RotateCcw } from "lucide-react";
import { Platform } from "../../ui/icons";
import {
  Banner,
  Button,
  Count,
  CountBadge,
  Dot,
  EmptyState,
  Kbd,
  Meter,
  PageHeader,
  Section,
  Skeleton,
  Stat,
  Status,
  Tag,
  TimeChip,
  cx,
} from "../../ui/parts";
import { TONES, TONE_MEANING, tone as toneClass, type Tone } from "../../ui/tone";
import { LiveOverlays } from "./live";

const TONE_WORDS: Record<Tone, string> = {
  attention: "Needs you",
  working: "Being made",
  pending: "Waiting",
  booked: "Scheduled",
  done: "Public",
  danger: "Failed",
  neutral: "Idle",
};

const RULES: [string, string][] = [
  [
    "One accent",
    "Signal orange means the operator must act, and nothing else. Never decoration, never a brand colour.",
  ],
  [
    "Status is a dot and a word",
    "Tones show as a small dot with plain words. Tinted fills are for the rare thing that must stop the eye.",
  ],
  [
    "Hairlines, not boxes",
    "Sections are a title over a 1 px rule. A card sits on the canvas; nothing nests a card in a card.",
  ],
  [
    "Two faces, deliberate sizes",
    "IBM Plex Sans for words at 400, 500 and 600; IBM Plex Mono for every figure that lines up. Use the scale, not new sizes.",
  ],
  [
    "Dense where he scans, roomy where he decides",
    "Lanes and tables are tight. Held cards, the detail panel and dialogs get air.",
  ],
  [
    "One primary per decision",
    "Warm white is the action you expect. Rejection is quiet until it is confirmed.",
  ],
  [
    "Plain words",
    "No raw state names, no enum values, no jargon. Times in the brand's zone, numbers grouped the Indian way.",
  ],
  [
    "Motion confirms, never performs",
    "150–250 ms, ease-out, no bounce, and none at all under reduced motion.",
  ],
  [
    "Fast by default",
    "Server components first. A screen ships client code only for what the operator touches. Heavy parts load on use.",
  ],
];

async function tokens() {
  const css = await readFile(resolve(process.cwd(), "src/ui/tokens.css"), "utf8").catch(() => "");
  const map = new Map<string, string>();
  for (const m of css.matchAll(/--([\w-]+):\s*([^;]+);/g))
    if (!map.has(m[1]!)) map.set(m[1]!, m[2]!.trim().replace(/\s+/g, " "));
  return map;
}

function Swatch({ name, value, light }: { name: string; value?: string; light?: boolean }) {
  return (
    <div className="swatch">
      <span
        className={cx("swatch-chip", light && "light")}
        style={{ background: `var(--${name})` }}
      />
      <span className="swatch-name">--{name}</span>
      <span className="swatch-value figure">{value}</span>
    </div>
  );
}

function States({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="states">
      <span className="states-label">{label}</span>
      <div className="states-row">{children}</div>
    </div>
  );
}

function Labelled({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="labelled">
      {children}
      <span>{label}</span>
    </div>
  );
}

/** Every token and part, in every state. Built from the same CSS and components as the screens. */
export async function DesignScreen() {
  const t = await tokens();
  const v = (n: string) => t.get(n);
  return (
    <div className="screen design">
      <PageHeader
        title="Design system"
        summary="Studio's tokens and parts in every state. Screens use these and nothing else; if a screen needs something new, it is added here first."
        meta={<span className="faint figure">src/ui/</span>}
      />

      <Section title={<h2>Rules</h2>} aside="Read these before you build a screen">
        <ol className="rules" role="list">
          {RULES.map(([title, body], i) => (
            <li key={title}>
              <span className="figure faint">{String(i + 1).padStart(2, "0")}</span>
              <b>{title}</b>
              <span>{body}</span>
            </li>
          ))}
        </ol>
      </Section>

      <Section title={<h2>Tones</h2>} aside="One meaning per colour, on every screen">
        <div className="table-wrap">
          <table className="table tones">
            <thead>
              <tr>
                <th>Tone</th>
                <th>Meaning</th>
                <th>Status</th>
                <th>Dot</th>
                <th>Text</th>
                <th>Tint</th>
                <th>Solid</th>
              </tr>
            </thead>
            <tbody>
              {TONES.map((tn) => (
                <tr key={tn} className={toneClass(tn)}>
                  <th scope="row" className="figure">
                    {tn}
                  </th>
                  <td className="muted">{TONE_MEANING[tn]}</td>
                  <td>
                    <Status tone={tn}>{TONE_WORDS[tn]}</Status>
                  </td>
                  <td>
                    <Dot tone={tn} />
                  </td>
                  <td className="tone-text figure">{v(tn + "-text")}</td>
                  <td>
                    <span className="tint">{TONE_WORDS[tn]}</span>
                  </td>
                  <td className="figure faint">{v(tn)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section title={<h2>Colour</h2>} aside="Warm graphite, a muted aubergine rail">
        <div className="swatches">
          {[
            "canvas",
            "surface-1",
            "surface-2",
            "surface-3",
            "surface-4",
            "overlay",
            "rail",
            "rail-raised",
            "rail-selected",
          ].map((n) => (
            <Swatch key={n} name={n} value={v(n)} light={n === "rail-selected"} />
          ))}
        </div>
        <div className="swatches">
          {[
            "text-strong",
            "text",
            "text-muted",
            "text-faint",
            "line-subtle",
            "line",
            "line-strong",
            "line-bold",
            "focus",
          ].map((n) => (
            <Swatch key={n} name={n} value={v(n)} light={n.startsWith("text") || n === "focus"} />
          ))}
        </div>
      </Section>

      <Section title={<h2>Type</h2>} aside="IBM Plex Sans and IBM Plex Mono, bundled">
        <div className="type-scale">
          {[
            ["text-3xl", "Monday 21 December", 600],
            ["text-2xl", "87 read", 400],
            ["text-xl", "India’s rules for app stores explained", 600],
            ["text-lg", "3 need you, 4 being made, 6 scheduled and 2 posted today.", 400],
            ["text-md", "Testing Hindi support in open speech models", 500],
            ["text-base", "Body text, the default for the console.", 400],
            ["text-sm", "Secondary text: notes, reasons, table cells.", 400],
            ["text-xs", "Meta: brand names, ages, labels.", 500],
            ["text-2xs", "Fine print: legends and keys.", 500],
          ].map(([n, sample, w]) => (
            <div key={n as string} className="type-row">
              <span className="figure faint">
                --{n} · {v(n as string)} · {w}
              </span>
              <span
                style={{
                  fontSize: `var(--${n})`,
                  fontWeight: w as number,
                  letterSpacing: n === "text-3xl" ? "var(--tracking-display)" : undefined,
                }}
              >
                {sample}
              </span>
            </div>
          ))}
          <div className="type-row">
            <span className="figure faint">.figure · Studio Mono</span>
            <span className="figure" style={{ fontSize: "var(--text-lg)" }}>
              18:30 · 1,23,456 · 4.6× · 0.82 · 5/5
            </span>
          </div>
          <div className="type-row">
            <span className="figure faint">Devanagari, same family</span>
            <span style={{ fontSize: "var(--text-md)" }}>ओपन स्पीच मॉडल में हिंदी सपोर्ट की जाँच</span>
          </div>
        </div>
      </Section>

      <Section title={<h2>Space, radius, elevation, motion</h2>}>
        <div className="token-grid">
          <div className="stack" style={{ ["--gap" as string]: "6px" }}>
            {[
              "space-1",
              "space-2",
              "space-3",
              "space-4",
              "space-5",
              "space-6",
              "space-7",
              "space-8",
            ].map((n) => (
              <div key={n} className="space-row">
                <span className="figure faint">--{n}</span>
                <span className="space-bar" style={{ width: `var(--${n})` }} />
                <span className="figure faint">{v(n)}</span>
              </div>
            ))}
          </div>
          <div className="row" style={{ ["--gap" as string]: "16px", alignItems: "flex-start" }}>
            {["radius-xs", "radius-sm", "radius-md", "radius-lg", "radius-xl"].map((n) => (
              <Labelled key={n} label={`--${n} ${v(n)}`}>
                <span className="radius-box" style={{ borderRadius: `var(--${n})` }} />
              </Labelled>
            ))}
          </div>
          <div className="row" style={{ ["--gap" as string]: "16px", alignItems: "flex-start" }}>
            {["shadow-1", "shadow-2", "shadow-3"].map((n) => (
              <Labelled key={n} label={`--${n}, floating things only`}>
                <span className="radius-box raised" style={{ boxShadow: `var(--${n})` }} />
              </Labelled>
            ))}
          </div>
          <dl className="motion">
            {["duration-fast", "duration-base", "duration-slow", "ease-out"].map((n) => (
              <div key={n}>
                <dt className="figure faint">--{n}</dt>
                <dd className="figure">{v(n)}</dd>
              </div>
            ))}
          </dl>
        </div>
      </Section>

      <Section title={<h2>Buttons</h2>} aside="Rest, hover, pressed, focus, disabled, busy">
        {(
          [
            ["Primary", "primary", "Approve topic"],
            ["Default", "default", "Run review again"],
            ["Ghost", "ghost", "Cancel"],
            ["Quiet danger", "quiet-danger", "Reject"],
            ["Danger, to confirm", "danger", "Reject"],
          ] as const
        ).map(([label, variant, text]) => (
          <States key={label} label={label}>
            <Button variant={variant} size="sm" icon={variant === "primary" ? Check : undefined}>
              {text}
            </Button>
            <Button variant={variant} size="sm" className="is-hover">
              {text}
            </Button>
            <Button variant={variant} size="sm" className="is-active">
              {text}
            </Button>
            <Button variant={variant} size="sm" className="is-focus">
              {text}
            </Button>
            <Button variant={variant} size="sm" disabled>
              {text}
            </Button>
            <Button variant={variant} size="sm" busy>
              {text}
            </Button>
          </States>
        ))}
        <States label="Sizes and icons">
          <Button size="sm">Small</Button>
          <Button>Medium</Button>
          <Button size="lg">Large</Button>
          <Button variant="ghost" size="sm" iconOnly icon={RotateCcw}>
            Refresh
          </Button>
          <Button shortcut="A" variant="primary" size="sm">
            With a key
          </Button>
        </States>
      </Section>

      <Section title={<h2>Status, tags and counts</h2>}>
        <States label="Status">
          {TONES.map((tn) => (
            <Status key={tn} tone={tn}>
              {TONE_WORDS[tn]}
            </Status>
          ))}
        </States>
        <States label="Dot">
          {TONES.map((tn) => (
            <Dot key={tn} tone={tn} label={tn} />
          ))}
          <Dot tone="done" pulse label="live" />
          <Dot tone="neutral" hollow label="open" />
        </States>
        <States label="Tag">
          <Tag>Sensitive</Tag>
          <Tag mono>explainer</Tag>
          <Tag tone="danger" solid>
            LIVE
          </Tag>
        </States>
        <States label="Count">
          <Count value={0} />
          <Count value={12} />
          <Count value={3} hot />
          <CountBadge value={3} label="3 need you" />
          <Kbd>⌘K</Kbd>
          <Kbd>?</Kbd>
        </States>
      </Section>

      <Section title={<h2>Tabs and inputs</h2>}>
        <States label="Tabs">
          <nav className="tabs">
            <span className="tab" aria-current="true">
              All brands
            </span>
            <span className="tab">Tech in 24</span>
            <span className="tab is-hover">
              Desi Founders <Count value={2} hot />
            </span>
            <span className="tab">Kisan Weekly</span>
          </nav>
        </States>
        <States label="Input">
          <input className="input" placeholder="Why reject it?" aria-label="Rest" />
          <input className="input is-hover" defaultValue="Hover" aria-label="Hover" />
          <input className="input is-focus" defaultValue="Focus" aria-label="Focus" />
          <input
            className="input"
            aria-invalid="true"
            defaultValue="Invalid"
            aria-label="Invalid"
          />
          <input className="input" disabled defaultValue="Disabled" aria-label="Disabled" />
        </States>
        <States label="Segmented">
          <span className="segmented">
            <button className="segment" aria-pressed="true">
              Approve everything
            </button>
            <button className="segment">Approve flagged</button>
            <button className="segment">Automatic</button>
          </span>
        </States>
      </Section>

      <Section
        title={<h2>Time chips</h2>}
        aside="A slot: platform, time in the brand's zone, state"
      >
        <div className="slot-strip">
          <div className="slot-group">
            <span className="slot-brand">Tech in 24</span>
            {(
              [
                ["booked", "18:30", "youtube", ""],
                ["done", "09:00", "instagram", ""],
                ["attention", "13:00", "youtube", ""],
                ["neutral", "21:00", "instagram", "open"],
                ["neutral", "07:30", "youtube", "past"],
              ] as const
            ).map(([tn, time, p, kind]) => (
              <Labelled key={time} label={kind || TONE_WORDS[tn]}>
                <span className={cx("chip", toneClass(tn), kind)}>
                  <span className="chip-inner">
                    <Platform platform={p} label={false} />
                    <span>{time}</span>
                  </span>
                </span>
              </Labelled>
            ))}
            <Labelled label="TimeChip part">
              <TimeChip time="18:30" platform="youtube" tone="booked" />
            </Labelled>
          </div>
        </div>
      </Section>

      <Section
        title={<h2>Decisions and covers</h2>}
        aside="Today's parts: a cover at 9:16, the review in one line, the decision buttons"
      >
        <div className="row" style={{ ["--gap" as string]: "16px", alignItems: "flex-start" }}>
          <Labelled label="Idea, no video yet">
            <div style={{ width: 160 }}>
              <Cover
                size="hero"
                card={{
                  topic: "An idea",
                  thumbnail: null,
                  render: null,
                  source: "youtube_chart",
                  outlier_score: 6.8,
                  velocity: 5400,
                  score: 0.91,
                }}
              />
            </div>
          </Labelled>
          <Labelled label="Row, nothing made">
            <Cover
              size="row"
              card={{
                topic: "x",
                thumbnail: null,
                render: null,
                source: null,
                outlier_score: null,
                velocity: null,
                score: null,
              }}
            />
          </Labelled>
          <Labelled label="Review in one line">
            <ReviewLine
              scores={{
                facts: { score: 3, reason: "" },
                originality: { score: 5, reason: "" },
                policy: { score: 2, reason: "" },
                brand_fit: { score: 4, reason: "" },
                quality: { score: 5, reason: "" },
                sameness: { score: 4, reason: "" },
              }}
            />
          </Labelled>
          <Labelled label="Decision buttons, large">
            <div className="card-actions">
              <Button variant="primary" size="lg" icon={Check}>
                Approve video
              </Button>
              <Button variant="quiet-danger" size="lg">
                Reject
              </Button>
            </div>
          </Labelled>
        </div>
      </Section>

      <Section title={<h2>Figures</h2>}>
        <div className="stats">
          <Stat label="Read today" value="87" note="31 new · 56 refreshed" />
          <Stat label="Mean views at 24 h" value="5.4K" tone="done" />
          <Stat label="Held" value="3" tone="attention" note="Oldest 2 h" />
          <Stat label="Spend" value="₹412" unit="of ₹600" />
        </div>
        <div className="meters">
          <Meter label="Project uploads" value={12} max={100} />
          <Meter label="API units" value={7400} max={10000} />
          <Meter label="Posts in 24 h" value={47} max={50} />
        </div>
      </Section>

      <Section title={<h2>Table</h2>} aside="Rows and hairlines; no zebra, no outer box">
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>First seen</th>
                <th>Headline</th>
                <th className="num">Score</th>
                <th>Verdict</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className="figure faint">21 Dec, 04:12</td>
                <th scope="row">
                  India’s rules for app stores explained
                  <small>Fits the brand; a primary source exists.</small>
                </th>
                <td className="num">0.82</td>
                <td>
                  <Status tone="done">Approved</Status>
                </td>
              </tr>
              <tr>
                <td className="figure faint">21 Dec, 03:40</td>
                <th scope="row">
                  A phone launch rumour
                  <small>No primary source.</small>
                </th>
                <td className="num">0.41</td>
                <td>
                  <Status tone="neutral">Passed on</Status>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </Section>

      <Section title={<h2>Banners, empty states, loading</h2>}>
        <div className="stack" style={{ ["--gap" as string]: "8px" }}>
          <Banner tone="danger">
            <b>Publishing is paused for every brand.</b> Work carries on; nothing uploads until you
            resume.
          </Banner>
          <Banner tone="pending">
            <b>The server is not answering.</b> What you see is from 2 min ago.
          </Banner>
          <Banner tone="done">
            Connected. The token is sealed in the vault; only the publisher can read it.
          </Banner>
        </div>
        <EmptyState icon={Inbox} title="Nothing waits for a decision">
          Held topics and videos land here, oldest first, with the reason they stopped.
        </EmptyState>
        <div className="stack" style={{ ["--gap" as string]: "8px", maxWidth: 420 }}>
          <Skeleton width="40%" height={14} />
          <Skeleton height={96} radius={8} />
          <Skeleton width="80%" />
        </div>
      </Section>

      <Section
        title={<h2>Overlays</h2>}
        aside="Radix primitives: focus moves in, Esc closes, focus returns"
      >
        <div className="overlay-statics">
          <Labelled label="Menu">
            <div className="menu static">
              <div className="menu-label">Card</div>
              <div className="menu-item is-hover">
                <RotateCcw aria-hidden="true" />
                Run review again <Kbd>V</Kbd>
              </div>
              <div className="menu-item">Send back to the editor</div>
              <div className="menu-sep" />
              <div className="menu-item danger">
                Reject with a reason… <Kbd>X</Kbd>
              </div>
            </div>
          </Labelled>
          <Labelled label="Tooltip">
            <div className="tooltip static">
              Approve topic <Kbd>A</Kbd>
            </div>
          </Labelled>
          <Labelled label="Toast with undo">
            <div className="toast static">
              <Dot tone="done" />
              <div className="toast-text">
                <b>Topic approved</b>
                <span> · India’s rules for app stores explained</span>
              </div>
              <span className="toast-timer">4s</span>
              <button className="btn btn-ghost btn-sm undo">
                Undo <kbd className="kbd">Z</kbd>
              </button>
            </div>
          </Labelled>
        </div>
        <LiveOverlays />
      </Section>
    </div>
  );
}
