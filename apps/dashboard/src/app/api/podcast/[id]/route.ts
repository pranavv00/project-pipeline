import { createReadStream } from "node:fs";
import { Readable } from "node:stream";
import {
  addPiece,
  answer,
  editedFile,
  rangeOf,
  removePodcast,
  retryPodcast,
} from "../../../../podcasts";

export const dynamic = "force-dynamic";
type Context = { params: Promise<{ id: string }> };

/** Play or download the finished edit. Players seek in long films by asking for ranges. */
export async function GET(request: Request, { params }: Context) {
  return answer(request, async () => {
    const { file, size, name } = await editedFile((await params).id);
    const asked = rangeOf(request.headers.get("range") ?? "", size);
    const range = asked === "all" ? { start: 0, end: size - 1 } : asked;
    if (!range)
      return new Response(null, { status: 416, headers: { "Content-Range": "bytes */" + size } });
    const headers = new Headers({
      "Content-Type": "video/mp4",
      "Content-Length": String(range.end - range.start + 1),
      "Accept-Ranges": "bytes",
      "Cache-Control": "private, no-store",
    });
    if (asked !== "all") headers.set("Content-Range", `bytes ${range.start}-${range.end}/${size}`);
    if (new URL(request.url).searchParams.has("download")) {
      const title = name.replace(/\.[^.]*$/, "") + "-edit.mp4";
      headers.set(
        "Content-Disposition",
        "attachment; filename*=UTF-8''" + encodeURIComponent(title).replace(/['()*]/g, escape),
      );
    }
    return new Response(Readable.toWeb(createReadStream(file, range)) as ReadableStream, {
      status: asked === "all" ? 200 : 206,
      headers,
    });
  });
}

/** One piece of the recording, starting at the byte named by ?from=. */
export async function PUT(request: Request, { params }: Context) {
  return answer(request, async () => {
    const from = Number(new URL(request.url).searchParams.get("from"));
    const piece = Buffer.from(await request.arrayBuffer());
    return Response.json({ received: await addPiece((await params).id, from, piece) });
  });
}

/** Start a failed edit again. */
export async function POST(request: Request, { params }: Context) {
  return answer(request, async () => {
    await retryPodcast((await params).id);
    return new Response(null, { status: 204 });
  });
}

export async function DELETE(request: Request, { params }: Context) {
  return answer(request, async () => {
    await removePodcast((await params).id);
    return new Response(null, { status: 204 });
  });
}
