// Formatting every screen shares, so a time or a number reads the same everywhere.

/** "just now", "4 min ago", "3 h ago", "2 d ago", against the server clock that read the rows. */
export function age(at: Date | string | null | undefined, now: Date) {
  if (!at) return "never";
  const minutes = Math.floor((+now - +new Date(at)) / 60000);
  if (minutes < 0) return "in the future";
  if (minutes < 1) return "just now";
  if (minutes < 60) return minutes + " min ago";
  if (minutes < 1440) return Math.floor(minutes / 60) + " h ago";
  return Math.floor(minutes / 1440) + " d ago";
}

/** "21 Dec, 18:30" in the brand's own time zone. */
export function stamp(at: Date | string | null | undefined, timeZone: string) {
  if (!at) return "—";
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(at));
}

/** A stored name as words: "approve_flagged" → "approve flagged". */
export const words = (value: string) => value.replaceAll("_", " ");

/** The same, with a capital first letter, for labels that start a line. */
export const label = (value: string) => {
  const w = words(value);
  return w.charAt(0).toUpperCase() + w.slice(1);
};

/** Indian grouping for counts: 1,23,456. */
export const count = (n: number) => n.toLocaleString("en-IN");

/** Compact counts: 980, 5.4K, 1.2M. */
export const compact = (n: number) =>
  new Intl.NumberFormat("en-IN", { notation: "compact", maximumFractionDigits: 1 }).format(n);

/** Short names for a brand's zone, for column headers: "IST". */
export function zoneName(timeZone: string, at = new Date()) {
  return (
    new Intl.DateTimeFormat("en-GB", { timeZone, timeZoneName: "short" })
      .formatToParts(at)
      .find((p) => p.type === "timeZoneName")?.value ?? timeZone
  );
}

/** Plain words for a research source. */
export function sourceWords(source: string | null) {
  return (
    {
      youtube_channel: "YouTube channels",
      youtube_chart: "YouTube chart",
      rss: "News feeds",
      reddit: "Reddit",
      hackernews: "Hacker News",
      instagram: "Instagram",
      x: "X",
      linkedin: "LinkedIn",
      google: "Google",
      google_news: "Google News",
      google_trends: "Google Trends",
    }[source ?? ""] ??
    source ??
    "Unknown source"
  );
}
