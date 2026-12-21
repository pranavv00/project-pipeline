import { listVideos, listPublications } from "@studio/db";
import { operatorActions, packagedByFallback } from "@studio/workflows";
import type { Command } from "../command";

export const inboxCommand: Command = {
  name: "inbox",
  usage: "inbox",
  summary: "Show holds, reasons and permitted decisions.",
  async run({ rt, out }) {
    const lines: string[] = [];
    for (const video of await listVideos(rt.db, { states: ["needs_human"] })) {
      const { approve, targets } = await operatorActions(rt.db, video.id);
      lines.push(
        `${video.id}  ${video.topic}  ${video.heldFrom} / ${video.holdReason}  ${video.stateDetail ?? ""}` +
          ((await packagedByFallback(rt.db, video.id))
            ? "  [package built by the offline fallback]"
            : ""),
        [
          approve ? "approve " + video.id : null,
          "reject " + video.id + " --reason <text>",
          "release " + video.id + " --to " + targets.join("|"),
        ]
          .filter(Boolean)
          .join("  "),
      );
    }
    // A successful peer can settle the video while one destination still needs attention.
    for (const p of await listPublications(rt.db)) {
      if (
        p.status === "held" ||
        (p.status === "scheduled" && p.slot_reason === "quota or rate limit")
      ) {
        const hint: Record<string, string> = {
          paused: "kill-switch off",
          unknown: "Inspect channel before any retry",
          auth: "Reconnect account",
          account: "Check accounts",
          review: "Review the current package",
          preflight: "Check media format and size",
          unconfirmed: "Verify public visibility",
          stale: "Check freshness",
        };
        lines.push(
          `${p.video_id}  ${p.mode} ${p.platform}  ${p.status_reason ?? p.slot_reason}  ${p.status_reason ? (hint[p.status_reason] ?? "Inspect publication") : p.slot_at.toISOString()}`,
        );
      }
    }
    out(lines.join("\n") || "Inbox empty");
    return 0;
  },
};
