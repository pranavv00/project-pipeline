import { listVideos, listPublications, listOpenAlerts } from "@studio/db";
import { canReleasePublication, operatorActions } from "@studio/workflows";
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
        `${video.id}  ${video.topic}  ${video.heldFrom} / ${video.holdReason}  ${video.stateDetail ?? ""}`,
        [
          approve ? "approve " + video.id : null,
          "reject " + video.id + " --reason <text>",
          "release " + video.id + " --to " + targets.join("|"),
        ]
          .filter(Boolean)
          .join("  "),
      );
    }
    for (const alert of await listOpenAlerts(rt.db)) {
      if (alert.kind === "publishing_failed") lines.push(alert.videoId + "  " + alert.message);
    }
    // A successful peer can settle the video while one destination still needs attention.
    for (const p of await listPublications(rt.db)) {
      if (
        p.status === "held" ||
        (p.status === "scheduled" && p.slot_reason === "quota or rate limit")
      ) {
        const hint: Record<string, string> = {
          paused: "kill-switch off",
          unknown: "Automatic lookup every 15 minutes, never resend",
          auth: "Reconnect account",
          account: "Check accounts",
          review: "Review the current package",
          preflight: "Check media format and size",
          unconfirmed: "Verify public visibility",
          stale: "Check freshness",
        };
        const action = (await canReleasePublication(rt.db, p, rt.config.publishMode))
          ? "  release " + p.video_id + " --platform " + p.platform
          : "";
        lines.push(
          `${p.video_id}  ${p.mode} ${p.platform}  ${p.status_reason ?? p.slot_reason}  ${p.status_reason ? (hint[p.status_reason] ?? "Inspect publication") : p.slot_at.toISOString()}${action}`,
        );
      }
    }
    out(lines.join("\n") || "Inbox empty");
    return 0;
  },
};
