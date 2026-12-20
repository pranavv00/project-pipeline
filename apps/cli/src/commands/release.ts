import { VideoId, ActiveState } from "@studio/core";
import { decideVideo } from "@studio/workflows";
import type { Command } from "../command";
export const releaseCommand: Command = {
  name: "release",
  usage: "release <video> --to <state>",
  summary: "Return a held video to an allowed stage.",
  options: { to: { type: "string" } },
  async run({ args, values, rt, out, fail }) {
    const id = VideoId.safeParse(args[0]);
    if (args.length !== 1 || !id.success) return fail("Supply one video UUID");
    const to = ActiveState.safeParse(values.to);
    if (!to.success) return fail("Supply --to with an active state");
    const result = await decideVideo(
      rt.db,
      id.data,
      { type: "release", to: to.data },
      rt.clock.now(),
    );
    out(id.data + " " + result.position.state);
    return 0;
  },
};
