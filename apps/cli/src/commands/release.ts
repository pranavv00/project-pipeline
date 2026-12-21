import { VideoId, ActiveState } from "@studio/core";
import { decideVideo, releasePublication } from "@studio/workflows";
import type { Command } from "../command";
export const releaseCommand: Command = {
  name: "release",
  usage: "release <video> --to <state> [--note <text>] | --platform youtube|instagram",
  summary: "Return a held video to an allowed stage.",
  options: { platform: { type: "string" }, to: { type: "string" }, note: { type: "string" } },
  async run({ args, values, rt, out, fail }) {
    const id = VideoId.safeParse(args[0]);
    if (args.length !== 1 || !id.success) return fail("Supply one video UUID");
    if (values.platform !== undefined) {
      if (
        values.to ||
        values.note ||
        (values.platform !== "instagram" && values.platform !== "youtube")
      )
        return fail("Choose one platform or --to");
      await releasePublication(
        rt.db,
        id.data,
        values.platform,
        rt.config.publishMode,
        rt.clock.now(),
      );
      out(id.data + " " + values.platform + " queued for worker");
      return 0;
    }
    const to = ActiveState.safeParse(values.to);
    if (!to.success) return fail("Supply --to with an active state");
    const result = await decideVideo(
      rt.db,
      id.data,
      {
        type: "release",
        to: to.data,
        note: typeof values.note === "string" ? values.note : undefined,
      },
      rt.clock.now(),
    );
    out(id.data + " " + result.position.state);
    return 0;
  },
};
