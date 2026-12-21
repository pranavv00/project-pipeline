import { cover } from "../../../covers";
import { ArtifactId } from "@studio/core";
import { mediaStore, runtime } from "../../../runtime";
// https://nextjs.org/docs/app/getting-started/route-handlers
/** Serve only stored render and thumbnail objects, never arbitrary disk paths. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = ArtifactId.safeParse((await params).id);
  if (!id.success) return new Response(null, { status: 404 });
  const { db } = await runtime();
  const item = (
    await db.query<{ kind: string; storage_key: string }>(
      "SELECT kind,storage_key FROM artifacts WHERE id=$1 AND kind IN ('render','thumbnail') AND storage_key IS NOT NULL",
      [id.data],
    )
  ).rows[0];
  if (item) {
    try {
      const load = () => mediaStore().get(item.storage_key);
      const body =
        item.kind === "render"
          ? await load()
          : await cover(item.storage_key, new URL(request.url).searchParams.get("size"), load);
      return new Response(new Uint8Array(body), {
        headers: {
          "Content-Type":
            item.kind === "render" ? "video/mp4" : body[0] === 0x89 ? "image/png" : "image/jpeg",
          "Cache-Control": item.kind === "render" ? "private, no-store" : "private, max-age=86400",
          "X-Content-Type-Options": "nosniff",
        },
      });
    } catch {
      return new Response(null, { status: 503 });
    }
  }
  return new Response(null, { status: 404 });
}
