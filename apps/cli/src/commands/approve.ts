import { VideoId } from "@studio/core";
import { decideVideo } from "@studio/workflows";
import type { Command } from "../command";
export const approveCommand: Command = {
  name: "approve",
  usage: "approve <video>",
  summary: "Approve a held topic or sign off its reviewed package.",

  async run({ args, rt, out, fail }) {
    const id = VideoId.safeParse(args[0]);
    if (args.length !== 1 || !id.success) return fail("Supply one video UUID");

    const result = await decideVideo(rt.db, id.data, { type: "approve" }, rt.clock.now());
    out(id.data + " " + result.position.state);
    return 0;
  },
};
