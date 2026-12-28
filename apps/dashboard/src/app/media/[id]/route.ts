import { cover } from "../../../covers";
import { ArtifactId } from "@studio/core";
import { videoAnswer } from "../../../range";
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
      if (item.kind === "render") {
        const stored = await mediaStore().head(item.storage_key);
        if (!stored) return new Response(null, { status: 404 });
        // Players seek by asking for ranges, and Safari plays nothing without them.
        const part = videoAnswer(request, stored.sizeBytes);
        if (part instanceof Response) return part;
        const whole = part.status === 200;
        const body = await mediaStore().get(item.storage_key, whole ? undefined : part);
        return new Response(new Uint8Array(body), part);
      }
      const size = new URL(request.url).searchParams.get("size");
      const body = await cover(item.storage_key, size, () => mediaStore().get(item.storage_key));
      return new Response(new Uint8Array(body), {
        headers: {
          "Content-Type": body[0] === 0x89 ? "image/png" : "image/jpeg",
          "Cache-Control": "private, max-age=86400",
          "X-Content-Type-Options": "nosniff",
        },
      });
    } catch {
      return new Response(null, { status: 503 });
    }
  }
  return new Response(null, { status: 404 });
}
