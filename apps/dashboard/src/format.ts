/** Express freshness against the same server clock that selected today's rows. */
export function age(at: Date | null | undefined, now: Date) {
  if (!at) return "never";
  const minutes = Math.floor((+now - +at) / 60000);
  return minutes < 0
    ? "future timestamp"
    : minutes < 1
      ? "just now"
      : minutes < 60
        ? minutes + "m ago"
        : minutes < 1440
          ? Math.floor(minutes / 60) + "h ago"
          : Math.floor(minutes / 1440) + "d ago";
}
/** Format every channel time in its configured civil timezone. */
export function stamp(at: Date | null | undefined, timeZone: string) {
  return at
    ? new Intl.DateTimeFormat("en-GB", {
        timeZone,
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      }).format(at)
    : "—";
}
/** Display stored enum names as readable words. */
export function words(value: string) {
  return value.replaceAll("_", " ");
}
