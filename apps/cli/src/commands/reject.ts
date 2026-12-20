import { VideoId } from "@studio/core";
import { decideVideo } from "@studio/workflows";
import type { Command } from "../command";
export const rejectCommand: Command = {
  name: "reject",
  usage: "reject <video> --reason <text>",
  summary: "Reject a held video and record why.",
  options: { reason: { type: "string" } },
  async run({ args, values, rt, out, fail }) {
    const id = VideoId.safeParse(args[0]);
    if (args.length !== 1 || !id.success) return fail("Supply one video UUID");
    if (typeof values.reason !== "string" || !values.reason.trim()) return fail("Supply --reason");
    const result = await decideVideo(
      rt.db,
      id.data,
      { type: "reject", reason: values.reason },
      rt.clock.now(),
    );
    out(id.data + " " + result.position.state);
    return 0;
  },
};
