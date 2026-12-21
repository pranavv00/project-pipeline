import { readLiveStamp } from "@studio/db";
import { runtime } from "../../../runtime";

export const dynamic = "force-dynamic";

/** The live fingerprint the console polls. One small indexed query; the page refreshes on change. */
export async function GET() {
  const rt = await runtime();
  const live = await readLiveStamp(rt.db, rt.mode);
  return Response.json(
    { stamp: live.stamp, heartbeat: live.heartbeat, now: rt.clock.now().toISOString() },
    { headers: { "cache-control": "no-store" } },
  );
}
