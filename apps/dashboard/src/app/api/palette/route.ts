import { readPaletteVideos } from "@studio/db";
import { runtime } from "../../../runtime";
import { stateWords } from "../../../screens/today/model";

export const dynamic = "force-dynamic";

/** Videos for the command palette's search: topic, brand and where each one is, in plain words. */
export async function GET() {
  const rt = await runtime();
  const videos = (await readPaletteVideos(rt.db)).map((v) => ({
    id: v.id,
    topic: v.topic,
    brand: v.brand,
    where: stateWords(v.state),
  }));
  return Response.json({ videos }, { headers: { "cache-control": "no-store" } });
}
